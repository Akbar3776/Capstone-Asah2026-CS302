from __future__ import annotations

import math
from datetime import date, timedelta, timezone

import pandas as pd

WIB = timezone(timedelta(hours=7))

FEATURE_ORDER: list[str] = [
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


def _to_wib_timestamp(value: str | pd.Timestamp) -> pd.Timestamp:
    ts = pd.Timestamp(value)
    if ts.tzinfo is None:
        ts = ts.tz_localize(WIB)
    return ts.tz_convert(WIB)


def _parse_ts_series(series: pd.Series) -> pd.Series:
    parsed = pd.to_datetime(series.replace("", pd.NA), errors="coerce", utc=True)
    return parsed.dt.tz_convert(WIB)


def compute_features(tables: dict[str, pd.DataFrame], as_of: str | pd.Timestamp) -> pd.DataFrame:
    as_of_ts = _to_wib_timestamp(as_of)
    as_of_date = as_of_ts.date()
    w30_start = as_of_ts - pd.Timedelta(days=30)
    w90_start = as_of_ts - pd.Timedelta(days=90)

    customers_df = tables["customers"].copy()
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
        valid_bookings = bookings_df[
            bookings_df["starts_dt"].notna()
            & (bookings_df["starts_dt"] <= as_of_ts)
            & (bookings_df["attendance"] != "BOOKED")
        ].copy()
    else:
        valid_bookings = pd.DataFrame(columns=["customer_id", "attendance", "starts_dt"])

    if len(reminders_df) > 0:
        reminders_df["sent_dt"] = _parse_ts_series(reminders_df["sent_at"])
        reminders_df["closed_dt"] = _parse_ts_series(reminders_df["closed_at"])
    else:
        reminders_df = pd.DataFrame(
            columns=["reminder_id", "customer_id", "status", "sent_dt", "closed_dt"]
        )

    bookings_by_cust = {
        str(cid): grp for cid, grp in valid_bookings.groupby("customer_id", sort=False)
    }
    reminders_by_cust = {
        str(cid): grp for cid, grp in reminders_df.groupby("customer_id", sort=False)
    }

    rows: list[dict[str, object]] = []
    for cust in customers_df.itertuples(index=False):
        cid = str(cust.customer_id)
        joined = date.fromisoformat(str(cust.joined_at))
        tenure_days = max(0, (as_of_date - joined).days)

        c_book = bookings_by_cust.get(cid)
        if c_book is not None and len(c_book) > 0:
            attended_all = c_book[c_book["attendance"] == "ATTENDED"]
            if len(attended_all) > 0:
                last_visit_dt = attended_all["starts_dt"].max()
                diff_days = math.floor((as_of_ts - last_visit_dt).total_seconds() / 86400.0)
                days_since_last_visit = min(365, max(0, int(diff_days)))
            else:
                days_since_last_visit = min(365, tenure_days)

            b_30 = c_book[c_book["starts_dt"] > w30_start]
            visits_30d = int((b_30["attendance"] == "ATTENDED").sum())

            b_90 = c_book[c_book["starts_dt"] > w90_start]
            att_90 = int((b_90["attendance"] == "ATTENDED").sum())
            ns_90 = int((b_90["attendance"] == "NO_SHOW").sum())
            can_90 = int((b_90["attendance"] == "CANCELLED").sum())

            visits_90d = att_90
            no_show_rate_90d = float(ns_90 / (att_90 + ns_90)) if (att_90 + ns_90) > 0 else 0.0
            total_resolved_90 = att_90 + ns_90 + can_90
            cancel_rate_90d = float(can_90 / total_resolved_90) if total_resolved_90 > 0 else 0.0
        else:
            days_since_last_visit = min(365, tenure_days)
            visits_30d = 0
            visits_90d = 0
            no_show_rate_90d = 0.0
            cancel_rate_90d = 0.0

        c_rem = reminders_by_cust.get(cid)
        if c_rem is not None and len(c_rem) > 0:
            sent_90 = c_rem[
                c_rem["sent_dt"].notna()
                & (c_rem["sent_dt"] > w90_start)
                & (c_rem["sent_dt"] <= as_of_ts)
                & c_rem["status"].isin(["SENT", "RESPONDED", "NO_RESPONSE"])
            ]
            reminders_sent_90d = int(len(sent_90))

            closed_in_90 = sent_90[
                sent_90["closed_dt"].notna()
                & (sent_90["closed_dt"] <= as_of_ts)
                & sent_90["status"].isin(["RESPONDED", "NO_RESPONSE"])
            ]
            resp_90 = int((closed_in_90["status"] == "RESPONDED").sum())
            nr_90 = int((closed_in_90["status"] == "NO_RESPONSE").sum())
            response_rate_90d = float(resp_90 / (resp_90 + nr_90)) if (resp_90 + nr_90) > 0 else 0.0

            closed_all = c_rem[
                c_rem["closed_dt"].notna()
                & (c_rem["closed_dt"] <= as_of_ts)
                & c_rem["status"].isin(["RESPONDED", "NO_RESPONSE"])
            ].sort_values(by=["closed_dt", "reminder_id"], ascending=[False, False])
            consecutive_no_response = 0
            for st in closed_all["status"]:
                if st == "NO_RESPONSE":
                    consecutive_no_response += 1
                else:
                    break
        else:
            reminders_sent_90d = 0
            response_rate_90d = 0.0
            consecutive_no_response = 0

        rows.append(
            {
                "customer_id": cid,
                "days_since_last_visit": int(days_since_last_visit),
                "visits_30d": int(visits_30d),
                "visits_90d": int(visits_90d),
                "no_show_rate_90d": float(no_show_rate_90d),
                "cancel_rate_90d": float(cancel_rate_90d),
                "reminders_sent_90d": int(reminders_sent_90d),
                "response_rate_90d": float(response_rate_90d),
                "consecutive_no_response": int(consecutive_no_response),
                "tenure_days": int(tenure_days),
            }
        )

    return pd.DataFrame(rows, columns=["customer_id", *FEATURE_ORDER])
