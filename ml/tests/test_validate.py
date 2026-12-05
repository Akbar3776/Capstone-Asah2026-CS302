from __future__ import annotations

import csv
import json
import shutil
from collections.abc import Callable
from pathlib import Path

from ml import REPO_ROOT
from ml.validate import main, validate_dataset


def _copy_synthetic(dest: Path) -> Path:
    src = REPO_ROOT / "data" / "synthetic"
    shutil.copytree(src, dest)
    return dest


def _mutate_csv(path: Path, fn: Callable[[list[dict[str, str]]], None]) -> None:
    with path.open("r", encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
        fieldnames = list(rows[0].keys())
    fn(rows)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def test_validate_clean_synthetic_passes(tmp_path: Path) -> None:
    report_path = tmp_path / "report.json"
    exit_code = main([str(REPO_ROOT / "data" / "synthetic"), "--json", str(report_path)])
    assert exit_code == 0
    payload = json.loads(report_path.read_text(encoding="utf-8"))
    assert payload["total_issues"] == 0
    assert payload["issues"] == []


def test_validate_detects_missing_duplicate_and_types(tmp_path: Path) -> None:
    ds = _copy_synthetic(tmp_path / "bad_types")

    def corrupt_customers(rows: list[dict[str, str]]) -> None:
        rows[0]["name"] = ""
        rows[1]["phone"] = "081234567"
        rows[2]["name"] = "  Budi   Santoso "
        rows.append(dict(rows[3]))

    def corrupt_schedules(rows: list[dict[str, str]]) -> None:
        rows[0]["duration_minutes"] = "abc"
        rows[1]["duration_minutes"] = "5"

    _mutate_csv(ds / "customers.csv", corrupt_customers)
    _mutate_csv(ds / "schedules.csv", corrupt_schedules)

    issues = validate_dataset(ds)
    checks = {item["check"] for item in issues}
    assert {
        "missing_required",
        "invalid_phone",
        "whitespace_issue",
        "duplicate_row",
        "duplicate_id",
        "invalid_type",
        "out_of_range",
    }.issubset(checks)
    assert main([str(ds)]) == 1


def test_validate_detects_fk_status_and_timestamp_order(tmp_path: Path) -> None:
    ds = _copy_synthetic(tmp_path / "bad_rel")

    with (ds / "schedules.csv").open("r", encoding="utf-8", newline="") as handle:
        future_schedule_id = next(
            r["schedule_id"]
            for r in csv.DictReader(handle)
            if r["starts_at"] > "2026-11-30T23:59:59+07:00"
        )

    def corrupt_bookings(rows: list[dict[str, str]]) -> None:
        rows[0]["customer_id"] = "99999999-9999-4999-8999-999999999999"
        rows[1]["schedule_id"] = future_schedule_id
        rows[1]["attendance"] = "ATTENDED"

    def corrupt_reminders(rows: list[dict[str, str]]) -> None:
        for r in rows:
            if r["status"] == "SCHEDULED":
                r["sent_at"] = "2026-12-01T08:00:00+07:00"
                break
        for r in rows:
            if r["status"] in {"RESPONDED", "NO_RESPONSE"}:
                r["closed_at"] = "2020-01-01T00:00:00+07:00"
                break

    _mutate_csv(ds / "bookings.csv", corrupt_bookings)
    _mutate_csv(ds / "reminders.csv", corrupt_reminders)

    issues = validate_dataset(ds)
    checks = {item["check"] for item in issues}
    assert {"broken_fk", "status_inconsistency", "timestamp_order"}.issubset(checks)
