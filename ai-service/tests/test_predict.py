import json
import time
from pathlib import Path

import pytest
from tests.conftest import FIXTURES_DIR, make_test_client

VALID_FEATURES: dict[str, int | float] = {
    "days_since_last_visit": 15,
    "visits_30d": 2,
    "visits_90d": 5,
    "no_show_rate_90d": 0.1,
    "cancel_rate_90d": 0.05,
    "reminders_sent_90d": 2,
    "response_rate_90d": 0.5,
    "consecutive_no_response": 1,
    "tenure_days": 90,
}


def _valid_customer(
    customer_id: str = "cust-001",
    features_override: dict[str, object] | None = None,
) -> dict[str, object]:
    features: dict[str, object] = dict(VALID_FEATURES)
    if features_override is not None:
        features.update(features_override)
    return {"customer_id": customer_id, "features": features}


def test_predict_fixture_success(stub_model_path: Path) -> None:
    req_payload = json.loads((FIXTURES_DIR / "predict_request.json").read_text(encoding="utf-8"))
    expected_ids = [item["customer_id"] for item in req_payload["customers"]]

    with make_test_client(model_path=stub_model_path, api_key="secret") as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json() == {
            "status": "ok",
            "model_loaded": True,
            "model_version": "stub-logreg-v0.1.0",
        }

        res = client.post("/predict", json=req_payload, headers={"X-API-Key": "secret"})

    assert res.status_code == 200
    body = res.json()
    assert body["model_version"] == "stub-logreg-v0.1.0"
    assert [p["customer_id"] for p in body["predictions"]] == expected_ids
    for pred in body["predictions"]:
        probs = pred["probabilities"]
        assert set(probs.keys()) == {"LOW", "MEDIUM", "HIGH"}
        assert abs(sum(probs.values()) - 1.0) < 1e-6
        assert pred["label"] in {"LOW", "MEDIUM", "HIGH"}
        assert pred["label"] == max(probs, key=probs.get)


def test_predict_requires_api_key(stub_model_path: Path) -> None:
    payload = {"customers": [_valid_customer()]}
    with make_test_client(model_path=stub_model_path, api_key="secret") as client:
        assert client.post("/predict", json=payload).status_code == 401
        assert (
            client.post("/predict", json=payload, headers={"X-API-Key": "wrong"}).status_code == 401
        )


def _invalid_payloads() -> list[dict[str, object]]:
    missing_features: dict[str, object] = dict(VALID_FEATURES)
    del missing_features["tenure_days"]

    return [
        {"customers": [{"customer_id": "cust-001", "features": missing_features}]},
        {"customers": [_valid_customer(features_override={"visits_30d": "abc"})]},
        {"customers": [_valid_customer(features_override={"visits_30d": "5"})]},
        {"customers": [_valid_customer(features_override={"visits_30d": True})]},
        {"customers": [_valid_customer(features_override={"visits_90d": -1})]},
        {"customers": [_valid_customer(features_override={"no_show_rate_90d": 1.01})]},
        {"customers": [_valid_customer(features_override={"days_since_last_visit": 366})]},
        {"customers": [_valid_customer(features_override={"extra": 1})]},
        {"customers": [_valid_customer("")]},
        {"customers": [_valid_customer("x" * 65)]},
        {"customers": []},
        {"customers": [_valid_customer(f"c-{i}") for i in range(501)]},
        {"customers": [_valid_customer()], "unexpected": True},
    ]


@pytest.mark.parametrize("payload", _invalid_payloads())
def test_predict_validation_errors(stub_model_path: Path, payload: dict[str, object]) -> None:
    with make_test_client(model_path=stub_model_path, api_key="secret") as client:
        res = client.post("/predict", json=payload, headers={"X-API-Key": "secret"})
    assert res.status_code == 422


def test_predict_latency_500_customers(stub_model_path: Path) -> None:
    warm_payload = {"customers": [_valid_customer("warm")]}
    batch_payload = {"customers": [_valid_customer(f"cust-{i}") for i in range(500)]}

    with make_test_client(model_path=stub_model_path, api_key="secret") as client:
        warm = client.post("/predict", json=warm_payload, headers={"X-API-Key": "secret"})
        assert warm.status_code == 200

        start = time.perf_counter()
        res = client.post("/predict", json=batch_payload, headers={"X-API-Key": "secret"})
        elapsed = time.perf_counter() - start

    assert res.status_code == 200
    assert len(res.json()["predictions"]) == 500
    assert elapsed < 2.0


def test_missing_model_returns_503_and_health_false(tmp_path: Path) -> None:
    missing_path = tmp_path / "does_not_exist.joblib"
    payload = {"customers": [_valid_customer()]}

    with make_test_client(model_path=missing_path, api_key="secret") as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json() == {
            "status": "ok",
            "model_loaded": False,
            "model_version": None,
        }
        res = client.post("/predict", json=payload, headers={"X-API-Key": "secret"})
        assert res.status_code == 503
