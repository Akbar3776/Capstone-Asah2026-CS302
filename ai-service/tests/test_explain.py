import json
import time
from pathlib import Path

from app.explain import format_factor_text
from app.schemas import FEATURE_ORDER, PRIORITY_LABELS
from tests.conftest import FIXTURES_DIR, make_test_client
from tests.test_model_artifact import MODEL_PATH
from tests.test_predict import VALID_FEATURES, _valid_customer


def test_predict_without_explain_preserves_legacy_contract(stub_model_path: Path) -> None:
    req_payload = json.loads((FIXTURES_DIR / "predict_request.json").read_text(encoding="utf-8"))

    with make_test_client(model_path=stub_model_path, api_key="secret") as client:
        res_default = client.post("/predict", json=req_payload, headers={"X-API-Key": "secret"})
        res_false = client.post(
            "/predict",
            json={**req_payload, "explain": False},
            headers={"X-API-Key": "secret"},
        )

    for res in (res_default, res_false):
        assert res.status_code == 200
        body = res.json()
        assert body["model_version"] == "stub-logreg-v0.1.0"
        for pred in body["predictions"]:
            assert set(pred.keys()) == {"customer_id", "label", "probabilities"}


def test_predict_explain_with_linear_stub_model(stub_model_path: Path) -> None:
    payload = {
        "customers": [
            _valid_customer(
                "cust-high", {"days_since_last_visit": 45, "consecutive_no_response": 3}
            ),
            _valid_customer("cust-low", {"days_since_last_visit": 2, "visits_30d": 6}),
        ],
        "explain": True,
    }

    with make_test_client(model_path=stub_model_path, api_key="secret") as client:
        res = client.post("/predict", json=payload, headers={"X-API-Key": "secret"})

    assert res.status_code == 200
    body = res.json()
    assert len(body["predictions"]) == 2
    for pred in body["predictions"]:
        factors = pred["top_factors"]
        assert 2 <= len(factors) <= 3
        seen_features: set[str] = set()
        for factor in factors:
            assert factor["feature"] in FEATURE_ORDER
            assert factor["feature"] not in seen_features
            seen_features.add(factor["feature"])
            assert isinstance(factor["value"], (int, float))
            assert factor["direction"] in {"up", "down"}
            assert isinstance(factor["text"], str) and len(factor["text"].strip()) > 0


def test_predict_explain_with_real_tree_model_and_500_latency() -> None:
    sample = json.loads((FIXTURES_DIR / "predict_request.json").read_text(encoding="utf-8"))
    warm_payload = {"customers": sample["customers"][:2], "explain": True}
    batch_payload = {
        "customers": [{"customer_id": f"cust-{i}", "features": VALID_FEATURES} for i in range(500)],
        "explain": True,
    }

    with make_test_client(model_path=MODEL_PATH, api_key="secret") as client:
        warm_res = client.post("/predict", json=warm_payload, headers={"X-API-Key": "secret"})
        assert warm_res.status_code == 200
        for pred in warm_res.json()["predictions"]:
            assert pred["label"] in PRIORITY_LABELS
            factors = pred["top_factors"]
            assert 2 <= len(factors) <= 3
            for factor in factors:
                assert factor["feature"] in FEATURE_ORDER
                assert factor["direction"] in {"up", "down"}
                assert isinstance(factor["text"], str) and len(factor["text"].strip()) > 0

        start = time.perf_counter()
        batch_res = client.post("/predict", json=batch_payload, headers={"X-API-Key": "secret"})
        elapsed = time.perf_counter() - start

    assert batch_res.status_code == 200
    preds = batch_res.json()["predictions"]
    assert len(preds) == 500
    assert all(2 <= len(p["top_factors"]) <= 3 for p in preds)
    assert elapsed < 2.0


def test_format_factor_text_covers_all_features() -> None:
    sample_values: dict[str, int | float] = {
        "days_since_last_visit": 24,
        "visits_30d": 1,
        "visits_90d": 4,
        "no_show_rate_90d": 0.25,
        "cancel_rate_90d": 0.1,
        "reminders_sent_90d": 3,
        "response_rate_90d": 0.5,
        "consecutive_no_response": 2,
        "tenure_days": 120,
    }
    assert set(sample_values.keys()) == set(FEATURE_ORDER)
    for feat, val in sample_values.items():
        text = format_factor_text(feat, val)
        assert isinstance(text, str) and len(text) > 5
        assert "_" not in text
