import json
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import joblib
import numpy as np
import pytest
from app.config import Settings, get_settings
from app.main import app
from fastapi.testclient import TestClient
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline

REPO_ROOT = Path(__file__).resolve().parents[2]
FIXTURES_DIR = REPO_ROOT / "contracts" / "fixtures"

FEATURE_ORDER: list[str] = [
    "days_since_last_visit",
    "visits_30d",
    "visits_90d",
    "no_show_rate_90d",
    "cancel_rate_90d",
    "reminders_sent_90d",
    "response_rate_90d",
    "consecutive_no_response",
    "tenure_days",
]


@pytest.fixture
def stub_model_path(tmp_path: Path) -> Path:
    rng = np.random.default_rng(42)
    x_samples = np.vstack(
        [
            rng.uniform(0.0, 5.0, size=(12, 9)),
            rng.uniform(10.0, 20.0, size=(12, 9)),
            rng.uniform(30.0, 60.0, size=(12, 9)),
        ]
    )
    y_labels = np.array([0] * 12 + [1] * 12 + [2] * 12, dtype=int)
    pipeline = Pipeline([("clf", LogisticRegression(max_iter=200, random_state=42))])
    pipeline.fit(x_samples, y_labels)

    model_path = tmp_path / "model.joblib"
    joblib.dump(pipeline, model_path)

    metadata = {
        "model_version": "stub-logreg-v0.1.0",
        "feature_order": FEATURE_ORDER,
        "classes": ["LOW", "MEDIUM", "HIGH"],
    }
    (tmp_path / "metadata.json").write_text(json.dumps(metadata), encoding="utf-8")
    return model_path


@contextmanager
def make_test_client(
    *,
    model_path: Path,
    api_key: str = "test-api-key",
    env: str = "production",
) -> Iterator[TestClient]:
    settings = Settings(
        ENV="production" if env == "production" else "development",
        AI_SERVICE_API_KEY=api_key,
        MODEL_PATH=model_path,
    )
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()
