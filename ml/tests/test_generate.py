from __future__ import annotations

import hashlib
import json
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

from ml.generate import generate_dataset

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


def _file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_generate_dataset_schema_integrity_and_determinism(tmp_path: Path) -> None:
    out_a = tmp_path / "run_a"
    out_b = tmp_path / "run_b"

    generate_dataset(seed=42, customers=520, months=6, end_date=date(2026, 11, 30), out_dir=out_a)
    generate_dataset(seed=42, customers=520, months=6, end_date=date(2026, 11, 30), out_dir=out_b)

    for fname in ["customers.csv", "schedules.csv", "bookings.csv", "reminders.csv", "meta.json"]:
        assert (out_a / fname).is_file()
        assert _file_sha256(out_a / fname) == _file_sha256(out_b / fname)

    meta = json.loads((out_a / "meta.json").read_text(encoding="utf-8"))
    assert meta == {"dataset_end_date": "2026-11-30", "seed": 42, "customers": 520}

    customers = pd.read_csv(out_a / "customers.csv", dtype=str, keep_default_na=False)
    schedules = pd.read_csv(out_a / "schedules.csv", dtype=str, keep_default_na=False)
    bookings = pd.read_csv(out_a / "bookings.csv", dtype=str, keep_default_na=False)
    reminders = pd.read_csv(out_a / "reminders.csv", dtype=str, keep_default_na=False)

    assert len(customers) >= 500
    assert customers["customer_id"].is_unique
    assert all(_is_uuid_v4(cid) for cid in customers["customer_id"])
    assert all(len(name.strip()) > 0 for name in customers["name"])
    assert customers["phone"].is_unique
    assert all(PHONE_RE.match(p) for p in customers["phone"])
    assert set(customers["segment"]).issubset(SEGMENTS)
    assert all(int(s) >= 0 for s in customers["remaining_sessions"])
    assert all(date.fromisoformat(d) <= date(2026, 11, 30) for d in customers["joined_at"])

    assert schedules["schedule_id"].is_unique
    assert all(_is_uuid_v4(sid) for sid in schedules["schedule_id"])
    assert set(schedules["session_type"]).issubset(SESSION_TYPES)
    assert all(s.endswith("+07:00") for s in schedules["starts_at"])
    assert all(15 <= int(d) <= 240 for d in schedules["duration_minutes"])

    starts = [datetime.fromisoformat(s) for s in schedules["starts_at"]]
    end_cutoff = datetime(2026, 11, 30, 23, 59, 59, tzinfo=WIB)
    past_starts = [s for s in starts if s <= end_cutoff]
    future_starts = [s for s in starts if s > end_cutoff]
    assert len(past_starts) > 0
    assert len(future_starts) > 0
    assert (end_cutoff - min(past_starts)).days >= 180

    customer_ids = set(customers["customer_id"])
    schedule_ids = set(schedules["schedule_id"])
    joined_map = dict(
        zip(
            customers["customer_id"],
            [date.fromisoformat(d) for d in customers["joined_at"]],
            strict=True,
        )
    )
    schedule_dt_map = dict(zip(schedules["schedule_id"], starts, strict=True))

    assert bookings["booking_id"].is_unique
    assert all(_is_uuid_v4(bid) for bid in bookings["booking_id"])
    assert set(bookings["customer_id"]).issubset(customer_ids)
    assert set(bookings["schedule_id"]).issubset(schedule_ids)
    assert set(bookings["attendance"]).issubset(ATTENDANCES)
    assert not bookings.duplicated(subset=["schedule_id", "customer_id"]).any()

    past_booked = 0
    past_total = 0
    for row in bookings.itertuples(index=False):
        s_dt = schedule_dt_map[row.schedule_id]
        assert joined_map[row.customer_id] <= s_dt.date()
        if s_dt > end_cutoff:
            assert row.attendance in {"BOOKED", "CANCELLED"}
        else:
            past_total += 1
            if row.attendance == "BOOKED":
                past_booked += 1
    assert 0.01 <= (past_booked / past_total) <= 0.08

    assert reminders["reminder_id"].is_unique
    assert all(_is_uuid_v4(rid) for rid in reminders["reminder_id"])
    assert set(reminders["customer_id"]).issubset(customer_ids)
    assert set(reminders["schedule_id"]).issubset(schedule_ids)
    assert set(reminders["type"]).issubset(REMINDER_TYPES)
    assert set(reminders["status"]).issubset(REMINDER_STATUSES)

    future_scheduled = 0
    for row in reminders.itertuples(index=False):
        c_dt = datetime.fromisoformat(row.created_at)
        assert row.created_at.endswith("+07:00")
        if row.status == "SCHEDULED":
            assert row.sent_at == ""
            assert row.closed_at == ""
            if schedule_dt_map[row.schedule_id] > end_cutoff:
                future_scheduled += 1
        elif row.status == "SENT":
            assert row.sent_at.endswith("+07:00")
            assert datetime.fromisoformat(row.sent_at) >= c_dt
            assert row.closed_at == ""
        else:
            assert row.sent_at.endswith("+07:00")
            assert row.closed_at.endswith("+07:00")
            s_at = datetime.fromisoformat(row.sent_at)
            cl_at = datetime.fromisoformat(row.closed_at)
            assert s_at >= c_dt
            assert cl_at >= s_at

    assert future_scheduled > 0

    booking_counts = (
        bookings.groupby("customer_id").size().reindex(customers["customer_id"], fill_value=0)
    )
    third = len(customers) // 3
    first_mean = float(booking_counts.iloc[:third].mean())
    last_mean = float(booking_counts.iloc[-third:].mean())
    assert 0.6 <= (first_mean / max(0.01, last_mean)) <= 1.6
