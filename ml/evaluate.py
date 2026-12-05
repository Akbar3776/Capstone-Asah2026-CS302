from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd
import seaborn as sns
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)

from ml import REPO_ROOT
from ml.features import FEATURE_ORDER


def evaluate_model(
    test_csv: Path = REPO_ROOT / "data" / "processed" / "test.csv",
    artifacts_dir: Path = REPO_ROOT / "ml" / "artifacts",
    baseline_path: Path = REPO_ROOT / "ml" / "artifacts" / "baseline_metrics.json",
    min_f1: float = 0.75,
) -> tuple[dict[str, object], bool]:
    src = test_csv if test_csv.is_absolute() else (REPO_ROOT / test_csv)
    art = artifacts_dir if artifacts_dir.is_absolute() else (REPO_ROOT / artifacts_dir)
    base_file = baseline_path if baseline_path.is_absolute() else (REPO_ROOT / baseline_path)

    metadata = json.loads((art / "metadata.json").read_text(encoding="utf-8"))
    classes: list[str] = list(metadata["classes"])
    feature_order: list[str] = list(metadata["feature_order"])
    assert feature_order == FEATURE_ORDER, f"Feature order mismatch: {feature_order}"

    model = joblib.load(art / "model.joblib")
    test_df = pd.read_csv(src)
    x_test = test_df[feature_order]
    y_true = test_df["label"].astype(str).tolist()
    pred_indices = model.predict(x_test)
    y_pred = [classes[int(idx)] for idx in pred_indices]

    acc = round(float(accuracy_score(y_true, y_pred)), 4)
    prec = round(
        float(precision_score(y_true, y_pred, labels=classes, average="macro", zero_division=0)),
        4,
    )
    rec = round(
        float(recall_score(y_true, y_pred, labels=classes, average="macro", zero_division=0)),
        4,
    )
    f1_mac = round(
        float(f1_score(y_true, y_pred, labels=classes, average="macro", zero_division=0)),
        4,
    )
    cm = confusion_matrix(y_true, y_pred, labels=classes)
    report_dict = classification_report(
        y_true, y_pred, labels=classes, output_dict=True, zero_division=0
    )

    fig, ax = plt.subplots(figsize=(6, 5))
    sns.heatmap(
        cm,
        annot=True,
        fmt="d",
        cmap="Blues",
        xticklabels=classes,
        yticklabels=classes,
        ax=ax,
    )
    ax.set_title(f"Confusion Matrix — {metadata['model_version']}")
    ax.set_xlabel("Prediksi Model")
    ax.set_ylabel("Label Aktual")
    fig.tight_layout()
    fig.savefig(art / "confusion_matrix.png", dpi=150)
    plt.close(fig)

    baseline_metrics = json.loads(base_file.read_text(encoding="utf-8"))
    baseline_f1 = float(baseline_metrics["f1_macro"])
    gate_passed = (f1_mac >= min_f1) and (f1_mac > baseline_f1)

    metrics_file = art / "metrics.json"
    metrics_payload = json.loads(metrics_file.read_text(encoding="utf-8"))
    metrics_payload["test_metrics"] = {
        "test_samples": len(y_true),
        "accuracy": acc,
        "precision_macro": prec,
        "recall_macro": rec,
        "f1_macro": f1_mac,
        "confusion_matrix": cm.tolist(),
        "classification_report": report_dict,
    }
    metrics_payload["baseline_comparison"] = {
        "baseline_f1_macro": baseline_f1,
        "baseline_accuracy": float(baseline_metrics["accuracy"]),
        "f1_delta": round(f1_mac - baseline_f1, 4),
    }
    metrics_payload["min_f1_gate"] = min_f1
    metrics_payload["gate_passed"] = gate_passed
    metrics_file.write_text(json.dumps(metrics_payload, indent=2) + "\n", encoding="utf-8")

    print(classification_report(y_true, y_pred, labels=classes, zero_division=0))
    print(
        f"Test F1-macro={f1_mac:.4f} (min={min_f1:.2f}, baseline={baseline_f1:.4f}) -> "
        f"gate_passed={gate_passed}"
    )
    return metrics_payload, gate_passed


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Evaluate trained model against test set and gate."
    )
    parser.add_argument("--test-csv", type=Path, default=Path("data/processed/test.csv"))
    parser.add_argument("--artifacts-dir", type=Path, default=Path("ml/artifacts"))
    parser.add_argument(
        "--baseline-path", type=Path, default=Path("ml/artifacts/baseline_metrics.json")
    )
    parser.add_argument("--min-f1", type=float, default=0.75)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    _, gate_passed = evaluate_model(
        test_csv=args.test_csv,
        artifacts_dir=args.artifacts_dir,
        baseline_path=args.baseline_path,
        min_f1=args.min_f1,
    )
    return 0 if gate_passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
