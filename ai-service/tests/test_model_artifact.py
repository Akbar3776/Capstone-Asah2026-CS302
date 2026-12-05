import json
import time
from pathlib import Path

from app.config import AI_SERVICE_DIR
from app.schemas import FEATURE_ORDER, PRIORITY_LABELS
from tests.conftest import FIXTURES_DIR, REPO_ROOT, make_test_client

MODELS_DIR = AI_SERVICE_DIR / "models"
MODEL_PATH = MODELS_DIR / "model.joblib"
METADATA_PATH = MODELS_DIR / "metadata.json"
PINNED_PACKAGES = ("scikit-learn", "xgboost", "numpy", "joblib")


def _parse_pins(req_path: Path) -> dict[str, str]:
    pins: dict[str, str] = {}
    for raw_line in req_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "==" not in line:
            continue
        pkg, version = line.split("==", 1)
        pins[pkg.strip().lower()] = version.strip()
    return pins


def test_artifact_files_exist_and_metadata_valid() -> None:
    assert MODEL_PATH.exists()
    assert MODEL_PATH.stat().st_size < 50 * 1024 * 1024
    assert METADATA_PATH.exists()

    metadata = json.loads(METADATA_PATH.read_text(encoding="utf-8"))
    assert metadata["feature_order"] == list(FEATURE_ORDER)
    assert metadata["classes"] == list(PRIORITY_LABELS)
    assert isinstance(metadata["model_version"], str) and metadata["model_version"]


def test_requirements_version_pins_match() -> None:
    ml_pins = _parse_pins(REPO_ROOT / "ml" / "requirements.txt")
    ai_pins = _parse_pins(AI_SERVICE_DIR / "requirements.txt")
    metadata = json.loads(METADATA_PATH.read_text(encoding="utf-8"))
    meta_versions = metadata["versions"]

    for pkg in PINNED_PACKAGES:
        assert pkg in ml_pins
        assert pkg in ai_pins
        assert ml_pins[pkg] == ai_pins[pkg]
        assert meta_versions[pkg] == ai_pins[pkg]


def test_real_model_health_and_golden_predictions() -> None:
    metadata = json.loads(METADATA_PATH.read_text(encoding="utf-8"))
    predict_req = json.loads((FIXTURES_DIR / "predict_request.json").read_text(encoding="utf-8"))
    golden = json.loads((FIXTURES_DIR / "features_golden.json").read_text(encoding="utf-8"))
    golden_req = {
        "customers": [
            {"customer_id": cid, "features": feats} for cid, feats in golden["expected"].items()
        ]
    }

    with make_test_client(model_path=MODEL_PATH, api_key="secret") as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json() == {
            "status": "ok",
            "model_loaded": True,
            "model_version": metadata["model_version"],
        }

        for req_payload in (predict_req, golden_req):
            res = client.post("/predict", json=req_payload, headers={"X-API-Key": "secret"})
            assert res.status_code == 200
            body = res.json()
            assert body["model_version"] == metadata["model_version"]
            expected_ids = [item["customer_id"] for item in req_payload["customers"]]
            assert [p["customer_id"] for p in body["predictions"]] == expected_ids
            for pred in body["predictions"]:
                probs = pred["probabilities"]
                assert set(probs.keys()) == set(PRIORITY_LABELS)
                assert abs(sum(probs.values()) - 1.0) < 1e-6
                assert pred["label"] == max(probs, key=probs.get)


def test_real_model_latency_500_customers() -> None:
    sample = json.loads((FIXTURES_DIR / "predict_request.json").read_text(encoding="utf-8"))
    base_features = sample["customers"][0]["features"]
    warm_payload = {"customers": [{"customer_id": "warm", "features": base_features}]}
    batch_payload = {
        "customers": [{"customer_id": f"cust-{i}", "features": base_features} for i in range(500)]
    }

    with make_test_client(model_path=MODEL_PATH, api_key="secret") as client:
        assert (
            client.post("/predict", json=warm_payload, headers={"X-API-Key": "secret"}).status_code
            == 200
        )
        start = time.perf_counter()
        res = client.post("/predict", json=batch_payload, headers={"X-API-Key": "secret"})
        elapsed = time.perf_counter() - start

    assert res.status_code == 200
    assert len(res.json()["predictions"]) == 500
    assert elapsed < 2.0
