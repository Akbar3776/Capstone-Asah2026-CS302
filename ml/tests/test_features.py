from __future__ import annotations

import json

import pandas as pd
import pytest

from ml import REPO_ROOT
from ml.features import FEATURE_ORDER, compute_features

EXPECTED_FEATURE_ORDER = [
    "days_since_last_visit",
    "visits_30d",
    "visits_90d",
    "no_show_rate_90d",
    "cancel_rate_90d",
    "reminders_sent_90d",
    "response_rate_90d",
    "consecutive_no_response",
    "tenure_days",
]


def _load_golden() -> tuple[dict[str, pd.DataFrame], str, dict[str, dict[str, float]]]:
    payload = json.loads(
        (REPO_ROOT / "contracts" / "fixtures" / "features_golden.json").read_text(encoding="utf-8")
    )
    tables = {
        "customers": pd.DataFrame(payload["customers"]),
        "schedules": pd.DataFrame(payload["schedules"]),
        "bookings": pd.DataFrame(payload["bookings"]),
        "reminders": pd.DataFrame(payload["reminders"]),
    }
    return tables, str(payload["as_of"]), payload["expected"]


def test_feature_order_and_golden_parity() -> None:
    assert FEATURE_ORDER == EXPECTED_FEATURE_ORDER
    tables, as_of, expected = _load_golden()
    result = compute_features(tables, as_of)

    assert list(result.columns) == ["customer_id", *FEATURE_ORDER]
    assert len(result) == len(expected)

    by_id = result.set_index("customer_id")
    for cid, exp_feats in expected.items():
        row = by_id.loc[cid]
        for fname in FEATURE_ORDER:
            assert float(row[fname]) == pytest.approx(float(exp_feats[fname]), abs=1e-6)


def test_compute_features_has_no_future_leakage() -> None:
    tables, as_of, _ = _load_golden()
    baseline = compute_features(tables, as_of)

    mutated = {name: df.copy() for name, df in tables.items()}
    as_of_ts = pd.Timestamp(as_of)
    sched_starts = pd.to_datetime(mutated["schedules"]["starts_at"])
    future_sids = set(mutated["schedules"].loc[sched_starts > as_of_ts, "schedule_id"])
    mutated["bookings"].loc[mutated["bookings"]["schedule_id"].isin(future_sids), "attendance"] = (
        "ATTENDED"
    )
    mutated["reminders"].loc[
        pd.to_datetime(mutated["reminders"]["closed_at"], errors="coerce") > as_of_ts,
        "status",
    ] = "NO_RESPONSE"

    after = compute_features(mutated, as_of)
    pd.testing.assert_frame_equal(baseline, after)
