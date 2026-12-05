from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)

from ml import REPO_ROOT

CLASSES: list[str] = ["LOW", "MEDIUM", "HIGH"]


def predict_baseline(df: pd.DataFrame) -> list[str]:
    predictions: list[str] = []
    for row in df.itertuples(index=False):
        days_since = float(row.days_since_last_visit)
        visits_30d = float(row.visits_30d)
        no_show_rate = float(row.no_show_rate_90d)
        response_rate = float(row.response_rate_90d)
        consec_nr = float(row.consecutive_no_response)

        if days_since > 21 or visits_30d == 0 or consec_nr >= 2:
            predictions.append("HIGH")
        elif visits_30d <= 2 or no_show_rate >= 0.2 or response_rate < 0.6:
            predictions.append("MEDIUM")
        else:
            predictions.append("LOW")
    return predictions


def evaluate_baseline(
    test_csv: Path = REPO_ROOT / "data" / "processed" / "test.csv",
    out_path: Path = REPO_ROOT / "ml" / "artifacts" / "baseline_metrics.json",
) -> dict[str, object]:
    src = test_csv if test_csv.is_absolute() else (REPO_ROOT / test_csv)
    dst = out_path if out_path.is_absolute() else (REPO_ROOT / out_path)
    dst.parent.mkdir(parents=True, exist_ok=True)

    df = pd.read_csv(src)
    y_true = df["label"].astype(str).tolist()
    y_pred = predict_baseline(df)

    metrics: dict[str, object] = {
        "model": "rule_based_baseline",
        "test_samples": len(y_true),
        "classes": CLASSES,
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision_macro": round(
            float(
                precision_score(y_true, y_pred, labels=CLASSES, average="macro", zero_division=0)
            ),
            4,
        ),
        "recall_macro": round(
            float(recall_score(y_true, y_pred, labels=CLASSES, average="macro", zero_division=0)),
            4,
        ),
        "f1_macro": round(
            float(f1_score(y_true, y_pred, labels=CLASSES, average="macro", zero_division=0)),
            4,
        ),
        "confusion_matrix": confusion_matrix(y_true, y_pred, labels=CLASSES).tolist(),
        "classification_report": classification_report(
            y_true, y_pred, labels=CLASSES, output_dict=True, zero_division=0
        ),
    }
    dst.write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    return metrics


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Evaluate rule-based baseline on test set.")
    parser.add_argument("--test-csv", type=Path, default=Path("data/processed/test.csv"))
    parser.add_argument("--out", type=Path, default=Path("ml/artifacts/baseline_metrics.json"))
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    metrics = evaluate_baseline(args.test_csv, args.out)
    print(f"Baseline F1-macro={metrics['f1_macro']}, accuracy={metrics['accuracy']} -> {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
