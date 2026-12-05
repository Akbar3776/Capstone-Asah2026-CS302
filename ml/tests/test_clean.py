from __future__ import annotations

import csv
import hashlib
import json
from datetime import date
from pathlib import Path

from ml.clean import clean_dataset
from ml.clean import main as clean_main
from ml.generate import generate_dataset
from ml.validate import validate_dataset


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _row_count(path: Path) -> int:
    with path.open("r", encoding="utf-8", newline="") as handle:
        return sum(1 for _ in csv.DictReader(handle))


def test_dirty_generation_and_idempotent_cleaning(tmp_path: Path) -> None:
    raw_dir = tmp_path / "raw"
    cleaned_a = tmp_path / "cleaned_a"
    cleaned_b = tmp_path / "cleaned_b"

    generate_dataset(
        seed=42,
        customers=520,
        months=6,
        end_date=date(2026, 11, 30),
        out_dir=raw_dir,
        dirty=True,
    )

    raw_issues = validate_dataset(raw_dir)
    checks = {str(item["check"]) for item in raw_issues}
    assert {
        "missing_required",
        "duplicate_row",
        "invalid_phone",
        "whitespace_issue",
        "status_inconsistency",
        "timestamp_order",
        "out_of_range",
    }.issubset(checks)

    assert clean_main([str(raw_dir), "--out", str(cleaned_a)]) == 0
    assert validate_dataset(cleaned_a) == []
    assert (cleaned_a / "meta.json").is_file()

    report = json.loads((cleaned_a / "clean_report.json").read_text(encoding="utf-8"))
    assert isinstance(report["steps"], dict)
    for table in ("customers", "schedules", "bookings", "reminders"):
        before = _row_count(raw_dir / f"{table}.csv")
        after = _row_count(cleaned_a / f"{table}.csv")
        loss_pct = (before - after) / max(1, before)
        assert loss_pct <= 0.05

    clean_dataset(cleaned_a, cleaned_b)
    assert validate_dataset(cleaned_b) == []
    for fname in ("customers.csv", "schedules.csv", "bookings.csv", "reminders.csv", "meta.json"):
        assert _sha256(cleaned_a / fname) == _sha256(cleaned_b / fname)
