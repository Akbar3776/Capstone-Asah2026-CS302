from __future__ import annotations

import argparse
import json
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from ml.features import FEATURE_ORDER, compute_features

PRIORITY_LABELS: tuple[str, ...] = ("LOW", "MEDIUM", "HIGH")


def _shift_date_series(series: pd.Series, shift_days: int) -> pd.Series:
    if shift_days == 0:
        return series
    delta = timedelta(days=shift_days)
    return series.map(
        lambda v: (date.fromisoformat(str(v)) + delta).isoformat() if str(v).strip() else ""
    )


def _shift_ts_series(series: pd.Series, shift_days: int) -> pd.Series:
    if shift_days == 0 or len(series) == 0:
        return series
    delta = pd.Timedelta(days=shift_days)
    mask = series.astype(str).str.strip() != ""
    if not mask.any():
        return series
    shifted = series.copy()
    parsed = pd.to_datetime(series[mask], utc=True) + delta
    shifted.loc[mask] = parsed.dt.strftime("%Y-%m-%dT%H:%M:%S+00:00")
    return shifted


def _load_shifted_tables(data_dir: Path, anchor_date: str) -> dict[str, pd.DataFrame]:
    meta = json.loads((data_dir / "meta.json").read_text(encoding="utf-8"))
    dataset_end = date.fromisoformat(str(meta["dataset_end_date"]))
    anchor = date.fromisoformat(anchor_date)
    shift_days = (anchor - dataset_end).days

    customers = pd.read_csv(data_dir / "customers.csv", dtype=str, keep_default_na=False)
    schedules = pd.read_csv(data_dir / "schedules.csv", dtype=str, keep_default_na=False)
    bookings = pd.read_csv(data_dir / "bookings.csv", dtype=str, keep_default_na=False)
    reminders = pd.read_csv(data_dir / "reminders.csv", dtype=str, keep_default_na=False)

    customers["joined_at"] = _shift_date_series(customers["joined_at"], shift_days)
    schedules["starts_at"] = _shift_ts_series(schedules["starts_at"], shift_days)
    for col in ("created_at", "sent_at", "closed_at"):
        reminders[col] = _shift_ts_series(reminders[col], shift_days)

    return {
        "customers": customers,
        "schedules": schedules,
        "bookings": bookings,
        "reminders": reminders,
    }


def _predict_offline_labels(
    features_df: pd.DataFrame, model_dir: Path
) -> tuple[dict[str, str], str]:
    model_path = model_dir / "model.joblib"
    meta_path = model_dir / "metadata.json"
    metadata: dict[str, Any] = json.loads(meta_path.read_text(encoding="utf-8"))
    model = joblib.load(model_path)

    feature_order = [str(name) for name in metadata["feature_order"]]
    classes = [str(cls) for cls in metadata["classes"]]
    model_version = str(metadata["model_version"])

    matrix = features_df[feature_order].to_numpy(dtype=np.float64)
    proba_matrix = model.predict_proba(matrix)

    resolved_classes: list[str] = []
    for raw_cls in model.classes_:
        if isinstance(raw_cls, (int, np.integer)):
            resolved_classes.append(classes[int(raw_cls)])
        else:
            resolved_classes.append(str(raw_cls))

    predicted: dict[str, str] = {}
    for cid, row in zip(features_df["customer_id"], proba_matrix, strict=True):
        probs = {lbl: 0.0 for lbl in PRIORITY_LABELS}
        for cls_label, val in zip(resolved_classes, row, strict=True):
            probs[cls_label] = float(val)
        best_label = max(PRIORITY_LABELS, key=lambda lbl: probs[lbl])
        predicted[str(cid)] = best_label

    return predicted, model_version


def run_parity_check(
    app_json_path: Path,
    data_dir: Path,
    model_dir: Path,
    anchor_override: str | None = None,
    tol: float = 1e-6,
) -> tuple[bool, dict[str, Any]]:
    payload: dict[str, Any] = json.loads(app_json_path.read_text(encoding="utf-8"))
    as_of = str(payload["as_of"])
    anchor_date = anchor_override or str(payload["anchor_date"])
    app_features: dict[str, dict[str, float]] = payload["features"]
    app_labels: dict[str, str] = payload.get("labels", {})

    tables = _load_shifted_tables(data_dir, anchor_date)
    ml_df = compute_features(tables, as_of=as_of)

    ml_by_cid: dict[str, dict[str, float]] = {}
    for row in ml_df.to_dict(orient="records"):
        cid = str(row["customer_id"])
        ml_by_cid[cid] = {feat: float(row[feat]) for feat in FEATURE_ORDER}

    missing_customers = sorted(set(ml_by_cid.keys()) ^ set(app_features.keys()))
    feature_mismatches: list[dict[str, Any]] = []

    for cid, ml_vals in ml_by_cid.items():
        if cid not in app_features:
            continue
        app_vals = app_features[cid]
        for feat in FEATURE_ORDER:
            app_v = float(app_vals[feat])
            ml_v = float(ml_vals[feat])
            diff = abs(app_v - ml_v)
            if diff > tol:
                feature_mismatches.append(
                    {
                        "customer_id": cid,
                        "feature": feat,
                        "app_value": app_v,
                        "ml_value": ml_v,
                        "diff": diff,
                    }
                )

    label_mismatches: list[dict[str, str]] = []
    labels_checked = 0
    model_version: str | None = None
    model_file = model_dir / "model.joblib"
    if model_file.exists() and len(app_labels) > 0:
        offline_labels, model_version = _predict_offline_labels(ml_df, model_dir)
        for cid, db_label in app_labels.items():
            labels_checked += 1
            off_label = offline_labels.get(cid)
            if off_label != db_label:
                label_mismatches.append(
                    {
                        "customer_id": cid,
                        "app_label": str(db_label),
                        "offline_label": str(off_label),
                    }
                )

    ok = (
        len(missing_customers) == 0
        and len(feature_mismatches) == 0
        and len(label_mismatches) == 0
        and labels_checked == len(ml_by_cid)
    )
    summary = {
        "as_of": as_of,
        "anchor_date": anchor_date,
        "customers_checked": len(ml_by_cid),
        "missing_customers": len(missing_customers),
        "feature_mismatches": len(feature_mismatches),
        "labels_checked": labels_checked,
        "label_mismatches": len(label_mismatches),
        "model_version": model_version,
        "sample_feature_mismatches": feature_mismatches[:10],
        "sample_label_mismatches": label_mismatches[:10],
    }
    return ok, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Check parity of backend vs ML pipeline.")
    parser.add_argument("app_features_json", type=Path, help="Exported JSON from backend")
    parser.add_argument("--data-dir", type=Path, default=Path("data/synthetic"))
    parser.add_argument("--model-dir", type=Path, default=Path("ai-service/models"))
    parser.add_argument("--anchor-date", type=str, default=None)
    parser.add_argument("--tol", type=float, default=1e-6)
    args = parser.parse_args()

    ok, summary = run_parity_check(
        app_json_path=args.app_features_json,
        data_dir=args.data_dir,
        model_dir=args.model_dir,
        anchor_override=args.anchor_date,
        tol=args.tol,
    )
    print(json.dumps(summary, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
