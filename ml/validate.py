from __future__ import annotations

import argparse
import csv
import json
import re
import uuid
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from ml import REPO_ROOT

WIB = timezone(timedelta(hours=7))
PHONE_RE = re.compile(r"^6280000\d{6}$")
SEGMENTS = {"LANSIA", "IBU", "MENENGAH_ATAS", "UMUM"}
SESSION_TYPES = {"GROUP_CLASS", "PRIVATE"}
ATTENDANCES = {"BOOKED", "ATTENDED", "NO_SHOW", "CANCELLED"}
REMINDER_TYPES = {"REMINDER", "FOLLOW_UP"}
REMINDER_STATUSES = {"SCHEDULED", "SENT", "RESPONDED", "NO_RESPONSE"}


def _is_uuid_v4(value: str) -> bool:
    try:
        parsed = uuid.UUID(value)
    except ValueError:
        return False
    return parsed.version == 4 and str(parsed) == value


def _parse_int(value: str) -> int | None:
    try:
        return int(value)
    except ValueError:
        return None


def _parse_date(value: str) -> date | None:
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _parse_wib_dt(value: str) -> datetime | None:
    if not value.endswith("+07:00"):
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


def _read_csv(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


class _IssueCollector:
    def __init__(self) -> None:
        self._counts: dict[tuple[str, str], int] = defaultdict(int)
        self._examples: dict[tuple[str, str], str] = {}

    def add(self, check: str, severity: str, example_id: str) -> None:
        key = (check, severity)
        self._counts[key] += 1
        if key not in self._examples:
            self._examples[key] = example_id

    def build(self) -> list[dict[str, object]]:
        return [
            {
                "check": check,
                "severity": severity,
                "count": count,
                "contoh_id": self._examples[(check, severity)],
            }
            for (check, severity), count in sorted(self._counts.items())
        ]


def _check_duplicates(
    rows: list[dict[str, str]],
    pk_col: str,
    table_name: str,
    collector: _IssueCollector,
) -> None:
    seen_rows: set[tuple[tuple[str, str], ...]] = set()
    seen_pks: set[str] = set()
    for row in rows:
        sig = tuple(sorted(row.items()))
        row_id = row.get(pk_col, "") or table_name
        if sig in seen_rows:
            collector.add("duplicate_row", "error", row_id)
        else:
            seen_rows.add(sig)
        pk = row.get(pk_col, "").strip()
        if pk:
            if pk in seen_pks:
                collector.add("duplicate_id", "error", pk)
            else:
                seen_pks.add(pk)


def _validate_customers(
    rows: list[dict[str, str]],
    end_date: date | None,
    collector: _IssueCollector,
) -> set[str]:
    _check_duplicates(rows, "customer_id", "customers", collector)
    customer_ids: set[str] = set()
    seen_phones: set[str] = set()

    for row in rows:
        cid = row.get("customer_id", "").strip()
        if not cid:
            collector.add("missing_required", "error", "customers:missing_id")
        else:
            customer_ids.add(cid)
            if not _is_uuid_v4(cid):
                collector.add("invalid_type", "error", cid)

        ref_id = cid or "customers"
        for req in ("name", "phone", "segment", "remaining_sessions", "joined_at"):
            if not row.get(req, "").strip():
                collector.add("missing_required", "error", f"{ref_id}:{req}")

        name = row.get("name", "")
        if name.strip() and name != " ".join(name.split()):
            collector.add("whitespace_issue", "warning", ref_id)

        phone = row.get("phone", "").strip()
        if phone:
            if not PHONE_RE.match(phone):
                collector.add("invalid_phone", "error", ref_id)
            if phone in seen_phones:
                collector.add("duplicate_id", "error", f"{ref_id}:phone")
            else:
                seen_phones.add(phone)

        segment = row.get("segment", "").strip()
        if segment and segment not in SEGMENTS:
            collector.add("invalid_type", "error", f"{ref_id}:segment")

        rem = row.get("remaining_sessions", "").strip()
        if rem:
            rem_int = _parse_int(rem)
            if rem_int is None:
                collector.add("invalid_type", "error", f"{ref_id}:remaining_sessions")
            elif rem_int < 0:
                collector.add("out_of_range", "error", f"{ref_id}:remaining_sessions")

        joined = row.get("joined_at", "").strip()
        if joined:
            joined_dt = _parse_date(joined)
            if joined_dt is None:
                collector.add("invalid_type", "error", f"{ref_id}:joined_at")
            elif end_date is not None and joined_dt > end_date:
                collector.add("timestamp_order", "error", f"{ref_id}:joined_at")

    return customer_ids


def _validate_schedules(
    rows: list[dict[str, str]],
    collector: _IssueCollector,
) -> dict[str, datetime | None]:
    _check_duplicates(rows, "schedule_id", "schedules", collector)
    schedule_starts: dict[str, datetime | None] = {}

    for row in rows:
        sid = row.get("schedule_id", "").strip()
        if not sid:
            collector.add("missing_required", "error", "schedules:missing_id")
        else:
            if not _is_uuid_v4(sid):
                collector.add("invalid_type", "error", sid)

        ref_id = sid or "schedules"
        for req in ("class_name", "session_type", "starts_at", "duration_minutes"):
            if not row.get(req, "").strip():
                collector.add("missing_required", "error", f"{ref_id}:{req}")

        class_name = row.get("class_name", "")
        if class_name.strip() and class_name != " ".join(class_name.split()):
            collector.add("whitespace_issue", "warning", ref_id)

        stype = row.get("session_type", "").strip()
        if stype and stype not in SESSION_TYPES:
            collector.add("invalid_type", "error", f"{ref_id}:session_type")

        starts_raw = row.get("starts_at", "").strip()
        starts_dt: datetime | None = None
        if starts_raw:
            starts_dt = _parse_wib_dt(starts_raw)
            if starts_dt is None:
                collector.add("invalid_type", "error", f"{ref_id}:starts_at")
        if sid:
            schedule_starts[sid] = starts_dt

        dur_raw = row.get("duration_minutes", "").strip()
        if dur_raw:
            dur = _parse_int(dur_raw)
            if dur is None:
                collector.add("invalid_type", "error", f"{ref_id}:duration_minutes")
            elif not (15 <= dur <= 240):
                collector.add("out_of_range", "error", f"{ref_id}:duration_minutes")

        cap_raw = row.get("capacity", "").strip()
        if cap_raw:
            cap = _parse_int(cap_raw)
            if cap is None:
                collector.add("invalid_type", "error", f"{ref_id}:capacity")
            elif not (1 <= cap <= 100):
                collector.add("out_of_range", "error", f"{ref_id}:capacity")

    return schedule_starts


def _validate_bookings(
    rows: list[dict[str, str]],
    customer_ids: set[str],
    schedule_starts: dict[str, datetime | None],
    end_cutoff: datetime | None,
    collector: _IssueCollector,
) -> None:
    _check_duplicates(rows, "booking_id", "bookings", collector)
    seen_pairs: set[tuple[str, str]] = set()

    for row in rows:
        bid = row.get("booking_id", "").strip()
        if not bid:
            collector.add("missing_required", "error", "bookings:missing_id")
        elif not _is_uuid_v4(bid):
            collector.add("invalid_type", "error", bid)

        ref_id = bid or "bookings"
        sid = row.get("schedule_id", "").strip()
        cid = row.get("customer_id", "").strip()
        att = row.get("attendance", "").strip()

        for col, val in (("schedule_id", sid), ("customer_id", cid), ("attendance", att)):
            if not val:
                collector.add("missing_required", "error", f"{ref_id}:{col}")

        if sid and sid not in schedule_starts:
            collector.add("broken_fk", "error", f"{ref_id}:schedule_id")
        if cid and cid not in customer_ids:
            collector.add("broken_fk", "error", f"{ref_id}:customer_id")
        if sid and cid:
            pair = (sid, cid)
            if pair in seen_pairs:
                collector.add("duplicate_id", "error", f"{ref_id}:pair")
            else:
                seen_pairs.add(pair)

        if att and att not in ATTENDANCES:
            collector.add("invalid_type", "error", f"{ref_id}:attendance")

        s_dt = schedule_starts.get(sid)
        if end_cutoff is not None and s_dt is not None and s_dt > end_cutoff:
            if att in {"ATTENDED", "NO_SHOW"}:
                collector.add("status_inconsistency", "error", ref_id)


def _validate_reminders(
    rows: list[dict[str, str]],
    customer_ids: set[str],
    schedule_starts: dict[str, datetime | None],
    collector: _IssueCollector,
) -> None:
    _check_duplicates(rows, "reminder_id", "reminders", collector)

    for row in rows:
        rid = row.get("reminder_id", "").strip()
        if not rid:
            collector.add("missing_required", "error", "reminders:missing_id")
        elif not _is_uuid_v4(rid):
            collector.add("invalid_type", "error", rid)

        ref_id = rid or "reminders"
        cid = row.get("customer_id", "").strip()
        sid = row.get("schedule_id", "").strip()
        rtype = row.get("type", "").strip()
        status = row.get("status", "").strip()
        created_raw = row.get("created_at", "").strip()
        sent_raw = row.get("sent_at", "").strip()
        closed_raw = row.get("closed_at", "").strip()

        for col, val in (
            ("customer_id", cid),
            ("schedule_id", sid),
            ("type", rtype),
            ("status", status),
            ("created_at", created_raw),
        ):
            if not val:
                collector.add("missing_required", "error", f"{ref_id}:{col}")

        if cid and cid not in customer_ids:
            collector.add("broken_fk", "error", f"{ref_id}:customer_id")
        if sid and sid not in schedule_starts:
            collector.add("broken_fk", "error", f"{ref_id}:schedule_id")
        if rtype and rtype not in REMINDER_TYPES:
            collector.add("invalid_type", "error", f"{ref_id}:type")
        if status and status not in REMINDER_STATUSES:
            collector.add("invalid_type", "error", f"{ref_id}:status")

        created_dt = _parse_wib_dt(created_raw) if created_raw else None
        if created_raw and created_dt is None:
            collector.add("invalid_type", "error", f"{ref_id}:created_at")

        sent_dt = _parse_wib_dt(sent_raw) if sent_raw else None
        if sent_raw and sent_dt is None:
            collector.add("invalid_type", "error", f"{ref_id}:sent_at")

        closed_dt = _parse_wib_dt(closed_raw) if closed_raw else None
        if closed_raw and closed_dt is None:
            collector.add("invalid_type", "error", f"{ref_id}:closed_at")

        if status == "SCHEDULED" and (sent_raw or closed_raw):
            collector.add("status_inconsistency", "error", ref_id)
        elif status == "SENT" and (not sent_raw or closed_raw):
            collector.add("status_inconsistency", "error", ref_id)
        elif status in {"RESPONDED", "NO_RESPONSE"} and (not sent_raw or not closed_raw):
            collector.add("status_inconsistency", "error", ref_id)

        if created_dt is not None and sent_dt is not None and sent_dt < created_dt:
            collector.add("timestamp_order", "error", ref_id)
        if sent_dt is not None and closed_dt is not None and closed_dt < sent_dt:
            collector.add("timestamp_order", "error", ref_id)


def validate_dataset(data_dir: Path) -> list[dict[str, object]]:
    resolved = data_dir if data_dir.is_absolute() else (REPO_ROOT / data_dir)
    end_date: date | None = None
    end_cutoff: datetime | None = None
    meta_path = resolved / "meta.json"
    if meta_path.is_file():
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        raw_end = meta.get("dataset_end_date")
        if isinstance(raw_end, str):
            end_date = _parse_date(raw_end)
            if end_date is not None:
                end_cutoff = datetime.combine(end_date, time(23, 59, 59), tzinfo=WIB)

    collector = _IssueCollector()
    customers = _read_csv(resolved / "customers.csv")
    schedules = _read_csv(resolved / "schedules.csv")
    bookings = _read_csv(resolved / "bookings.csv")
    reminders = _read_csv(resolved / "reminders.csv")

    customer_ids = _validate_customers(customers, end_date, collector)
    schedule_starts = _validate_schedules(schedules, collector)
    _validate_bookings(bookings, customer_ids, schedule_starts, end_cutoff, collector)
    _validate_reminders(reminders, customer_ids, schedule_starts, collector)
    return collector.build()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Validate Gymnasyum CSV dataset quality.")
    parser.add_argument("data_dir", type=Path, help="Dataset directory containing 4 CSV files.")
    parser.add_argument("--json", dest="json_out", type=Path, default=None)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    issues = validate_dataset(args.data_dir)
    total_issues = sum(int(item["count"]) for item in issues if isinstance(item["count"], int))
    payload = {
        "data_dir": str(args.data_dir),
        "total_issues": total_issues,
        "issues": issues,
    }
    if args.json_out is not None:
        out_path = args.json_out if args.json_out.is_absolute() else (REPO_ROOT / args.json_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")

    if not issues:
        print(f"OK: {args.data_dir} bersih (0 isu)")
        return 0

    print(f"FAIL: {args.data_dir} memiliki {total_issues} isu pada {len(issues)} kategori:")
    for item in issues:
        print(
            f"  - {item['check']} [{item['severity']}]: count={item['count']} "
            f"(contoh={item['contoh_id']})"
        )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
