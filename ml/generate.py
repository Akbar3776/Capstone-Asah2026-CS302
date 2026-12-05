from __future__ import annotations

import argparse
import csv
import json
import random
import uuid
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from faker import Faker

from ml import REPO_ROOT

WIB = timezone(timedelta(hours=7))

SEGMENT_WEIGHTS: dict[str, float] = {
    "IBU": 0.35,
    "LANSIA": 0.25,
    "MENENGAH_ATAS": 0.25,
    "UMUM": 0.15,
}

PERSONA_WEIGHTS: dict[str, float] = {
    "rajin": 0.36,
    "menurun": 0.34,
    "pasif": 0.20,
    "baru": 0.10,
}

DRIFT_PROB_PER_MONTH: float = 0.05
PAST_UNRECORDED_BOOKED_RATE: float = 0.03
FUTURE_HORIZON_DAYS: int = 14
HISTORY_EXTRA_DAYS: int = 10


@dataclass(frozen=True)
class PersonaProfile:
    bookings_per_week: float
    attend_prob: float
    no_show_prob: float
    response_prob: float


PERSONA_PARAMS: dict[str, PersonaProfile] = {
    "rajin": PersonaProfile(
        bookings_per_week=1.65,
        attend_prob=0.96,
        no_show_prob=0.01,
        response_prob=0.97,
    ),
    "menurun": PersonaProfile(
        bookings_per_week=0.80,
        attend_prob=0.60,
        no_show_prob=0.22,
        response_prob=0.55,
    ),
    "pasif": PersonaProfile(
        bookings_per_week=0.07,
        attend_prob=0.30,
        no_show_prob=0.40,
        response_prob=0.18,
    ),
}

SEGMENT_MODIFIERS: dict[str, tuple[float, float, float]] = {
    # (attend_delta, no_show_delta, response_delta)
    "LANSIA": (0.02, -0.02, 0.04),
    "IBU": (0.01, 0.00, 0.02),
    "MENENGAH_ATAS": (-0.02, 0.01, -0.03),
    "UMUM": (0.00, 0.00, 0.00),
}

CLASS_CATALOG: list[tuple[str, str, int, int | None]] = [
    ("Senam Sehat Pagi", "GROUP_CLASS", 60, 25),
    ("Yoga Flow", "GROUP_CLASS", 60, 22),
    ("Pilates Dasar", "GROUP_CLASS", 60, 22),
    ("Cardio Ringan", "GROUP_CLASS", 45, 25),
    ("Mobility & Stretching", "GROUP_CLASS", 45, 20),
    ("Core Stability", "GROUP_CLASS", 60, 20),
    ("Strength Training", "PRIVATE", 60, 1),
    ("Private Coaching", "PRIVATE", 60, 1),
]

COACHES: list[str] = ["Coach Sari", "Coach Maya", "Coach Rina", "Coach Dimas", "Coach Arya"]
LOCATIONS: list[str] = ["Studio A", "Studio B", "Area Gym"]
TIME_SLOTS_WIB: list[time] = [
    time(7, 0),
    time(9, 0),
    time(16, 30),
    time(18, 30),
    time(19, 30),
]

CUSTOMER_COLUMNS = [
    "customer_id",
    "name",
    "phone",
    "segment",
    "remaining_sessions",
    "joined_at",
]
SCHEDULE_COLUMNS = [
    "schedule_id",
    "class_name",
    "session_type",
    "starts_at",
    "duration_minutes",
    "coach_name",
    "location",
    "capacity",
]
BOOKING_COLUMNS = ["booking_id", "schedule_id", "customer_id", "attendance"]
REMINDER_COLUMNS = [
    "reminder_id",
    "customer_id",
    "schedule_id",
    "type",
    "status",
    "created_at",
    "sent_at",
    "closed_at",
]


def _next_uuid(rng: random.Random) -> str:
    return str(uuid.UUID(int=rng.getrandbits(128), version=4))


def _weighted_choice(rng: random.Random, weights: dict[str, float]) -> str:
    keys = list(weights.keys())
    vals = list(weights.values())
    return rng.choices(keys, weights=vals, k=1)[0]


def _clamp(value: float, low: float = 0.01, high: float = 0.99) -> float:
    return max(low, min(high, value))


