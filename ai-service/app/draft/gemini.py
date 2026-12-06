import math
from typing import Literal, Protocol

from google import genai
from google.genai import errors, types

FailureReason = Literal["invalid_key", "quota", "timeout", "api_error"]


class GeminiCallError(Exception):
    def __init__(self, reason: FailureReason, *, retryable: bool, message: str = "") -> None:
        super().__init__(message or reason)
        self.reason = reason
        self.retryable = retryable


class GeminiClientProtocol(Protocol):
    def generate(self, system_instruction: str, user_prompt: str, timeout_s: float) -> str: ...


class GoogleGenAIClient:
    def __init__(self, api_key: str, model: str) -> None:
        self._api_key = api_key
        self._model = model

    def generate(self, system_instruction: str, user_prompt: str, timeout_s: float) -> str:
        timeout_ms = max(1, int(timeout_s * 1000))
        server_deadline_s = max(10, math.ceil(timeout_s))
        client = genai.Client(
            api_key=self._api_key,
            http_options=types.HttpOptions(
                timeout=timeout_ms,
                headers={"X-Server-Timeout": str(server_deadline_s)},
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            max_output_tokens=400,
            temperature=0.4,
        )
        try:
            response = client.models.generate_content(
                model=self._model,
                contents=user_prompt,
                config=config,
            )
        except errors.APIError as exc:
            raise _classify_api_error(exc) from exc
        except TimeoutError as exc:
            raise GeminiCallError("timeout", retryable=True, message=str(exc)) from exc
        except Exception as exc:
            if "timeout" in type(exc).__name__.lower():
                raise GeminiCallError("timeout", retryable=True, message=str(exc)) from exc
            raise GeminiCallError("api_error", retryable=True, message=str(exc)) from exc

        text = response.text
        if not text or not text.strip():
            raise GeminiCallError("api_error", retryable=True, message="Empty Gemini response")
        return text.strip()


def _classify_api_error(exc: errors.APIError) -> GeminiCallError:
    code = exc.code or 0
    detail = str(exc)
    if code in (401, 403):
        return GeminiCallError("invalid_key", retryable=False, message=detail)
    if code == 400 and "api key" in detail.lower():
        return GeminiCallError("invalid_key", retryable=False, message=detail)
    if code == 429:
        return GeminiCallError("quota", retryable=True, message=detail)
    if code in (408, 504):
        return GeminiCallError("timeout", retryable=True, message=detail)
    if code >= 500:
        return GeminiCallError("api_error", retryable=True, message=detail)
    return GeminiCallError("api_error", retryable=False, message=detail)
