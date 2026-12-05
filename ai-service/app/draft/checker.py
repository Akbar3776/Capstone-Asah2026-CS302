from app.draft.formatting import format_tanggal
from app.draft.models import GenerateDraftRequest

MIN_DRAFT_LENGTH = 80
MAX_DRAFT_LENGTH = 700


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

    return issues
