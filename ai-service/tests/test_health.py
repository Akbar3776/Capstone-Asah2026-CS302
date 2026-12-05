from pathlib import Path

import pytest
from app.config import AI_SERVICE_DIR, Settings, get_settings
from app.main import app, require_api_key
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient


def test_health_without_model() -> None:
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {
        "status": "ok",
        "model_loaded": False,
        "model_version": None,
    }


def _make_protected_client(settings: Settings) -> TestClient:
    probe_app = FastAPI()
    probe_app.dependency_overrides[get_settings] = lambda: settings

    @probe_app.get("/protected", dependencies=[Depends(require_api_key)])
    def protected() -> dict[str, bool]:
        return {"ok": True}

    return TestClient(probe_app)


def test_api_key_enforcement() -> None:
    prod_client = _make_protected_client(
        Settings(ENV="production", AI_SERVICE_API_KEY="secret-key-123")
    )
    assert prod_client.get("/protected").status_code == 401
    assert prod_client.get("/protected", headers={"X-API-Key": "wrong"}).status_code == 401
    ok_res = prod_client.get("/protected", headers={"X-API-Key": "secret-key-123"})
    assert ok_res.status_code == 200
    assert ok_res.json() == {"ok": True}

    prod_empty_client = _make_protected_client(Settings(ENV="production", AI_SERVICE_API_KEY=""))
    assert prod_empty_client.get("/protected").status_code == 401

    dev_empty_client = _make_protected_client(Settings(ENV="development", AI_SERVICE_API_KEY=""))
    assert dev_empty_client.get("/protected").status_code == 200


def test_model_path_independent_of_cwd(monkeypatch: pytest.MonkeyPatch) -> None:
    repo_root = Path(__file__).resolve().parents[2]
    monkeypatch.chdir(repo_root)
    path_from_root = Settings().MODEL_PATH

    monkeypatch.chdir(AI_SERVICE_DIR)
    path_from_ai_dir = Settings().MODEL_PATH

    assert path_from_root == path_from_ai_dir
    assert path_from_root == (AI_SERVICE_DIR / "models" / "model.joblib").resolve()


def test_env_example_contains_all_settings_fields() -> None:
    env_example = (AI_SERVICE_DIR / ".env.example").read_text(encoding="utf-8")
    defined_keys = {
        line.split("=", 1)[0].strip()
        for line in env_example.splitlines()
        if line.strip() and not line.lstrip().startswith("#") and "=" in line
    }
    assert set(Settings.model_fields.keys()).issubset(defined_keys)
