import re

from app.draft.formatting import format_jam, format_tanggal
from app.draft.models import GenerateDraftRequest

MIN_DRAFT_LENGTH = 80
MAX_DRAFT_LENGTH = 700

_RELATIVE_TIME_PHRASES: tuple[str, ...] = (
    "besok",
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
    "selamat pagi",
    "selamat siang",
    "selamat sore",
    "selamat malam",
)

_RELATIVE_TIME_RE = re.compile(
    r"\b(?:" + "|".join(re.escape(phrase) for phrase in _RELATIVE_TIME_PHRASES) + r")\b",
    flags=re.IGNORECASE,
)


def _mask_ignored_values(lowered: str, req: GenerateDraftRequest) -> str:
    ignored = [
        req.customer.name,
        req.schedule.class_name,
        req.schedule.location or "",
        req.schedule.coach_name or "",
        format_tanggal(req.schedule.date),
        format_jam(req.schedule.time),
    ]
    masked = lowered
    for val in sorted(
        (item.strip().lower() for item in ignored if item.strip()), key=len, reverse=True
    ):
        masked = masked.replace(val, " ")
    return masked


def check_draft(draft: str, req: GenerateDraftRequest) -> list[str]:
    issues: list[str] = []
    text = draft.strip()
    if len(text) < MIN_DRAFT_LENGTH or len(text) > MAX_DRAFT_LENGTH:
        issues.append("length_out_of_range")

    lowered = text.lower()
    if req.customer.name.strip().lower() not in lowered:
        issues.append("missing_customer_name")
    if req.schedule.class_name.strip().lower() not in lowered:
        issues.append("missing_class_name")

    expected_date = format_tanggal(req.schedule.date).lower()
    if expected_date not in lowered:
        issues.append("missing_or_wrong_date")

    hh_mm_colon = req.schedule.time
    hh_mm_dot = req.schedule.time.replace(":", ".")
    if hh_mm_dot not in text and hh_mm_colon not in text:
        issues.append("missing_or_wrong_time")

    if _RELATIVE_TIME_RE.search(_mask_ignored_values(lowered, req)) is not None:
        issues.append("relative_time")

    return issues
