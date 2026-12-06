import argparse
import csv
import json
import sys
import time
from pathlib import Path

EVAL_DIR = Path(__file__).resolve().parent
AI_SERVICE_DIR = EVAL_DIR.parent

CSV_COLUMNS: tuple[str, ...] = (
    "case_id",
    "segment",
    "priority",
    "message_type",
    "source",
    "fallback_reason",
    "draft",
    "jadwal_benar",
    "panjang_ok",
    "sopan",
    "ringkas",
    "nada_sesuai",
    "lulus",
)

SCHEDULE_ISSUES = {
    "missing_customer_name",
    "missing_class_name",
    "missing_or_wrong_date",
    "missing_or_wrong_time",
}


def run_rubric(
    cases_path: Path,
    out_path: Path,
    *,
    dry_run: bool,
    delay_s: float,
) -> tuple[list[dict[str, str]], int]:
    if str(AI_SERVICE_DIR) not in sys.path:
        sys.path.insert(0, str(AI_SERVICE_DIR))

    import app.draft.service as service_mod
    from app.config import get_settings
    from app.draft.checker import check_draft
    from app.draft.models import GenerateDraftRequest
    from app.draft.service import DraftService

    cases = json.loads(cases_path.read_text(encoding="utf-8"))
    service = DraftService(get_settings())
    rows: list[dict[str, str]] = []
    relative_time_rejects = 0

    original_check = service_mod.check_draft

    def _counting_check(draft: str, req: GenerateDraftRequest) -> list[str]:
        nonlocal relative_time_rejects
        issues = original_check(draft, req)
        if "relative_time" in issues:
            relative_time_rejects += 1
        return issues

    service_mod.check_draft = _counting_check
    try:
        for idx, item in enumerate(cases):
            req = GenerateDraftRequest.model_validate(item["request"])
            resp = service.generate(req, force_template=dry_run)
            issues = check_draft(resp.draft, req)

            jadwal_benar = not any(issue in SCHEDULE_ISSUES for issue in issues)
            panjang_ok = "length_out_of_range" not in issues

            rows.append(
                {
                    "case_id": str(item["case_id"]),
                    "segment": req.customer.segment,
                    "priority": req.priority,
                    "message_type": req.message_type,
                    "source": resp.source,
                    "fallback_reason": resp.fallback_reason or "",
                    "draft": resp.draft,
                    "jadwal_benar": str(jadwal_benar),
                    "panjang_ok": str(panjang_ok),
                    "sopan": "",
                    "ringkas": "",
                    "nada_sesuai": "",
                    "lulus": "",
                }
            )
            if not dry_run and delay_s > 0.0 and idx < len(cases) - 1:
                time.sleep(delay_s)
    finally:
        service_mod.check_draft = original_check

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(CSV_COLUMNS))
        writer.writeheader()
        writer.writerows(rows)

    return rows, relative_time_rejects


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Evaluate 30-sample draft generation rubric.")
    parser.add_argument("--dry-run", action="store_true", help="Use local template fallback only.")
    parser.add_argument("--cases", type=Path, default=EVAL_DIR / "cases.json")
    parser.add_argument("--out", type=Path, default=EVAL_DIR / "results.csv")
    parser.add_argument(
        "--delay",
        type=float,
        default=None,
        help="Optional pause (seconds) between live Gemini requests.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    delay_s = 0.0 if args.dry_run else (1.0 if args.delay is None else args.delay)
    rows, relative_time_rejects = run_rubric(
        args.cases, args.out, dry_run=args.dry_run, delay_s=delay_s
    )

    gemini_count = sum(1 for r in rows if r["source"] == "gemini")
    template_count = sum(1 for r in rows if r["source"] == "template")
    jadwal_ok = sum(1 for r in rows if r["jadwal_benar"] == "True")
    panjang_ok = sum(1 for r in rows if r["panjang_ok"] == "True")

    print(
        f"Evaluated {len(rows)} cases (dry_run={args.dry_run}): "
        f"gemini={gemini_count}, template={template_count}, "
        f"jadwal_benar={jadwal_ok}/{len(rows)}, panjang_ok={panjang_ok}/{len(rows)}, "
        f"relative_time_rejects={relative_time_rejects}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
