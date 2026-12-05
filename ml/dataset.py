from __future__ import annotations

import argparse
import json
from datetime import date, time, timedelta, timezone
from pathlib import Path

import pandas as pd
from sklearn.model_selection import StratifiedGroupKFold

from ml import REPO_ROOT
from ml.features import FEATURE_ORDER, compute_features
from ml.labeling import make_labels

WIB = timezone(timedelta(hours=7))
CUTOFF_OFFSETS_DAYS: tuple[int, ...] = (90, 60, 30)


def _load_tables(data_dir: Path) -> tuple[dict[str, pd.DataFrame], date]:
    meta = json.loads((data_dir / "meta.json").read_text(encoding="utf-8"))
    end_date = date.fromisoformat(str(meta["dataset_end_date"]))
    tables = {
        name: pd.read_csv(data_dir / f"{name}.csv", dtype=str, keep_default_na=False)
        for name in ("customers", "schedules", "bookings", "reminders")
    }
    return tables, end_date


def _best_stratified_group_split(
    dataset: pd.DataFrame,
    seed: int = 42,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    splitter = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=seed)
    y = dataset["label"]
    groups = dataset["customer_id"]

    best_split: tuple[pd.Index, pd.Index] | None = None
    best_diff = float("inf")
    for train_idx, test_idx in splitter.split(dataset, y, groups):
        tr_dist = y.iloc[train_idx].value_counts(normalize=True)
        te_dist = y.iloc[test_idx].value_counts(normalize=True)
        max_diff = max(
            abs(float(tr_dist.get(c, 0.0)) - float(te_dist.get(c, 0.0))) for c in y.unique()
        )
        if max_diff < best_diff:
            best_diff = max_diff
            best_split = (dataset.index[train_idx], dataset.index[test_idx])

    assert best_split is not None
    train_df = (
        dataset.loc[best_split[0]].sort_values(["cutoff", "customer_id"]).reset_index(drop=True)
    )
    test_df = (
        dataset.loc[best_split[1]].sort_values(["cutoff", "customer_id"]).reset_index(drop=True)
    )
    return train_df, test_df


def build_dataset(
    data_dir: Path = REPO_ROOT / "data" / "synthetic",
    out_dir: Path = REPO_ROOT / "data" / "processed",
    seed: int = 42,
) -> tuple[Path, Path]:
    src = data_dir if data_dir.is_absolute() else (REPO_ROOT / data_dir)
    dst = out_dir if out_dir.is_absolute() else (REPO_ROOT / out_dir)
    dst.mkdir(parents=True, exist_ok=True)

    tables, end_date = _load_tables(src)
    customers_all = tables["customers"]
    joined_dates = pd.to_datetime(customers_all["joined_at"]).dt.date

    frames: list[pd.DataFrame] = []
    for offset in CUTOFF_OFFSETS_DAYS:
        cutoff_date = end_date - timedelta(days=offset)
        cutoff_iso = (
            pd.Timestamp.combine(cutoff_date, time(23, 59, 59)).tz_localize(WIB).isoformat()
        )

        eligible_customers = customers_all[joined_dates <= cutoff_date].copy()
        eligible_tables = {
            "customers": eligible_customers,
            "schedules": tables["schedules"],
            "bookings": tables["bookings"],
            "reminders": tables["reminders"],
        }
        feats = compute_features(eligible_tables, cutoff_iso)
        labels = make_labels(eligible_tables, cutoff_iso)
        merged = feats.merge(labels, on="customer_id", how="inner")
        merged.insert(1, "cutoff", cutoff_iso)
        frames.append(merged)

    full_df = pd.concat(frames, ignore_index=True)
    ordered_cols = ["customer_id", "cutoff", *FEATURE_ORDER, "label"]
    full_df = full_df[ordered_cols]

    train_df, test_df = _best_stratified_group_split(full_df, seed=seed)
    train_path = dst / "train.csv"
    test_path = dst / "test.csv"
    train_df.to_csv(train_path, index=False, lineterminator="\n")
    test_df.to_csv(test_path, index=False, lineterminator="\n")
    return train_path, test_path


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build train/test modeling dataset.")
    parser.add_argument("--data-dir", type=Path, default=Path("data/synthetic"))
    parser.add_argument("--out-dir", type=Path, default=Path("data/processed"))
    parser.add_argument("--seed", type=int, default=42)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    train_path, test_path = build_dataset(args.data_dir, args.out_dir, seed=args.seed)
    train_n = len(pd.read_csv(train_path))
    test_n = len(pd.read_csv(test_path))
    print(f"Built dataset: train={train_n} rows ({train_path}), test={test_n} rows ({test_path})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
