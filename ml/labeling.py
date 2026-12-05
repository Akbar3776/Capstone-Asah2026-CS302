from __future__ import annotations

from datetime import timedelta, timezone

import pandas as pd

WIB = timezone(timedelta(hours=7))


def _to_wib_timestamp(value: str | pd.Timestamp) -> pd.Timestamp:
    ts = pd.Timestamp(value)
    if ts.tzinfo is None:
        ts = ts.tz_localize(WIB)
    return ts.tz_convert(WIB)


def _parse_ts_series(series: pd.Series) -> pd.Series:
    parsed = pd.to_datetime(series.replace("", pd.NA), errors="coerce", utc=True)
    return parsed.dt.tz_convert(WIB)


def make_labels(
    tables: dict[str, pd.DataFrame],
    cutoff: str | pd.Timestamp,
    horizon_days: int = 30,
) -> pd.DataFrame:
    cutoff_ts = _to_wib_timestamp(cutoff)
    horizon_end = cutoff_ts + pd.Timedelta(days=horizon_days)

    customers_df = tables["customers"]
    schedules_df = tables["schedules"].copy()
    bookings_df = tables["bookings"].copy()
    reminders_df = tables["reminders"].copy()

    if len(schedules_df) > 0:
        schedules_df["starts_dt"] = _parse_ts_series(schedules_df["starts_at"])
        sched_map = schedules_df.set_index("schedule_id")["starts_dt"]
    else:
        sched_map = pd.Series(dtype="datetime64[ns, UTC]")

    if len(bookings_df) > 0:
        bookings_df["starts_dt"] = bookings_df["schedule_id"].map(sched_map)
        horizon_bookings = bookings_df[
            bookings_df["starts_dt"].notna()
            & (bookings_df["starts_dt"] > cutoff_ts)
            & (bookings_df["starts_dt"] <= horizon_end)
        ]
        attended_counts = (
            horizon_bookings[horizon_bookings["attendance"] == "ATTENDED"]
            .groupby("customer_id")
            .size()
            .to_dict()
        )
        noshow_counts = (
            horizon_bookings[horizon_bookings["attendance"] == "NO_SHOW"]
            .groupby("customer_id")
            .size()
            .to_dict()
        )
    else:
        attended_counts = {}
        noshow_counts = {}

    if len(reminders_df) > 0:
        reminders_df["closed_dt"] = _parse_ts_series(reminders_df["closed_at"])
        horizon_nr = reminders_df[
            (reminders_df["status"] == "NO_RESPONSE")
            & reminders_df["closed_dt"].notna()
            & (reminders_df["closed_dt"] > cutoff_ts)
            & (reminders_df["closed_dt"] <= horizon_end)
        ]
        noresp_counts = horizon_nr.groupby("customer_id").size().to_dict()
    else:
        noresp_counts = {}

    rows: list[dict[str, str]] = []
    for cust in customers_df.itertuples(index=False):
        cid = str(cust.customer_id)
        att = int(attended_counts.get(cid, 0))
        ns = int(noshow_counts.get(cid, 0))
        nr = int(noresp_counts.get(cid, 0))

        if att == 0:
            label = "HIGH"
        elif att <= 2 or ns >= 1 or nr >= 1:
            label = "MEDIUM"
        else:
            label = "LOW"

        rows.append({"customer_id": cid, "label": label})

    return pd.DataFrame(rows, columns=["customer_id", "label"])
