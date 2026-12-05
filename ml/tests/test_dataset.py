from __future__ import annotations

import hashlib
from pathlib import Path

import pandas as pd

from ml import REPO_ROOT
from ml.dataset import build_dataset
from ml.features import FEATURE_ORDER


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_build_dataset_group_split_determinism_and_constraints(tmp_path: Path) -> None:
    data_dir = REPO_ROOT / "data" / "synthetic"
    out_a = tmp_path / "proc_a"
    out_b = tmp_path / "proc_b"

    build_dataset(data_dir=data_dir, out_dir=out_a)
    build_dataset(data_dir=data_dir, out_dir=out_b)

    assert _sha256(out_a / "train.csv") == _sha256(out_b / "train.csv")
    assert _sha256(out_a / "test.csv") == _sha256(out_b / "test.csv")

    train_df = pd.read_csv(out_a / "train.csv")
    test_df = pd.read_csv(out_a / "test.csv")

    assert list(train_df.columns) == ["customer_id", "cutoff", *FEATURE_ORDER, "label"]
    assert list(test_df.columns) == ["customer_id", "cutoff", *FEATURE_ORDER, "label"]

    train_cids = set(train_df["customer_id"])
    test_cids = set(test_df["customer_id"])
    assert train_cids.isdisjoint(test_cids)
    assert len(train_df) > len(test_df) > 0

    assert (train_df["tenure_days"] >= 0).all()
    assert (test_df["tenure_days"] >= 0).all()

    train_dist = train_df["label"].value_counts(normalize=True)
    test_dist = test_df["label"].value_counts(normalize=True)
    for cls in ("LOW", "MEDIUM", "HIGH"):
        assert abs(float(train_dist.get(cls, 0.0)) - float(test_dist.get(cls, 0.0))) <= 0.05