def _drift_persona(rng: random.Random, persona: str) -> str:
    if rng.random() >= DRIFT_PROB_PER_MONTH:
        return persona
    if persona == "rajin":
        return "menurun"
    if persona == "pasif":
        return "menurun"
    return "pasif" if rng.random() < 0.65 else "rajin"


def _iso_wib(dt: datetime) -> str:
    return dt.astimezone(WIB).isoformat(timespec="seconds")


def _build_schedules(
    rng: random.Random,
    start_date: date,
    end_date: date,
) -> list[dict[str, object]]:
    group_classes = [c for c in CLASS_CATALOG if c[1] == "GROUP_CLASS"]
    private_classes = [c for c in CLASS_CATALOG if c[1] == "PRIVATE"]
    schedules: list[dict[str, object]] = []
    total_days = (end_date - start_date).days + FUTURE_HORIZON_DAYS + 1
    for offset in range(total_days):
        day = start_date + timedelta(days=offset)
        n_group = 6 if day.weekday() < 5 else 5
        chosen_slots = [rng.choice(TIME_SLOTS_WIB) for _ in range(n_group)]
        for idx, slot in enumerate(sorted(chosen_slots)):
            class_name, session_type, duration, cap = rng.choice(group_classes)
            starts_dt = datetime.combine(day, slot, tzinfo=WIB)
            schedules.append(
                {
                    "schedule_id": _next_uuid(rng),
                    "class_name": class_name,
                    "session_type": session_type,
                    "starts_at_dt": starts_dt,
                    "starts_at": _iso_wib(starts_dt),
                    "duration_minutes": duration,
                    "coach_name": rng.choice(COACHES),
                    "location": LOCATIONS[idx % 2],
                    "capacity": cap if cap is not None else "",
                }
            )
        for slot in rng.sample(TIME_SLOTS_WIB, k=2):
            class_name, session_type, duration, cap = rng.choice(private_classes)
            starts_dt = datetime.combine(day, slot, tzinfo=WIB)
            schedules.append(
                {
                    "schedule_id": _next_uuid(rng),
                    "class_name": class_name,
                    "session_type": session_type,
                    "starts_at_dt": starts_dt,
                    "starts_at": _iso_wib(starts_dt),
                    "duration_minutes": duration,
                    "coach_name": rng.choice(COACHES),
                    "location": "Area Gym",
                    "capacity": cap if cap is not None else "",
                }
            )
    return schedules


