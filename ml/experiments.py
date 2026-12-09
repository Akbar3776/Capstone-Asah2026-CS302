from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import f1_score, recall_score
from sklearn.utils.class_weight import compute_sample_weight

from ml import REPO_ROOT
from ml.features import FEATURE_ORDER
from ml.train import (
    CLASSES,
    LABEL_TO_INT,
    _build_candidate_specs,
    _cv_f1_macro,
    _make_pipeline,
)

FEATURE_GROUPS: dict[str, tuple[str, ...]] = {
    "recency_frequency": ("days_since_last_visit", "visits_30d", "visits_90d"),
    "reliability": ("no_show_rate_90d", "cancel_rate_90d"),
    "reminder_engagement": (
        "reminders_sent_90d",
        "response_rate_90d",
        "consecutive_no_response",
    ),
    "tenure": ("tenure_days",),
}

DEFAULT_LIBRARY_PARAMS: dict[str, dict[str, object]] = {
    "logistic_regression": {"C": 1.0},
    "random_forest": {"n_estimators": 100, "max_depth": None, "min_samples_leaf": 1},
    "xgboost": {"n_estimators": 100, "max_depth": 6, "learning_rate": 0.3},
}


def _resolve_path(path: Path) -> Path:
    return path if path.is_absolute() else (REPO_ROOT / path)


def _split_distribution(df: pd.DataFrame) -> dict[str, object]:
    total = int(len(df))
    classes_dist: dict[str, dict[str, float | int]] = {}
    for cls in CLASSES:
        count = int((df["label"] == cls).sum())
        pct = round(count / total * 100.0, 4) if total > 0 else 0.0
        classes_dist[cls] = {"count": count, "pct": pct}
    return {"total": total, "classes": classes_dist}


def compute_class_distribution(train_df: pd.DataFrame, test_df: pd.DataFrame) -> dict[str, object]:
    train_dist = _split_distribution(train_df)
    test_dist = _split_distribution(test_df)
    train_classes = train_dist["classes"]
    assert isinstance(train_classes, dict)
    counts = [int(train_classes[cls]["count"]) for cls in CLASSES]
    min_count = min(counts)
    imbalance_ratio = round(max(counts) / min_count, 4) if min_count > 0 else 0.0
    return {
        "train": train_dist,
        "test": test_dist,
        "imbalance_ratio": imbalance_ratio,
    }


def _evaluate_variant_metrics(
    name: str,
    params: dict[str, object],
    use_sample_weight: bool,
    class_weight: str | None,
    x_train: pd.DataFrame,
    y_train: np.ndarray,
    groups: pd.Series,
    x_test: pd.DataFrame,
    y_test: np.ndarray,
    seed: int,
) -> tuple[float, float, dict[str, float]]:
    cv_f1 = _cv_f1_macro(
        name,
        params,
        use_sample_weight,
        x_train,
        y_train,
        groups,
        seed,
        class_weight=class_weight,
    )
    pipe = _make_pipeline(name, params, class_weight=class_weight)
    if use_sample_weight:
        weights = compute_sample_weight("balanced", y_train)
        pipe.fit(x_train, y_train, clf__sample_weight=weights)
    else:
        pipe.fit(x_train, y_train)
    preds = pipe.predict(x_test)
    test_f1 = float(f1_score(y_test, preds, average="macro", zero_division=0))
    recalls = recall_score(
        y_test,
        preds,
        labels=list(range(len(CLASSES))),
        average=None,
        zero_division=0,
    )
    recall_map = {cls: round(float(recalls[idx]), 4) for idx, cls in enumerate(CLASSES)}
    return round(cv_f1, 4), round(test_f1, 4), recall_map


