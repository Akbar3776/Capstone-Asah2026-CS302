from __future__ import annotations

import argparse
import json
from datetime import datetime, timedelta, timezone
from itertools import product
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
import xgboost
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.utils.class_weight import compute_sample_weight
from xgboost import XGBClassifier

from ml import REPO_ROOT
from ml.features import FEATURE_ORDER

WIB = timezone(timedelta(hours=7))
CLASSES: list[str] = ["LOW", "MEDIUM", "HIGH"]
LABEL_TO_INT: dict[str, int] = {label: idx for idx, label in enumerate(CLASSES)}


def _as_int(value: object) -> int:
    if isinstance(value, (int, np.integer)):
        return int(value)
    raise TypeError(f"Expected int, got {type(value).__name__}")


def _as_float(value: object) -> float:
    if isinstance(value, (int, float, np.integer, np.floating)):
        return float(value)
    raise TypeError(f"Expected float, got {type(value).__name__}")


def _build_candidate_specs(seed: int) -> list[tuple[str, dict[str, object], bool]]:
    specs: list[tuple[str, dict[str, object], bool]] = []
    for c_val in (0.1, 1.0, 5.0):
        specs.append(("logistic_regression", {"C": c_val, "seed": seed}, False))

    for n_est, max_d, min_leaf in product((100, 200), (6, 10, None), (2, 5)):
        specs.append(
            (
                "random_forest",
                {
                    "n_estimators": n_est,
                    "max_depth": max_d,
                    "min_samples_leaf": min_leaf,
                    "seed": seed,
                },
                False,
            )
        )

    for n_est, max_d, lr in product((100, 200), (3, 5), (0.05, 0.1)):
        specs.append(
            (
                "xgboost",
                {
                    "n_estimators": n_est,
                    "max_depth": max_d,
                    "learning_rate": lr,
                    "seed": seed,
                },
                True,
            )
        )
    return specs


def _make_pipeline(
    name: str,
    params: dict[str, object],
    class_weight: str | None = "balanced",
) -> Pipeline:
    seed = _as_int(params["seed"])
    if name == "logistic_regression":
        return Pipeline(
            [
                ("scaler", StandardScaler()),
                (
                    "clf",
                    LogisticRegression(
                        C=_as_float(params["C"]),
                        max_iter=1000,
                        class_weight=class_weight,
                        random_state=seed,
                    ),
                ),
            ]
        )
    if name == "random_forest":
        raw_depth = params["max_depth"]
        max_depth = _as_int(raw_depth) if raw_depth is not None else None
        return Pipeline(
            [
                (
                    "clf",
                    RandomForestClassifier(
                        n_estimators=_as_int(params["n_estimators"]),
                        max_depth=max_depth,
                        min_samples_leaf=_as_int(params["min_samples_leaf"]),
                        class_weight=class_weight,
                        random_state=seed,
                        n_jobs=1,
                    ),
                )
            ]
        )
    return Pipeline(
        [
            (
                "clf",
                XGBClassifier(
                    n_estimators=_as_int(params["n_estimators"]),
                    max_depth=_as_int(params["max_depth"]),
                    learning_rate=_as_float(params["learning_rate"]),
                    objective="multi:softprob",
                    num_class=len(CLASSES),
                    eval_metric="mlogloss",
                    random_state=seed,
                    n_jobs=1,
                ),
            )
        ]
    )


def _cv_f1_macro(
    name: str,
    params: dict[str, object],
    use_sample_weight: bool,
    x_df: pd.DataFrame,
    y_arr: np.ndarray,
    groups: pd.Series,
    seed: int,
    class_weight: str | None = "balanced",
) -> float:
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed)
    scores: list[float] = []
    for tr_idx, va_idx in splitter.split(x_df, y_arr, groups):
        pipe = _make_pipeline(name, params, class_weight=class_weight)
        x_tr, y_tr = x_df.iloc[tr_idx], y_arr[tr_idx]
        x_va, y_va = x_df.iloc[va_idx], y_arr[va_idx]
        if use_sample_weight:
            weights = compute_sample_weight("balanced", y_tr)
            pipe.fit(x_tr, y_tr, clf__sample_weight=weights)
        else:
            pipe.fit(x_tr, y_tr)
        preds = pipe.predict(x_va)
        scores.append(float(f1_score(y_va, preds, average="macro", zero_division=0)))
    return float(np.mean(scores))


def train_models(
    train_csv: Path = REPO_ROOT / "data" / "processed" / "train.csv",
    artifacts_dir: Path = REPO_ROOT / "ml" / "artifacts",
    seed: int = 42,
) -> dict[str, object]:
    src = train_csv if train_csv.is_absolute() else (REPO_ROOT / train_csv)
    dst = artifacts_dir if artifacts_dir.is_absolute() else (REPO_ROOT / artifacts_dir)
    dst.mkdir(parents=True, exist_ok=True)

    train_df = pd.read_csv(src)
    x_train = train_df[FEATURE_ORDER]
    y_train = np.array([LABEL_TO_INT[str(lbl)] for lbl in train_df["label"]], dtype=int)
    groups = train_df["customer_id"]

    best_per_family: dict[str, dict[str, object]] = {}
    best_overall: tuple[float, str, dict[str, object], bool] | None = None

    for name, params, use_sw in _build_candidate_specs(seed):
        cv_score = _cv_f1_macro(name, params, use_sw, x_train, y_train, groups, seed)
        prev = best_per_family.get(name)
        if prev is None or cv_score > _as_float(prev["cv_f1_macro"]):
            best_per_family[name] = {
                "cv_f1_macro": round(cv_score, 4),
                "params": params,
            }
        if best_overall is None or cv_score > best_overall[0]:
            best_overall = (cv_score, name, params, use_sw)

    assert best_overall is not None
    best_score, best_name, best_params, best_use_sw = best_overall
    final_pipeline = _make_pipeline(best_name, best_params)
    if best_use_sw:
        final_pipeline.fit(
            x_train, y_train, clf__sample_weight=compute_sample_weight("balanced", y_train)
        )
    else:
        final_pipeline.fit(x_train, y_train)

    model_version = f"{best_name}-v1.0.0"
    joblib.dump(final_pipeline, dst / "model.joblib")

    metadata: dict[str, object] = {
        "model_version": model_version,
        "model_type": best_name,
        "feature_order": FEATURE_ORDER,
        "classes": CLASSES,
        "best_params": best_params,
        "trained_at": datetime.now(WIB).isoformat(timespec="seconds"),
        "versions": {
            "scikit-learn": sklearn.__version__,
            "xgboost": xgboost.__version__,
            "numpy": np.__version__,
            "joblib": joblib.__version__,
        },
    }
    (dst / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")

    metrics_path = dst / "metrics.json"
    metrics_payload: dict[str, object] = {
        "model_version": model_version,
        "selected_model": best_name,
        "best_params": best_params,
        "cv_f1_macro": round(best_score, 4),
        "candidates": best_per_family,
    }
    metrics_path.write_text(json.dumps(metrics_payload, indent=2) + "\n", encoding="utf-8")
    return metrics_payload


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train and select priority classification model.")
    parser.add_argument("--train-csv", type=Path, default=Path("data/processed/train.csv"))
    parser.add_argument("--artifacts-dir", type=Path, default=Path("ml/artifacts"))
    parser.add_argument("--seed", type=int, default=42)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    result = train_models(args.train_csv, args.artifacts_dir, seed=args.seed)
    print(
        f"Selected {result['selected_model']} ({result['model_version']}) "
        f"with CV F1-macro={result['cv_f1_macro']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
