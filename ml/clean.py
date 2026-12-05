from __future__ import annotations

import argparse
import csv
import json
import re
import shutil
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from ml import REPO_ROOT
from ml.generate import (
    BOOKING_COLUMNS,
    CUSTOMER_COLUMNS,
    REMINDER_COLUMNS,
    SCHEDULE_COLUMNS,
)

WIB = timezone(timedelta(hours=7))
PHONE_RE = re.compile(r"^6280000\d{6}$")


def _read_csv(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def _write_csv(path: Path, columns: list[str], rows: list[dict[str, str]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(
            handle, fieldnames=columns, extrasaction="ignore", lineterminator="\n"
        )
        writer.writeheader()
        writer.writerows(rows)


def _normalize_text(value: str) -> str:
    return " ".join(value.split())


def _normalize_phone(value: str) -> str:
    digits = re.sub(r"\D", "", value)
    if digits.startswith("0"):
        digits = "62" + digits[1:]
    return digits


def _parse_wib(value: str) -> datetime | None:
    if not value.endswith("+07:00"):
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


def _clean_customers(
    rows: list[dict[str, str]],
    end_date: date | None,
    steps: dict[str, int],
) -> list[dict[str, str]]:
    cleaned: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    seen_phones: set[str] = set()

    for row in rows:
        item = dict(row)
        norm_name = _normalize_text(item.get("name", ""))
        if norm_name != item.get("name", ""):
            steps["normalize_whitespace"] += 1
            item["name"] = norm_name

        norm_phone = _normalize_phone(item.get("phone", ""))
        if norm_phone != item.get("phone", ""):
            steps["normalize_phones"] += 1
            item["phone"] = norm_phone

        cid = item.get("customer_id", "").strip()
        if not cid or not item["name"] or not PHONE_RE.match(item["phone"]):
            steps["drop_missing_or_invalid"] += 1
            continue

        if cid in seen_ids or item["phone"] in seen_phones:
            steps["deduplicate_rows"] += 1
            continue

        try:
            rem = int(item.get("remaining_sessions", ""))
            joined = date.fromisoformat(item.get("joined_at", "").strip())
        except ValueError:
            steps["drop_missing_or_invalid"] += 1
            continue

        if rem < 0:
            rem = 0
            steps["clip_numeric_ranges"] += 1
        item["remaining_sessions"] = str(rem)

        if end_date is not None and joined > end_date:
            steps["drop_missing_or_invalid"] += 1
            continue

        seen_ids.add(cid)
        seen_phones.add(item["phone"])
        cleaned.append(item)

    return cleaned


def _clean_schedules(
    rows: list[dict[str, str]],
    steps: dict[str, int],
) -> tuple[list[dict[str, str]], dict[str, datetime]]:
    cleaned: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    schedule_starts: dict[str, datetime] = {}

    for row in rows:
        item = dict(row)
        norm_name = _normalize_text(item.get("class_name", ""))
        if norm_name != item.get("class_name", ""):
            steps["normalize_whitespace"] += 1
            item["class_name"] = norm_name

        sid = item.get("schedule_id", "").strip()
        starts_dt = _parse_wib(item.get("starts_at", "").strip())
        if not sid or not item["class_name"] or starts_dt is None:
            steps["drop_missing_or_invalid"] += 1
            continue

        if sid in seen_ids:
            steps["deduplicate_rows"] += 1
            continue

        try:
            dur = int(item.get("duration_minutes", ""))
        except ValueError:
            steps["drop_missing_or_invalid"] += 1
            continue

        clipped_dur = max(15, min(240, dur))
        if clipped_dur != dur:
            steps["clip_numeric_ranges"] += 1
            item["duration_minutes"] = str(clipped_dur)

        cap_raw = item.get("capacity", "").strip()
        if cap_raw:
            try:
                cap = int(cap_raw)
            except ValueError:
                steps["drop_missing_or_invalid"] += 1
                continue
            clipped_cap = max(1, min(100, cap))
            if clipped_cap != cap:
                steps["clip_numeric_ranges"] += 1
                item["capacity"] = str(clipped_cap)

        seen_ids.add(sid)
        schedule_starts[sid] = starts_dt
        cleaned.append(item)

    return cleaned, schedule_starts


def _clean_bookings(
    rows: list[dict[str, str]],
    valid_customers: set[str],
    schedule_starts: dict[str, datetime],
    end_cutoff: datetime | None,
    steps: dict[str, int],
) -> list[dict[str, str]]:
    cleaned: list[dict[str, str]] = []
    seen_ids: set[str] = set()
    seen_pairs: set[tuple[str, str]] = set()

    for row in rows:
        item = dict(row)
        bid = item.get("booking_id", "").strip()
        sid = item.get("schedule_id", "").strip()
        cid = item.get("customer_id", "").strip()
        att = item.get("attendance", "").strip()

        if not bid or not sid or not cid or not att:
            steps["drop_missing_or_invalid"] += 1
            continue
        if cid not in valid_customers or sid not in schedule_starts:
            steps["drop_orphan_fk"] += 1
            continue
        if bid in seen_ids or (sid, cid) in seen_pairs:
            steps["deduplicate_rows"] += 1
            continue

        if end_cutoff is not None and schedule_starts[sid] > end_cutoff:
            if att in {"ATTENDED", "NO_SHOW"}:
                item["attendance"] = "BOOKED"
                steps["fix_status_and_timestamps"] += 1

        seen_ids.add(bid)
        seen_pairs.add((sid, cid))
        cleaned.append(item)

    return cleaned


def _clean_reminders(
    rows: list[dict[str, str]],
    valid_customers: set[str],
    schedule_starts: dict[str, datetime],
    steps: dict[str, int],
) -> list[dict[str, str]]:
    cleaned: list[dict[str, str]] = []
    seen_ids: set[str] = set()

    for row in rows:
        item = dict(row)
        rid = item.get("reminder_id", "").strip()
        cid = item.get("customer_id", "").strip()
        sid = item.get("schedule_id", "").strip()
        status = item.get("status", "").strip()
        created_raw = item.get("created_at", "").strip()
        sent_raw = item.get("sent_at", "").strip()
        closed_raw = item.get("closed_at", "").strip()

        if not rid or not cid or not sid or not status or not created_raw:
            steps["drop_missing_or_invalid"] += 1
            continue
        if cid not in valid_customers or sid not in schedule_starts:
            steps["drop_orphan_fk"] += 1
            continue
        if rid in seen_ids:
            steps["deduplicate_rows"] += 1
            continue

        created_dt = _parse_wib(created_raw)
        if created_dt is None:
            steps["drop_missing_or_invalid"] += 1
            continue

        if status == "SCHEDULED":
            if sent_raw or closed_raw:
                item["sent_at"] = ""
                item["closed_at"] = ""
                steps["fix_status_and_timestamps"] += 1
        elif status == "SENT":
            sent_dt = _parse_wib(sent_raw) if sent_raw else None
            if sent_dt is None:
                steps["drop_missing_or_invalid"] += 1
                continue
            if closed_raw:
                item["closed_at"] = ""
                steps["fix_status_and_timestamps"] += 1
            if sent_dt < created_dt:
                item["created_at"] = sent_raw
                steps["fix_status_and_timestamps"] += 1
        else:
            sent_dt = _parse_wib(sent_raw) if sent_raw else None
            closed_dt = _parse_wib(closed_raw) if closed_raw else None
            if sent_dt is None or closed_dt is None:
                steps["drop_missing_or_invalid"] += 1
                continue
            if closed_dt < sent_dt:
                item["sent_at"], item["closed_at"] = closed_raw, sent_raw
                sent_dt, closed_dt = closed_dt, sent_dt
                steps["fix_status_and_timestamps"] += 1
            if sent_dt < created_dt:
                item["created_at"] = item["sent_at"]
                steps["fix_status_and_timestamps"] += 1

        seen_ids.add(rid)
        cleaned.append(item)

    return cleaned


def clean_dataset(raw_dir: Path, out_dir: Path) -> dict[str, object]:
    src = raw_dir if raw_dir.is_absolute() else (REPO_ROOT / raw_dir)
    dst = out_dir if out_dir.is_absolute() else (REPO_ROOT / out_dir)
    dst.mkdir(parents=True, exist_ok=True)

    end_date: date | None = None
    end_cutoff: datetime | None = None
    meta_src = src / "meta.json"
    if meta_src.is_file():
        meta = json.loads(meta_src.read_text(encoding="utf-8"))
        raw_end = meta.get("dataset_end_date")
        if isinstance(raw_end, str):
            end_date = date.fromisoformat(raw_end)
            end_cutoff = datetime.combine(end_date, time(23, 59, 59), tzinfo=WIB)
        if meta_src.resolve() != (dst / "meta.json").resolve():
            shutil.copyfile(meta_src, dst / "meta.json")

    raw_customers = _read_csv(src / "customers.csv")
    raw_schedules = _read_csv(src / "schedules.csv")
    raw_bookings = _read_csv(src / "bookings.csv")
    raw_reminders = _read_csv(src / "reminders.csv")

    steps: dict[str, int] = {
        "normalize_whitespace": 0,
        "normalize_phones": 0,
        "deduplicate_rows": 0,
        "clip_numeric_ranges": 0,
        "fix_status_and_timestamps": 0,
        "drop_missing_or_invalid": 0,
        "drop_orphan_fk": 0,
    }

    customers = _clean_customers(raw_customers, end_date, steps)
    schedules, schedule_starts = _clean_schedules(raw_schedules, steps)
    valid_customers = {row["customer_id"] for row in customers}
    bookings = _clean_bookings(raw_bookings, valid_customers, schedule_starts, end_cutoff, steps)
    reminders = _clean_reminders(raw_reminders, valid_customers, schedule_starts, steps)

    _write_csv(dst / "customers.csv", CUSTOMER_COLUMNS, customers)
    _write_csv(dst / "schedules.csv", SCHEDULE_COLUMNS, schedules)
    _write_csv(dst / "bookings.csv", BOOKING_COLUMNS, bookings)
    _write_csv(dst / "reminders.csv", REMINDER_COLUMNS, reminders)

    summary = {}
    for name, before_rows, after_rows in (
        ("customers", raw_customers, customers),
        ("schedules", raw_schedules, schedules),
        ("bookings", raw_bookings, bookings),
        ("reminders", raw_reminders, reminders),
    ):
        before_n = len(before_rows)
        after_n = len(after_rows)
        summary[name] = {
            "before": before_n,
            "after": after_n,
            "loss_pct": round(((before_n - after_n) / max(1, before_n)) * 100, 2),
        }

    report: dict[str, object] = {
        "source_dir": str(raw_dir),
        "output_dir": str(out_dir),
        "steps": steps,
        "tables": summary,
    }
    (dst / "clean_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Clean dirty Gymnasyum CSV dataset.")
    parser.add_argument("raw_dir", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    report = clean_dataset(args.raw_dir, args.out)
    print(f"Cleaned dataset written to {args.out}: steps={report['steps']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
