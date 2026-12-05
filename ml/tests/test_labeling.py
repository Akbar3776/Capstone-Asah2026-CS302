from __future__ import annotations

import json

import pandas as pd

from ml import REPO_ROOT
from ml.labeling import make_labels


def _synthetic_tables() -> dict[str, pd.DataFrame]:
    base = REPO_ROOT / "data" / "synthetic"
    return {
        name: pd.read_csv(base / f"{name}.csv", dtype=str, keep_default_na=False)
        for name in ("customers", "schedules", "bookings", "reminders")
    }


def test_make_labels_q06_rules_and_boundaries() -> None:
    cutoff = "2026-10-01T12:00:00+07:00"
    tables = {
        "customers": pd.DataFrame(
            [
                {"customer_id": "c_high", "joined_at": "2026-01-01"},
                {"customer_id": "c_med_visits", "joined_at": "2026-01-01"},
                {"customer_id": "c_med_noshow", "joined_at": "2026-01-01"},
                {"customer_id": "c_med_noresp", "joined_at": "2026-01-01"},
                {"customer_id": "c_low", "joined_at": "2026-01-01"},
            ]
        ),
        "schedules": pd.DataFrame(
            [
                {"schedule_id": "s_at_cutoff", "starts_at": "2026-10-01T12:00:00+07:00"},
                {"schedule_id": "s_in_1", "starts_at": "2026-10-05T07:00:00+07:00"},
                {"schedule_id": "s_in_2", "starts_at": "2026-10-10T07:00:00+07:00"},
                {"schedule_id": "s_in_end", "starts_at": "2026-10-31T12:00:00+07:00"},
                {"schedule_id": "s_after", "starts_at": "2026-10-31T12:00:01+07:00"},
            ]
        ),
        "bookings": pd.DataFrame(
            [
                {
                    "booking_id": "b1",
                    "schedule_id": "s_at_cutoff",
                    "customer_id": "c_high",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b2",
                    "schedule_id": "s_after",
                    "customer_id": "c_high",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b3",
                    "schedule_id": "s_in_1",
                    "customer_id": "c_med_visits",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b4",
                    "schedule_id": "s_in_2",
                    "customer_id": "c_med_visits",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b5",
                    "schedule_id": "s_in_1",
                    "customer_id": "c_med_noshow",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b6",
                    "schedule_id": "s_in_2",
                    "customer_id": "c_med_noshow",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b7",
                    "schedule_id": "s_in_end",
                    "customer_id": "c_med_noshow",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b8",
                    "schedule_id": "s_at_cutoff",
                    "customer_id": "c_med_noshow",
                    "attendance": "NO_SHOW",
                },
                {
                    "booking_id": "b9",
                    "schedule_id": "s_after",
                    "customer_id": "c_low",
                    "attendance": "NO_SHOW",
                },
                {
                    "booking_id": "b10",
                    "schedule_id": "s_in_1",
                    "customer_id": "c_med_noresp",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b11",
                    "schedule_id": "s_in_2",
                    "customer_id": "c_med_noresp",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b12",
                    "schedule_id": "s_in_end",
                    "customer_id": "c_med_noresp",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b13",
                    "schedule_id": "s_in_1",
                    "customer_id": "c_low",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b14",
                    "schedule_id": "s_in_2",
                    "customer_id": "c_low",
                    "attendance": "ATTENDED",
                },
                {
                    "booking_id": "b15",
                    "schedule_id": "s_in_end",
                    "customer_id": "c_low",
                    "attendance": "ATTENDED",
                },
            ]
        ),
        "reminders": pd.DataFrame(
            [
                {
                    "reminder_id": "r1",
                    "customer_id": "c_med_noresp",
                    "schedule_id": "s_in_1",
                    "status": "NO_RESPONSE",
                    "closed_at": "2026-10-06T10:00:00+07:00",
                },
                {
                    "reminder_id": "r2",
                    "customer_id": "c_low",
                    "schedule_id": "s_in_1",
                    "status": "NO_RESPONSE",
                    "closed_at": "2026-10-01T12:00:00+07:00",
                },
            ]
        ),
    }

    # Add a NO_SHOW inside horizon for c_med_noshow via another schedule
    tables["schedules"] = pd.concat(
        [
            tables["schedules"],
            pd.DataFrame([{"schedule_id": "s_ns", "starts_at": "2026-10-15T07:00:00+07:00"}]),
        ],
        ignore_index=True,
    )
    tables["bookings"] = pd.concat(
        [
            tables["bookings"],
            pd.DataFrame(
                [
                    {
                        "booking_id": "b16",
                        "schedule_id": "s_ns",
                        "customer_id": "c_med_noshow",
                        "attendance": "NO_SHOW",
                    }
                ]
            ),
        ],
        ignore_index=True,
    )

    labels = make_labels(tables, cutoff).set_index("customer_id")["label"].to_dict()
    assert labels == {
        "c_high": "HIGH",
        "c_med_visits": "MEDIUM",
        "c_med_noshow": "MEDIUM",
        "c_med_noresp": "MEDIUM",
        "c_low": "LOW",
    }


def test_synthetic_label_distribution() -> None:
    meta = json.loads((REPO_ROOT / "data" / "synthetic" / "meta.json").read_text(encoding="utf-8"))
    end_date = pd.Timestamp(f"{meta['dataset_end_date']}T23:59:59+07:00")
    cutoff = (end_date - pd.Timedelta(days=30)).isoformat()
    tables = _synthetic_tables()
    labels_df = make_labels(tables, cutoff)
    dist = labels_df["label"].value_counts(normalize=True)
    print("Synthetic label distribution:", dist.round(3).to_dict())
    for cls in ("LOW", "MEDIUM", "HIGH"):
        assert dist.get(cls, 0.0) >= 0.15
