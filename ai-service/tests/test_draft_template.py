import itertools

import pytest
from app.draft.checker import check_draft
from app.draft.formatting import format_jam, format_tanggal
from app.draft.models import (
    INCOMPLETE_SCHEDULE_MSG,
    GenerateDraftRequest,
)
from app.draft.template import SAPAAN, render_template
from pydantic import ValidationError


@pytest.mark.parametrize(
    ("date_str", "expected"),
    [
        ("2026-12-07", "Senin, 7 Desember 2026"),
        ("2026-12-08", "Selasa, 8 Desember 2026"),
        ("2026-12-09", "Rabu, 9 Desember 2026"),
        ("2026-12-10", "Kamis, 10 Desember 2026"),
        ("2026-12-11", "Jumat, 11 Desember 2026"),
        ("2026-12-12", "Sabtu, 12 Desember 2026"),
        ("2026-12-13", "Minggu, 13 Desember 2026"),
        ("2026-01-05", "Senin, 5 Januari 2026"),
        ("2028-02-29", "Selasa, 29 Februari 2028"),
        ("2026-03-15", "Minggu, 15 Maret 2026"),
        ("2026-04-01", "Rabu, 1 April 2026"),
        ("2026-05-20", "Rabu, 20 Mei 2026"),
        ("2026-06-10", "Rabu, 10 Juni 2026"),
        ("2026-07-17", "Jumat, 17 Juli 2026"),
        ("2026-08-17", "Senin, 17 Agustus 2026"),
        ("2026-09-02", "Rabu, 2 September 2026"),
        ("2026-10-28", "Rabu, 28 Oktober 2026"),
        ("2026-11-10", "Selasa, 10 November 2026"),
    ],
)
def test_format_tanggal_days_and_months(date_str: str, expected: str) -> None:
    assert format_tanggal(date_str) == expected


@pytest.mark.parametrize(
    ("time_str", "expected"),
    [
        ("00:30", "00.30 WIB"),
        ("07:00", "07.00 WIB"),
        ("19:45", "19.45 WIB"),
        ("23:59", "23.59 WIB"),
    ],
)
def test_format_jam(time_str: str, expected: str) -> None:
    assert format_jam(time_str) == expected


def _make_request(
    *,
    name: str = "Siti Aminah",
    segment: str = "LANSIA",
    class_name: str = "Senam Sehat Pagi",
    date: str = "2026-12-08",
    time: str = "07:00",
    location: str | None = "Studio A",
    coach_name: str | None = "Coach Sari",
    priority: str = "HIGH",
    message_type: str = "REMINDER",
) -> GenerateDraftRequest:
    return GenerateDraftRequest.model_validate(
        {
            "customer": {"name": name, "segment": segment},
            "schedule": {
                "class_name": class_name,
                "date": date,
                "time": time,
                "location": location,
                "coach_name": coach_name,
            },
            "priority": priority,
            "message_type": message_type,
        }
    )


@pytest.mark.parametrize(
    ("segment", "priority", "message_type"),
    list(
        itertools.product(
            ("LANSIA", "IBU", "MENENGAH_ATAS", "UMUM"),
            ("LOW", "MEDIUM", "HIGH"),
            ("REMINDER", "FOLLOW_UP"),
        )
    ),
)
def test_render_template_all_combinations_pass_checker(
    segment: str,
    priority: str,
    message_type: str,
) -> None:
    req_full = _make_request(segment=segment, priority=priority, message_type=message_type)
    draft_full = render_template(req_full)
    assert check_draft(draft_full, req_full) == []
    assert SAPAAN[req_full.customer.segment] in draft_full

    req_minimal = _make_request(
        segment=segment,
        priority=priority,
        message_type=message_type,
        location=None,
        coach_name=None,
    )
    draft_minimal = render_template(req_minimal)
    assert check_draft(draft_minimal, req_minimal) == []


def test_render_template_extreme_lengths_stay_within_checker_bounds() -> None:
    req_short = _make_request(
        name="Ali",
        class_name="Yoga",
        location=None,
        coach_name=None,
    )
    assert check_draft(render_template(req_short), req_short) == []

    req_long = _make_request(
        name="N" * 100,
        class_name="K" * 100,
        location="L" * 100,
        coach_name="C" * 100,
    )
    assert check_draft(render_template(req_long), req_long) == []


def test_render_template_special_characters_in_name_and_class() -> None:
    req = _make_request(
        name="Ibu 'Siti' {test} 😊",
        class_name="Pilates & Core (Pemula)",
    )
    draft = render_template(req)
    assert check_draft(draft, req) == []


def test_checker_detects_each_fault() -> None:
    req = _make_request()
    valid = render_template(req)
    assert check_draft(valid, req) == []

    assert "missing_customer_name" in check_draft(valid.replace("Siti Aminah", "Tamu"), req)
    assert "missing_class_name" in check_draft(valid.replace("Senam Sehat Pagi", "Zum"), req)
    assert "missing_or_wrong_date" in check_draft(
        valid.replace("Selasa, 8 Desember 2026", "Rabu, 9 Desember 2026"),
        req,
    )
    assert "missing_or_wrong_time" in check_draft(valid.replace("07.00", "09.00"), req)
    assert "length_out_of_range" in check_draft("Singkat", req)
    assert "length_out_of_range" in check_draft(valid + (" tambahan" * 90), req)

    colon_time_draft = valid.replace("07.00 WIB", "07:00 WIB")
    assert check_draft(colon_time_draft, req) == []


@pytest.mark.parametrize(
    "phrase",
    [
        "besok",
        "Besok",
        "lusa",
        "kemarin",
        "hari ini",
        "nanti malam",
        "pagi ini",
        "siang ini",
        "sore ini",
        "malam ini",
        "minggu ini",
        "minggu depan",
        "bulan depan",
        "Selamat pagi",
        "selamat siang",
        "Selamat Sore",
        "selamat malam",
    ],
)
def test_checker_detects_relative_time_phrases(phrase: str) -> None:
    req = _make_request()
    draft = f"{phrase}, {render_template(req)}"
    assert "relative_time" in check_draft(draft, req)


def test_checker_ignores_relative_phrases_in_fields_and_formatted_date() -> None:
    req_class = _make_request(
        class_name="Senam Besok Pagi Ini",
        location="Studio Selamat Pagi",
        coach_name="Coach Hari Ini",
        date="2026-12-13",
    )
    draft_class = render_template(req_class)
    assert "Minggu, 13 Desember 2026" in draft_class
    assert check_draft(draft_class, req_class) == []

    req_word = _make_request(class_name="Yoga Minggu Ini", date="2026-12-13")
    assert check_draft(render_template(req_word), req_word) == []


@pytest.mark.parametrize(
    "bad_payload",
    [
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "schedule": None,
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "schedule": {"date": "2026-12-08", "time": "07:00"},
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "schedule": {"class_name": "   ", "date": "2026-12-08", "time": "07:00"},
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "schedule": {"class_name": "Yoga", "time": "07:00"},
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "schedule": {"class_name": "Yoga", "date": "", "time": "07:00"},
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "schedule": {"class_name": "Yoga", "date": "2026-12-08"},
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "schedule": {"class_name": "Yoga", "date": "2026-12-08", "time": ""},
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
    ],
)
def test_incomplete_schedule_exact_error_message(bad_payload: dict[str, object]) -> None:
    with pytest.raises(ValidationError) as exc_info:
        GenerateDraftRequest.model_validate(bad_payload)
    errors = exc_info.value.errors()
    assert errors[0]["msg"] == INCOMPLETE_SCHEDULE_MSG
