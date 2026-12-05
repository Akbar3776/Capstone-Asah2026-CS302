from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from ml.baseline import evaluate_baseline, predict_baseline
from ml.features import FEATURE_ORDER


def test_predict_baseline_rules() -> None:
    samples = pd.DataFrame(
        [
            {
                "days_since_last_visit": 30,
                "visits_30d": 0,
                "visits_90d": 1,
                "no_show_rate_90d": 0.0,
                "cancel_rate_90d": 0.0,
                "reminders_sent_90d": 1,
                "response_rate_90d": 1.0,
                "consecutive_no_response": 0,
                "tenure_days": 90,
            },
            {
                "days_since_last_visit": 8,
                "visits_30d": 2,
                "visits_90d": 5,
                "no_show_rate_90d": 0.1,
                "cancel_rate_90d": 0.0,
                "reminders_sent_90d": 4,
                "response_rate_90d": 0.75,
                "consecutive_no_response": 0,
                "tenure_days": 120,
            },
            {
                "days_since_last_visit": 2,
                "visits_30d": 6,
                "visits_90d": 18,
                "no_show_rate_90d": 0.0,
                "cancel_rate_90d": 0.05,
                "reminders_sent_90d": 6,
                "response_rate_90d": 1.0,
                "consecutive_no_response": 0,
                "tenure_days": 150,
            },
        ],
        columns=FEATURE_ORDER,
    )
    preds = predict_baseline(samples)
    assert preds == ["HIGH", "MEDIUM", "LOW"]


def test_evaluate_baseline_writes_metrics_json(tmp_path: Path) -> None:
    test_csv = tmp_path / "test.csv"
    metrics_out = tmp_path / "baseline_metrics.json"
    df = pd.DataFrame(
        [
            {
                "customer_id": "c1",
                "cutoff": "2026-10-31T23:59:59+07:00",
                "days_since_last_visit": 30,
                "visits_30d": 0,
                "visits_90d": 0,
                "no_show_rate_90d": 0.0,
                "cancel_rate_90d": 0.0,
                "reminders_sent_90d": 1,
                "response_rate_90d": 0.0,
                "consecutive_no_response": 1,
                "tenure_days": 60,
                "label": "HIGH",
            },
            {
                "customer_id": "c2",
                "cutoff": "2026-10-31T23:59:59+07:00",
                "days_since_last_visit": 6,
                "visits_30d": 2,
                "visits_90d": 4,
                "no_show_rate_90d": 0.2,
                "cancel_rate_90d": 0.0,
                "reminders_sent_90d": 2,
                "response_rate_90d": 0.5,
                "consecutive_no_response": 0,
                "tenure_days": 90,
                "label": "MEDIUM",
            },
            {
                "customer_id": "c3",
                "cutoff": "2026-10-31T23:59:59+07:00",
                "days_since_last_visit": 1,
                "visits_30d": 7,
                "visits_90d": 20,
                "no_show_rate_90d": 0.0,
                "cancel_rate_90d": 0.0,
                "reminders_sent_90d": 6,
                "response_rate_90d": 1.0,
                "consecutive_no_response": 0,
                "tenure_days": 180,
                "label": "LOW",
            },
        ]
    )
    df.to_csv(test_csv, index=False, lineterminator="\n")

    result = evaluate_baseline(test_csv=test_csv, out_path=metrics_out)
    loaded = json.loads(metrics_out.read_text(encoding="utf-8"))
    assert loaded == result
    for key in (
        "accuracy",
        "precision_macro",
        "recall_macro",
        "f1_macro",
        "classes",
        "confusion_matrix",
        "classification_report",
    ):
        assert key in loaded
    assert loaded["f1_macro"] == 1.0
