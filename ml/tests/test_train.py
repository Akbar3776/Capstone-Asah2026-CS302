from __future__ import annotations

import json
import random
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ml.baseline import evaluate_baseline
from ml.evaluate import main as evaluate_main
from ml.features import FEATURE_ORDER
from ml.train import CLASSES, train_models


def _make_mini_split(tmp_path: Path, n_customers: int = 60, seed: int = 42) -> tuple[Path, Path]:
    rng = random.Random(seed)
    rows: list[dict[str, object]] = []
    for idx in range(n_customers):
        cid = f"00000000-0000-4000-8000-{idx:012d}"
        cls = CLASSES[idx % 3]
        for cut_idx, cutoff in enumerate(("2026-09-01", "2026-10-01")):
            if cls == "HIGH":
                row = {
                    "days_since_last_visit": rng.randint(35, 120),
                    "visits_30d": 0,
                    "visits_90d": rng.randint(0, 1),
                    "no_show_rate_90d": round(rng.uniform(0.3, 0.8), 3),
                    "cancel_rate_90d": round(rng.uniform(0.1, 0.4), 3),
                    "reminders_sent_90d": rng.randint(1, 3),
                    "response_rate_90d": round(rng.uniform(0.0, 0.25), 3),
                    "consecutive_no_response": rng.randint(1, 4),
                    "tenure_days": 60 + cut_idx * 30,
                }
            elif cls == "MEDIUM":
                row = {
                    "days_since_last_visit": rng.randint(7, 15),
                    "visits_30d": 3,
                    "visits_90d": rng.randint(4, 7),
                    "no_show_rate_90d": round(rng.uniform(0.12, 0.18), 3),
                    "cancel_rate_90d": round(rng.uniform(0.05, 0.2), 3),
                    "reminders_sent_90d": rng.randint(2, 5),
                    "response_rate_90d": round(rng.uniform(0.62, 0.72), 3),
                    "consecutive_no_response": rng.randint(0, 1),
                    "tenure_days": 90 + cut_idx * 30,
                }
            else:
                row = {
                    "days_since_last_visit": rng.randint(0, 5),
                    "visits_30d": rng.randint(5, 9),
                    "visits_90d": rng.randint(14, 24),
                    "no_show_rate_90d": 0.0,
                    "cancel_rate_90d": round(rng.uniform(0.0, 0.05), 3),
                    "reminders_sent_90d": rng.randint(4, 8),
                    "response_rate_90d": round(rng.uniform(0.85, 1.0), 3),
                    "consecutive_no_response": 0,
                    "tenure_days": 120 + cut_idx * 30,
                }
            rows.append({"customer_id": cid, "cutoff": cutoff, **row, "label": cls})

    full_df = pd.DataFrame(rows)
    split_cust = {f"00000000-0000-4000-8000-{i:012d}" for i in range(int(n_customers * 0.8))}
    train_df = full_df[full_df["customer_id"].isin(split_cust)].reset_index(drop=True)
    test_df = full_df[~full_df["customer_id"].isin(split_cust)].reset_index(drop=True)

    train_csv = tmp_path / "train.csv"
    test_csv = tmp_path / "test.csv"
    train_df.to_csv(train_csv, index=False, lineterminator="\n")
    test_df.to_csv(test_csv, index=False, lineterminator="\n")
    return train_csv, test_csv


def test_train_and_evaluate_pipeline_and_determinism(tmp_path: Path) -> None:
    train_csv, test_csv = _make_mini_split(tmp_path)
    art_a = tmp_path / "art_a"
    art_b = tmp_path / "art_b"

    train_models(train_csv=train_csv, artifacts_dir=art_a, seed=42)
    train_models(train_csv=train_csv, artifacts_dir=art_b, seed=42)

    metadata = json.loads((art_a / "metadata.json").read_text(encoding="utf-8"))
    assert metadata["feature_order"] == FEATURE_ORDER
    assert metadata["classes"] == ["LOW", "MEDIUM", "HIGH"]
    assert set(["scikit-learn", "xgboost", "numpy", "joblib"]).issubset(
        set(metadata["versions"].keys())
    )

    model_a = joblib.load(art_a / "model.joblib")
    model_b = joblib.load(art_b / "model.joblib")
    test_df = pd.read_csv(test_csv)
    x_test = test_df[FEATURE_ORDER]

    proba_a = model_a.predict_proba(x_test)
    proba_b = model_b.predict_proba(x_test)
    assert proba_a.shape == (len(test_df), 3)
    assert np.allclose(proba_a.sum(axis=1), 1.0, atol=1e-6)
    assert np.allclose(proba_a, proba_b, atol=1e-9)

    baseline_path = art_a / "baseline_metrics.json"
    evaluate_baseline(test_csv=test_csv, out_path=baseline_path)

    exit_pass = evaluate_main(
        [
            "--test-csv",
            str(test_csv),
            "--artifacts-dir",
            str(art_a),
            "--baseline-path",
            str(baseline_path),
            "--min-f1",
            "0.75",
        ]
    )
    assert exit_pass == 0
    assert (art_a / "confusion_matrix.png").is_file()
    metrics_pass = json.loads((art_a / "metrics.json").read_text(encoding="utf-8"))
    assert metrics_pass["gate_passed"] is True

    exit_fail = evaluate_main(
        [
            "--test-csv",
            str(test_csv),
            "--artifacts-dir",
            str(art_a),
            "--baseline-path",
            str(baseline_path),
            "--min-f1",
            "1.01",
        ]
    )
    assert exit_fail == 1
    metrics_fail = json.loads((art_a / "metrics.json").read_text(encoding="utf-8"))
    assert metrics_fail["gate_passed"] is False
