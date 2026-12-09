from __future__ import annotations

import hashlib
import json
import random
from pathlib import Path

import pandas as pd
import pytest

import ml.experiments as exp_mod
from ml.experiments import (
    FEATURE_GROUPS,
    compute_class_distribution,
    run_experiments,
)
from ml.features import FEATURE_ORDER
from ml.train import CLASSES, _make_pipeline


def _make_mini_experiment_inputs(
    tmp_path: Path, n_customers: int = 24, seed: int = 42
) -> tuple[Path, Path, Path]:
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
    assert len(full_df) <= 60

    train_cids = {f"00000000-0000-4000-8000-{i:012d}" for i in range(18)}
    train_df = full_df[full_df["customer_id"].isin(train_cids)].reset_index(drop=True)
    test_df = full_df[~full_df["customer_id"].isin(train_cids)].reset_index(drop=True)

    train_csv = tmp_path / "train.csv"
    test_csv = tmp_path / "test.csv"
    train_df.to_csv(train_csv, index=False, lineterminator="\n")
    test_df.to_csv(test_csv, index=False, lineterminator="\n")

    metrics_payload = {
        "candidates": {
            "logistic_regression": {"params": {"C": 0.1, "seed": seed}},
            "random_forest": {
                "params": {"n_estimators": 100, "max_depth": 6, "min_samples_leaf": 5, "seed": seed}
            },
            "xgboost": {
                "params": {"n_estimators": 100, "max_depth": 3, "learning_rate": 0.1, "seed": seed}
            },
        }
    }
    metrics_path = tmp_path / "metrics.json"
    metrics_path.write_text(json.dumps(metrics_payload, indent=2) + "\n", encoding="utf-8")
    return train_csv, test_csv, metrics_path


def test_feature_groups_cover_feature_order_without_overlap() -> None:
    all_grouped = [feat for group in FEATURE_GROUPS.values() for feat in group]
    assert len(all_grouped) == len(FEATURE_ORDER)
    assert len(set(all_grouped)) == len(all_grouped)
    assert set(all_grouped) == set(FEATURE_ORDER)


def test_make_pipeline_class_weight_option() -> None:
    rf_default = _make_pipeline(
        "random_forest",
        {"n_estimators": 10, "max_depth": 3, "min_samples_leaf": 1, "seed": 42},
    )
    rf_none = _make_pipeline(
        "random_forest",
        {"n_estimators": 10, "max_depth": 3, "min_samples_leaf": 1, "seed": 42},
        class_weight=None,
    )
    lr_default = _make_pipeline("logistic_regression", {"C": 1.0, "seed": 42})
    lr_none = _make_pipeline("logistic_regression", {"C": 1.0, "seed": 42}, class_weight=None)

    assert rf_default.named_steps["clf"].class_weight == "balanced"
    assert rf_none.named_steps["clf"].class_weight is None
    assert lr_default.named_steps["clf"].class_weight == "balanced"
    assert lr_none.named_steps["clf"].class_weight is None


def test_compute_class_distribution_and_imbalance_ratio() -> None:
    train_df = pd.DataFrame({"label": ["LOW"] * 10 + ["MEDIUM"] * 20 + ["HIGH"] * 5})
    test_df = pd.DataFrame({"label": ["LOW"] * 2 + ["MEDIUM"] * 6 + ["HIGH"] * 2})

    dist = compute_class_distribution(train_df, test_df)
    assert dist["train"]["total"] == 35
    assert dist["train"]["classes"]["LOW"] == {"count": 10, "pct": 28.5714}
    assert dist["train"]["classes"]["MEDIUM"] == {"count": 20, "pct": 57.1429}
    assert dist["train"]["classes"]["HIGH"] == {"count": 5, "pct": 14.2857}
    assert dist["test"]["total"] == 10
    assert dist["test"]["classes"]["MEDIUM"] == {"count": 6, "pct": 60.0}
    assert dist["imbalance_ratio"] == 4.0


def test_feature_ablation_drops_exact_group_columns(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    train_csv, test_csv, metrics_path = _make_mini_experiment_inputs(tmp_path)
    seen_columns: list[list[str]] = []
    orig_cv = exp_mod._cv_f1_macro

    def spy_cv(
        name: str,
        params: dict[str, object],
        use_sample_weight: bool,
        x_df: pd.DataFrame,
        y_arr: object,
        groups: pd.Series,
        seed: int,
        class_weight: str | None = "balanced",
    ) -> float:
        seen_columns.append(list(x_df.columns))
        return orig_cv(
            name, params, use_sample_weight, x_df, y_arr, groups, seed, class_weight=class_weight
        )

    monkeypatch.setattr(exp_mod, "_cv_f1_macro", spy_cv)

    out_path = tmp_path / "experiments.json"
    result = run_experiments(
        train_csv=train_csv,
        test_csv=test_csv,
        metrics_path=metrics_path,
        out_path=out_path,
        seed=42,
    )

    ablation_groups = result["feature_ablation"]["groups"]
    assert set(ablation_groups.keys()) == set(FEATURE_GROUPS.keys())
    for group_name, dropped in FEATURE_GROUPS.items():
        entry = ablation_groups[group_name]
        assert entry["dropped_features"] == list(dropped)
        expected_remaining = [f for f in FEATURE_ORDER if f not in dropped]
        assert entry["remaining_feature_count"] == len(expected_remaining)
        assert expected_remaining in seen_columns


def test_run_experiments_structure_determinism_and_no_metrics_mutation(tmp_path: Path) -> None:
    train_csv, test_csv, metrics_path = _make_mini_experiment_inputs(tmp_path)
    metrics_before = hashlib.sha256(metrics_path.read_bytes()).hexdigest()

    out_a = tmp_path / "exp_a.json"
    out_b = tmp_path / "exp_b.json"

    run_experiments(
        train_csv=train_csv, test_csv=test_csv, metrics_path=metrics_path, out_path=out_a
    )
    run_experiments(
        train_csv=train_csv, test_csv=test_csv, metrics_path=metrics_path, out_path=out_b
    )

    assert hashlib.sha256(metrics_path.read_bytes()).hexdigest() == metrics_before
    assert out_a.read_bytes() == out_b.read_bytes()

    payload = json.loads(out_a.read_text(encoding="utf-8"))
    assert set(payload.keys()) == {
        "class_distribution",
        "imbalance",
        "tuning",
        "feature_ablation",
    }
    assert set(payload["imbalance"].keys()) == {"random_forest", "xgboost"}
    assert set(payload["tuning"].keys()) == {"logistic_regression", "random_forest", "xgboost"}
    assert payload["tuning"]["logistic_regression"]["grid_size"] == 3
    assert payload["tuning"]["random_forest"]["grid_size"] == 12
    assert payload["tuning"]["xgboost"]["grid_size"] == 8
