import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeoutError

from app.config import Settings
from app.draft.checker import check_draft
from app.draft.gemini import GeminiCallError, GeminiClientProtocol, GoogleGenAIClient
from app.draft.models import FallbackReason, GenerateDraftRequest, GenerateDraftResponse
from app.draft.prompt import SYSTEM_INSTRUCTION, build_user_prompt
from app.draft.template import render_template


class DraftService:
    def __init__(
        self,
        settings: Settings,
        client: GeminiClientProtocol | None = None,
    ) -> None:
        self._settings = settings
        self._client = client

    def generate(
        self,
        req: GenerateDraftRequest,
        *,
        force_template: bool = False,
    ) -> GenerateDraftResponse:
        if (
            force_template
            or not self._settings.DRAFT_ENABLE_GEMINI
            or not self._settings.GEMINI_API_KEY.strip()
        ):
            return GenerateDraftResponse(
                draft=render_template(req),
                source="template",
                fallback_reason="disabled",
            )

        client = self._client or GoogleGenAIClient(
            api_key=self._settings.GEMINI_API_KEY,
            model=self._settings.GEMINI_MODEL,
        )
        user_prompt = build_user_prompt(req)
        deadline = time.monotonic() + self._settings.DRAFT_TOTAL_BUDGET_S
        last_reason: FallbackReason = "api_error"

        for _attempt in range(2):
            remaining = deadline - time.monotonic()
            if remaining <= 0.05:
                last_reason = "timeout"
                break

            call_timeout = min(self._settings.GEMINI_TIMEOUT_S, remaining)
            executor = ThreadPoolExecutor(max_workers=1)
            future = executor.submit(client.generate, SYSTEM_INSTRUCTION, user_prompt, call_timeout)
            timed_out = False
            try:
                raw_text = future.result(timeout=call_timeout)
            except FuturesTimeoutError:
                timed_out = True
                executor.shutdown(wait=False, cancel_futures=True)
                last_reason = "timeout"
                continue
            except GeminiCallError as exc:
                last_reason = exc.reason
                if not exc.retryable:
                    break
                continue
            finally:
                if not timed_out:
                    executor.shutdown(wait=False, cancel_futures=True)

            issues = check_draft(raw_text, req)
            if not issues:
                return GenerateDraftResponse(
                    draft=raw_text.strip(),
                    source="gemini",
                    fallback_reason=None,
                )
            last_reason = "check_failed"

        return GenerateDraftResponse(
            draft=render_template(req),
            source="template",
            fallback_reason=last_reason,
        )