def _evaluate_variant(
    name: str,
    params: dict[str, object],
    use_sample_weight: bool,
    class_weight: str | None,
    x_train: pd.DataFrame,
    y_train: np.ndarray,
    groups: pd.Series,
    x_test: pd.DataFrame,
    y_test: np.ndarray,
    seed: int,
) -> dict[str, object]:
    cv_f1, test_f1, recall_map = _evaluate_variant_metrics(
        name,
        params,
        use_sample_weight,
        class_weight,
        x_train,
        y_train,
        groups,
        x_test,
        y_test,
        seed,
    )
    return {
        "cv_f1_macro": cv_f1,
        "test_f1_macro": test_f1,
        "test_recall_per_class": recall_map,
    }


def _run_imbalance_experiments(
    candidates: dict[str, dict[str, object]],
    x_train: pd.DataFrame,
    y_train: np.ndarray,
    groups: pd.Series,
    x_test: pd.DataFrame,
    y_test: np.ndarray,
    seed: int,
) -> dict[str, object]:
    rf_params = dict(candidates["random_forest"]["params"])
    rf_params.setdefault("seed", seed)
    xgb_params = dict(candidates["xgboost"]["params"])
    xgb_params.setdefault("seed", seed)

    return {
        "random_forest": {
            "balanced": _evaluate_variant(
                "random_forest",
                rf_params,
                False,
                "balanced",
                x_train,
                y_train,
                groups,
                x_test,
                y_test,
                seed,
            ),
            "none": _evaluate_variant(
                "random_forest",
                rf_params,
                False,
                None,
                x_train,
                y_train,
                groups,
                x_test,
                y_test,
                seed,
            ),
        },
        "xgboost": {
            "balanced": _evaluate_variant(
                "xgboost",
                xgb_params,
                True,
                None,
                x_train,
                y_train,
                groups,
                x_test,
                y_test,
                seed,
            ),
            "none": _evaluate_variant(
                "xgboost",
                xgb_params,
                False,
                None,
                x_train,
                y_train,
                groups,
                x_test,
                y_test,
                seed,
            ),
        },
    }


def _run_tuning_experiments(
    candidates: dict[str, dict[str, object]],
    x_train: pd.DataFrame,
    y_train: np.ndarray,
    groups: pd.Series,
    seed: int,
) -> dict[str, object]:
    specs = _build_candidate_specs(seed)
    grid_sizes: dict[str, int] = {}
    family_use_sw: dict[str, bool] = {}
    for family, _, use_sw in specs:
        grid_sizes[family] = grid_sizes.get(family, 0) + 1
        family_use_sw[family] = use_sw

    results: dict[str, object] = {}
    for family in ("logistic_regression", "random_forest", "xgboost"):
        default_params = DEFAULT_LIBRARY_PARAMS[family]
        default_full_params: dict[str, object] = {**default_params, "seed": seed}
        best_full_params = dict(candidates[family]["params"])
        best_full_params.setdefault("seed", seed)
        best_params_clean = {k: v for k, v in best_full_params.items() if k != "seed"}

        default_cv = round(
            _cv_f1_macro(
                family,
                default_full_params,
                family_use_sw[family],
                x_train,
                y_train,
                groups,
                seed,
            ),
            4,
        )
        tuned_cv = round(
            _cv_f1_macro(
                family,
                best_full_params,
                family_use_sw[family],
                x_train,
                y_train,
                groups,
                seed,
            ),
            4,
        )
        results[family] = {
            "grid_size": grid_sizes[family],
            "default_params": default_params,
            "best_params": best_params_clean,
            "default_cv_f1_macro": default_cv,
            "tuned_cv_f1_macro": tuned_cv,
            "delta": round(tuned_cv - default_cv, 4),
        }
    return results