def _build_customers(
    rng: random.Random,
    faker: Faker,
    n_customers: int,
    start_date: date,
    end_date: date,
) -> tuple[list[dict[str, object]], dict[str, list[str]]]:
    customers: list[dict[str, object]] = []
    persona_timeline: dict[str, list[str]] = {}
    history_days = (end_date - start_date).days
    n_months = max(1, (history_days // 30) + 1)

    for idx in range(1, n_customers + 1):
        cid = _next_uuid(rng)
        segment = _weighted_choice(rng, SEGMENT_WEIGHTS)
        initial_persona = _weighted_choice(rng, PERSONA_WEIGHTS)

        if initial_persona == "baru":
            join_offset = rng.randint(max(15, history_days - 60), max(15, history_days - 10))
            joined_at = start_date + timedelta(days=join_offset)
            active_persona = rng.choices(
                ["rajin", "menurun", "pasif"], weights=[0.4, 0.35, 0.25], k=1
            )[0]
        else:
            joined_days_before_start = rng.randint(0, 240)
            joined_at = start_date - timedelta(days=joined_days_before_start)
            active_persona = initial_persona

        if active_persona == "rajin":
            remaining_sessions = rng.randint(4, 16)
        elif active_persona == "menurun":
            remaining_sessions = rng.randint(1, 8)
        else:
            remaining_sessions = rng.randint(0, 4)

        timeline: list[str] = [active_persona]
        current = active_persona
        for _ in range(1, n_months + 1):
            current = _drift_persona(rng, current)
            timeline.append(current)

        persona_timeline[cid] = timeline
        customers.append(
            {
                "customer_id": cid,
                "name": faker.name(),
                "phone": f"6280000{idx:06d}",
                "segment": segment,
                "remaining_sessions": remaining_sessions,
                "joined_at": joined_at.isoformat(),
                "joined_date": joined_at,
            }
        )
    return customers, persona_timeline


def _build_bookings_and_reminders(
    rng: random.Random,
    customers: list[dict[str, object]],
    persona_timeline: dict[str, list[str]],
    schedules: list[dict[str, object]],
    start_date: date,
    end_date: date,
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    end_cutoff = datetime.combine(end_date, time(23, 59, 59), tzinfo=WIB)
    schedules_by_day: dict[date, list[dict[str, object]]] = {}
    for sched in schedules:
        s_dt = sched["starts_at_dt"]
        assert isinstance(s_dt, datetime)
        schedules_by_day.setdefault(s_dt.date(), []).append(sched)

    bookings: list[dict[str, object]] = []
    reminders: list[dict[str, object]] = []
    occupied_counts: dict[str, int] = {str(s["schedule_id"]): 0 for s in schedules}
    booked_pairs: set[tuple[str, str]] = set()
    all_days = sorted(schedules_by_day.keys())

    for day in all_days:
        day_customers = list(customers)
        rng.shuffle(day_customers)
        for cust in day_customers:
            cid = str(cust["customer_id"])
            segment = str(cust["segment"])
            joined_date = cust["joined_date"]
            assert isinstance(joined_date, date)
            if day < joined_date:
                continue
            timeline = persona_timeline[cid]
            attend_delta, no_show_delta, resp_delta = SEGMENT_MODIFIERS[segment]
            month_idx = max(0, min(len(timeline) - 1, (day - start_date).days // 30))
            persona = timeline[month_idx]
            profile = PERSONA_PARAMS[persona]
            daily_prob = profile.bookings_per_week / 7.0
            if rng.random() >= daily_prob:
                continue

            day_schedules = schedules_by_day[day]
            rng.shuffle(day_schedules)
            chosen_sched: dict[str, object] | None = None
            for cand in day_schedules:
                sid = str(cand["schedule_id"])
                if (sid, cid) in booked_pairs:
                    continue
                cap = cand["capacity"]
                if isinstance(cap, int) and occupied_counts[sid] >= cap:
                    continue
                chosen_sched = cand
                break

            if chosen_sched is None:
                continue

            sid = str(chosen_sched["schedule_id"])
            starts_dt = chosen_sched["starts_at_dt"]
            assert isinstance(starts_dt, datetime)
            booked_pairs.add((sid, cid))
            occupied_counts[sid] += 1

            is_future = starts_dt > end_cutoff
            if is_future:
                attendance = "CANCELLED" if rng.random() < 0.08 else "BOOKED"
            elif rng.random() < PAST_UNRECORDED_BOOKED_RATE:
                attendance = "BOOKED"
            else:
                p_att = _clamp(profile.attend_prob + attend_delta)
                p_ns = _clamp(profile.no_show_prob + no_show_delta)
                if p_att + p_ns > 0.98:
                    p_ns = max(0.01, 0.98 - p_att)
                roll = rng.random()
                if roll < p_att:
                    attendance = "ATTENDED"
                elif roll < p_att + p_ns:
                    attendance = "NO_SHOW"
                else:
                    attendance = "CANCELLED"

            bookings.append(
                {
                    "booking_id": _next_uuid(rng),
                    "schedule_id": sid,
                    "customer_id": cid,
                    "attendance": attendance,
                }
            )

            p_resp = _clamp(profile.response_prob + resp_delta)
            if is_future:
                if attendance == "BOOKED":
                    created_dt = min(end_cutoff - timedelta(hours=2), starts_dt - timedelta(days=2))
                    created_dt = max(
                        datetime.combine(joined_date, time(8, 0), tzinfo=WIB), created_dt
                    )
                    reminders.append(
                        {
                            "reminder_id": _next_uuid(rng),
                            "customer_id": cid,
                            "schedule_id": sid,
                            "type": "REMINDER",
                            "status": "SCHEDULED",
                            "created_at": _iso_wib(created_dt),
                            "sent_at": "",
                            "closed_at": "",
                        }
                    )
                continue

            if rng.random() < 0.92:
                created_dt = max(
                    datetime.combine(joined_date, time(7, 0), tzinfo=WIB),
                    starts_dt - timedelta(days=1, hours=rng.randint(1, 6)),
                )
                sent_dt = min(
                    starts_dt - timedelta(hours=1),
                    created_dt + timedelta(minutes=rng.randint(15, 180)),
                )
                if sent_dt < created_dt:
                    sent_dt = created_dt
                if sent_dt > end_cutoff - timedelta(hours=6) and rng.random() < 0.4:
                    reminders.append(
                        {
                            "reminder_id": _next_uuid(rng),
                            "customer_id": cid,
                            "schedule_id": sid,
                            "type": "REMINDER",
                            "status": "SENT",
                            "created_at": _iso_wib(created_dt),
                            "sent_at": _iso_wib(sent_dt),
                            "closed_at": "",
                        }
                    )
                else:
                    closed_dt = min(
                        end_cutoff,
                        sent_dt + timedelta(minutes=rng.randint(10, 720)),
                    )
                    status = "RESPONDED" if rng.random() < p_resp else "NO_RESPONSE"
                    reminders.append(
                        {
                            "reminder_id": _next_uuid(rng),
                            "customer_id": cid,
                            "schedule_id": sid,
                            "type": "REMINDER",
                            "status": status,
                            "created_at": _iso_wib(created_dt),
                            "sent_at": _iso_wib(sent_dt),
                            "closed_at": _iso_wib(closed_dt),
                        }
                    )

            if (
                attendance == "NO_SHOW"
                and starts_dt < end_cutoff - timedelta(days=2)
                and rng.random() < 0.65
            ):
                fu_created = starts_dt + timedelta(days=1, hours=rng.randint(1, 4))
                fu_sent = fu_created + timedelta(minutes=rng.randint(15, 120))
                if fu_sent <= end_cutoff:
                    if fu_sent > end_cutoff - timedelta(hours=12) and rng.random() < 0.35:
                        reminders.append(
                            {
                                "reminder_id": _next_uuid(rng),
                                "customer_id": cid,
                                "schedule_id": sid,
                                "type": "FOLLOW_UP",
                                "status": "SENT",
                                "created_at": _iso_wib(fu_created),
                                "sent_at": _iso_wib(fu_sent),
                                "closed_at": "",
                            }
                        )
                    else:
                        fu_closed = min(
                            end_cutoff, fu_sent + timedelta(minutes=rng.randint(15, 600))
                        )
                        fu_status = "RESPONDED" if rng.random() < (p_resp * 0.85) else "NO_RESPONSE"
                        reminders.append(
                            {
                                "reminder_id": _next_uuid(rng),
                                "customer_id": cid,
                                "schedule_id": sid,
                                "type": "FOLLOW_UP",
                                "status": fu_status,
                                "created_at": _iso_wib(fu_created),
                                "sent_at": _iso_wib(fu_sent),
                                "closed_at": _iso_wib(fu_closed),
                            }
                        )

    return bookings, reminders


def _write_csv(path: Path, columns: list[str], rows: list[dict[str, object]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(
            handle, fieldnames=columns, extrasaction="ignore", lineterminator="\n"
        )
        writer.writeheader()
        writer.writerows(rows)


def _inject_dirty_issues(
    seed: int,
    customer_rows: list[dict[str, object]],
    schedule_rows: list[dict[str, object]],
    booking_rows: list[dict[str, object]],
    reminder_rows: list[dict[str, object]],
) -> None:
    dirty_rng = random.Random(seed + 999)

    n_missing_cust = max(2, int(len(customer_rows) * 0.008))
    cust_indices = dirty_rng.sample(range(len(customer_rows)), k=min(len(customer_rows), 40))
    for idx in cust_indices[:n_missing_cust]:
        customer_rows[idx]["name"] = ""
    for idx in cust_indices[n_missing_cust : n_missing_cust + 15]:
        raw_phone = str(customer_rows[idx]["phone"])
        variant = idx % 3
        if variant == 0:
            customer_rows[idx]["phone"] = "0" + raw_phone[2:]
        elif variant == 1:
            customer_rows[idx]["phone"] = "+" + raw_phone
        else:
            customer_rows[idx]["phone"] = f"{raw_phone[:4]}-{raw_phone[4:8]}-{raw_phone[8:]}"
    for idx in cust_indices[n_missing_cust + 15 : n_missing_cust + 30]:
        customer_rows[idx]["name"] = f"  {customer_rows[idx]['name']}  "

    n_missing_sched = max(2, int(len(schedule_rows) * 0.008))
    sched_indices = dirty_rng.sample(range(len(schedule_rows)), k=min(len(schedule_rows), 30))
    for idx in sched_indices[:n_missing_sched]:
        schedule_rows[idx]["class_name"] = ""
    for idx in sched_indices[n_missing_sched : n_missing_sched + 12]:
        schedule_rows[idx]["duration_minutes"] = 5 if idx % 2 == 0 else 360
    for idx in sched_indices[n_missing_sched + 12 : n_missing_sched + 24]:
        schedule_rows[idx]["class_name"] = f"  {schedule_rows[idx]['class_name']}   "

    scheduled_indices = [i for i, r in enumerate(reminder_rows) if r["status"] == "SCHEDULED"]
    for idx in scheduled_indices[: max(1, min(5, len(scheduled_indices)))]:
        reminder_rows[idx]["sent_at"] = reminder_rows[idx]["created_at"]

    sent_indices = [i for i, r in enumerate(reminder_rows) if r["status"] == "SENT"]
    for idx in sent_indices[: max(1, min(5, len(sent_indices)))]:
        reminder_rows[idx]["closed_at"] = reminder_rows[idx]["sent_at"]

    closed_indices = [
        i for i, r in enumerate(reminder_rows) if r["status"] in {"RESPONDED", "NO_RESPONSE"}
    ]
    for idx in closed_indices[: max(2, int(len(closed_indices) * 0.005))]:
        old_sent = reminder_rows[idx]["sent_at"]
        old_closed = reminder_rows[idx]["closed_at"]
        reminder_rows[idx]["sent_at"] = old_closed
        reminder_rows[idx]["closed_at"] = old_sent

    for table in (customer_rows, schedule_rows, booking_rows, reminder_rows):
        n_dup = max(1, int(len(table) * 0.01))
        for idx in dirty_rng.sample(range(len(table)), k=min(n_dup, len(table))):
            table.append(dict(table[idx]))


def generate_dataset(
    seed: int = 42,
    customers: int = 600,
    months: int = 6,
    end_date: date = date(2026, 11, 30),
    out_dir: Path = REPO_ROOT / "data" / "synthetic",
    dirty: bool = False,
) -> Path:
    rng = random.Random(seed)
    faker = Faker("id_ID")
    faker.seed_instance(seed)

    start_date = end_date - timedelta(days=months * 30 + HISTORY_EXTRA_DAYS)
    out_path = out_dir if out_dir.is_absolute() else (REPO_ROOT / out_dir)
    out_path.mkdir(parents=True, exist_ok=True)

    schedule_rows = _build_schedules(rng, start_date, end_date)
    customer_rows, persona_timeline = _build_customers(rng, faker, customers, start_date, end_date)
    booking_rows, reminder_rows = _build_bookings_and_reminders(
        rng, customer_rows, persona_timeline, schedule_rows, start_date, end_date
    )

    if dirty:
        _inject_dirty_issues(seed, customer_rows, schedule_rows, booking_rows, reminder_rows)

    _write_csv(out_path / "customers.csv", CUSTOMER_COLUMNS, customer_rows)
    _write_csv(out_path / "schedules.csv", SCHEDULE_COLUMNS, schedule_rows)
    _write_csv(out_path / "bookings.csv", BOOKING_COLUMNS, booking_rows)
    _write_csv(out_path / "reminders.csv", REMINDER_COLUMNS, reminder_rows)

    meta = {
        "dataset_end_date": end_date.isoformat(),
        "seed": seed,
        "customers": customers,
    }
    (out_path / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return out_path


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generate synthetic Gymnasyum dataset.")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--customers", type=int, default=600)
    parser.add_argument("--months", type=int, default=6)
    parser.add_argument("--end-date", type=date.fromisoformat, default=date(2026, 11, 30))
    parser.add_argument("--out", type=Path, default=Path("data/synthetic"))
    parser.add_argument(
        "--dirty", action="store_true", help="Inject documented data quality issues."
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    out_path = generate_dataset(
        seed=args.seed,
        customers=args.customers,
        months=args.months,
        end_date=args.end_date,
        out_dir=args.out,
        dirty=args.dirty,
    )
    print(f"Generated synthetic dataset in {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