def _run_feature_ablation(
    rf_params: dict[str, object],
    full_cv: float,
    full_test: float,
    x_train: pd.DataFrame,
    y_train: np.ndarray,
    groups: pd.Series,
    x_test: pd.DataFrame,
    y_test: np.ndarray,
    seed: int,
) -> dict[str, object]:
    group_results: dict[str, object] = {}
    for group_name, dropped in FEATURE_GROUPS.items():
        remaining = [feat for feat in FEATURE_ORDER if feat not in dropped]
        cv_val, test_val, _ = _evaluate_variant_metrics(
            "random_forest",
            rf_params,
            False,
            "balanced",
            x_train[remaining],
            y_train,
            groups,
            x_test[remaining],
            y_test,
            seed,
        )
        group_results[group_name] = {
            "dropped_features": list(dropped),
            "remaining_feature_count": len(remaining),
            "cv_f1_macro": cv_val,
            "test_f1_macro": test_val,
            "delta_cv": round(cv_val - full_cv, 4),
        }
    return {
        "full_cv_f1_macro": full_cv,
        "full_test_f1_macro": full_test,
        "groups": group_results,
    }


def run_experiments(
    train_csv: Path = REPO_ROOT / "data" / "processed" / "train.csv",
    test_csv: Path = REPO_ROOT / "data" / "processed" / "test.csv",
    metrics_path: Path = REPO_ROOT / "ml" / "artifacts" / "metrics.json",
    out_path: Path = REPO_ROOT / "ml" / "artifacts" / "experiments.json",
    seed: int = 42,
) -> dict[str, object]:
    train_src = _resolve_path(train_csv)
    test_src = _resolve_path(test_csv)
    metrics_src = _resolve_path(metrics_path)
    dst = _resolve_path(out_path)
    dst.parent.mkdir(parents=True, exist_ok=True)

    train_df = pd.read_csv(train_src)
    test_df = pd.read_csv(test_src)
    metrics_data = json.loads(metrics_src.read_text(encoding="utf-8"))
    candidates: dict[str, dict[str, object]] = dict(metrics_data["candidates"])

    x_train = train_df[FEATURE_ORDER]
    y_train = np.array([LABEL_TO_INT[str(lbl)] for lbl in train_df["label"]], dtype=int)
    groups = train_df["customer_id"]

    x_test = test_df[FEATURE_ORDER]
    y_test = np.array([LABEL_TO_INT[str(lbl)] for lbl in test_df["label"]], dtype=int)

    class_distribution = compute_class_distribution(train_df, test_df)
    imbalance = _run_imbalance_experiments(
        candidates, x_train, y_train, groups, x_test, y_test, seed
    )
    tuning = _run_tuning_experiments(candidates, x_train, y_train, groups, seed)

    rf_params = dict(candidates["random_forest"]["params"])
    rf_params.setdefault("seed", seed)
    rf_balanced = imbalance["random_forest"]
    assert isinstance(rf_balanced, dict)
    rf_full = rf_balanced["balanced"]
    assert isinstance(rf_full, dict)
    feature_ablation = _run_feature_ablation(
        rf_params,
        float(rf_full["cv_f1_macro"]),
        float(rf_full["test_f1_macro"]),
        x_train,
        y_train,
        groups,
        x_test,
        y_test,
        seed,
    )

    payload: dict[str, object] = {
        "class_distribution": class_distribution,
        "imbalance": imbalance,
        "tuning": tuning,
        "feature_ablation": feature_ablation,
    }
    dst.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return payload


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run imbalance, tuning, and feature ablation experiments."
    )
    parser.add_argument("--train-csv", type=Path, default=Path("data/processed/train.csv"))
    parser.add_argument("--test-csv", type=Path, default=Path("data/processed/test.csv"))
    parser.add_argument("--metrics-path", type=Path, default=Path("ml/artifacts/metrics.json"))
    parser.add_argument("--out", type=Path, default=Path("ml/artifacts/experiments.json"))
    parser.add_argument("--seed", type=int, default=42)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    result = run_experiments(
        train_csv=args.train_csv,
        test_csv=args.test_csv,
        metrics_path=args.metrics_path,
        out_path=args.out,
        seed=args.seed,
    )
    dist = result["class_distribution"]
    assert isinstance(dist, dict)
    print(
        f"Experiments saved to {_resolve_path(args.out)} "
        f"(imbalance_ratio={dist['imbalance_ratio']})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
