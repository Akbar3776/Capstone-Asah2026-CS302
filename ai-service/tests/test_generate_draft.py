import json
import socket
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import MagicMock

import httpx
import pytest
from app.config import Settings, get_settings
from app.draft.gemini import GeminiCallError, GeminiClientProtocol, GoogleGenAIClient
from app.draft.service import DraftService
from app.main import app, get_draft_service
from fastapi.testclient import TestClient
from google.genai import errors
from tests.conftest import FIXTURES_DIR


def _load_fixture_request() -> dict[str, object]:
    return dict(
        json.loads((FIXTURES_DIR / "generate_draft_request.json").read_text(encoding="utf-8"))
    )


class _StubGeminiClient(GeminiClientProtocol):
    def __init__(self, outcomes: list[str | Exception], delay_s: float = 0.0) -> None:
        self._outcomes = list(outcomes)
        self._delay_s = delay_s
        self.calls: list[tuple[str, str, float]] = []

    def generate(self, system_instruction: str, user_prompt: str, timeout_s: float) -> str:
        self.calls.append((system_instruction, user_prompt, timeout_s))
        if self._delay_s > 0.0:
            time.sleep(self._delay_s)
        idx = min(len(self.calls) - 1, len(self._outcomes) - 1)
        outcome = self._outcomes[idx]
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


@contextmanager
def _draft_client(
    *,
    client_stub: GeminiClientProtocol | None = None,
    gemini_api_key: str = "dummy-gemini-key",
    enable_gemini: bool = True,
    gemini_timeout_s: float = 6.0,
    total_budget_s: float = 15.0,
    api_key: str = "secret",
) -> Iterator[TestClient]:
    settings = Settings(
        ENV="production",
        AI_SERVICE_API_KEY=api_key,
        MODEL_PATH=Path("/nonexistent/model.joblib"),
        GEMINI_API_KEY=gemini_api_key,
        GEMINI_TIMEOUT_S=gemini_timeout_s,
        DRAFT_TOTAL_BUDGET_S=total_budget_s,
        DRAFT_ENABLE_GEMINI=enable_gemini,
    )
    service = DraftService(settings=settings, client=client_stub)
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_draft_service] = lambda: service
    try:
        with TestClient(app) as client:
            yield client
    finally:
        app.dependency_overrides.clear()


def test_default_gemini_model_is_q15() -> None:
    assert Settings.model_fields["GEMINI_MODEL"].default == "gemini-3.5-flash-lite"


def test_generate_draft_requires_api_key() -> None:
    payload = _load_fixture_request()
    with _draft_client(client_stub=_StubGeminiClient(["unused"]), api_key="secret") as client:
        assert client.post("/generate-draft", json=payload).status_code == 401
        assert (
            client.post("/generate-draft", json=payload, headers={"X-API-Key": "wrong"}).status_code
            == 401
        )


def test_generate_draft_gemini_success_matches_fixture_shape() -> None:
    req_payload = _load_fixture_request()
    expected_fixture = json.loads(
        (FIXTURES_DIR / "generate_draft_response.json").read_text(encoding="utf-8")
    )
    valid_v2_draft = (
        "Halo Bapak/Ibu Siti Aminah, kami dari Gymnasyum ingin mengingatkan jadwal kelas "
        "Senam Sehat Pagi pada Selasa, 8 Desember 2026 pukul 07.00 WIB di Studio A bersama "
        "Coach Sari. Kabari kami ya bila berhalangan hadir. Terima kasih."
    )
    stub = _StubGeminiClient([valid_v2_draft])

    with _draft_client(client_stub=stub, api_key="secret") as client:
        res = client.post("/generate-draft", json=req_payload, headers={"X-API-Key": "secret"})

    assert res.status_code == 200
    body = res.json()
    assert set(body.keys()) == set(expected_fixture.keys())
    assert body["source"] == "gemini"
    assert body["fallback_reason"] is None
    assert "Siti Aminah" in body["draft"]
    assert len(stub.calls) == 1


@pytest.mark.parametrize("reason", ["invalid_key"])
def test_generate_draft_invalid_key_no_retry(reason: str) -> None:
    req_payload = _load_fixture_request()
    stub = _StubGeminiClient([GeminiCallError("invalid_key", retryable=False, message="401/403")])

    with _draft_client(client_stub=stub, api_key="secret") as client:
        res = client.post("/generate-draft", json=req_payload, headers={"X-API-Key": "secret"})

    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "template"
    assert body["fallback_reason"] == reason
    assert len(stub.calls) == 1


@pytest.mark.parametrize("reason", ["timeout", "quota", "api_error"])
def test_generate_draft_retryable_errors_retry_once_then_template(reason: str) -> None:
    req_payload = _load_fixture_request()
    err = GeminiCallError(
        "timeout" if reason == "timeout" else ("quota" if reason == "quota" else "api_error"),
        retryable=True,
        message=reason,
    )
    stub = _StubGeminiClient([err, err])

    with _draft_client(client_stub=stub, api_key="secret") as client:
        res = client.post("/generate-draft", json=req_payload, headers={"X-API-Key": "secret"})

    assert res.status_code == 200
    body = res.json()
    assert body["source"] == "template"
    assert body["fallback_reason"] == reason
    assert len(stub.calls) == 2


def test_generate_draft_check_failed_retries_then_falls_back_or_succeeds() -> None:
    req_payload = _load_fixture_request()
    bad_time_draft = (
        "Halo Bapak/Ibu Siti Aminah, kami mengingatkan kelas Senam Sehat Pagi pada "
        "Selasa, 8 Desember 2026 pukul 19.00 WIB di Studio A. Terima kasih."
    )
    good_draft = (
        "Halo Bapak/Ibu Siti Aminah, kami mengingatkan kelas Senam Sehat Pagi pada "
        "Selasa, 8 Desember 2026 pukul 07.00 WIB di Studio A. Terima kasih."
    )

    stub_fail = _StubGeminiClient([bad_time_draft, bad_time_draft])
    with _draft_client(client_stub=stub_fail, api_key="secret") as client:
        res_fail = client.post("/generate-draft", json=req_payload, headers={"X-API-Key": "secret"})
    assert res_fail.status_code == 200
    assert res_fail.json()["source"] == "template"
    assert res_fail.json()["fallback_reason"] == "check_failed"
    assert len(stub_fail.calls) == 2

    stub_recover = _StubGeminiClient([bad_time_draft, good_draft])
    with _draft_client(client_stub=stub_recover, api_key="secret") as client:
        res_ok = client.post("/generate-draft", json=req_payload, headers={"X-API-Key": "secret"})
    assert res_ok.status_code == 200
    assert res_ok.json()["source"] == "gemini"
    assert res_ok.json()["fallback_reason"] is None
    assert len(stub_recover.calls) == 2


def test_generate_draft_relative_time_triggers_check_failed() -> None:
    req_payload = _load_fixture_request()
    relative_draft = (
        "Halo Bapak/Ibu Siti Aminah, jangan lupa besok ada kelas Senam Sehat Pagi pada "
        "Selasa, 8 Desember 2026 pukul 07.00 WIB di Studio A. Terima kasih."
    )
    stub = _StubGeminiClient([relative_draft, relative_draft])
    with _draft_client(client_stub=stub, api_key="secret") as client:
        res = client.post("/generate-draft", json=req_payload, headers={"X-API-Key": "secret"})
    assert res.status_code == 200
    assert res.json()["source"] == "template"
    assert res.json()["fallback_reason"] == "check_failed"
    assert len(stub.calls) == 2


def test_generate_draft_disabled_or_empty_key_skips_gemini() -> None:
    req_payload = _load_fixture_request()

    stub_1 = _StubGeminiClient(["unused"])
    with _draft_client(client_stub=stub_1, enable_gemini=False, api_key="secret") as client:
        res_1 = client.post("/generate-draft", json=req_payload, headers={"X-API-Key": "secret"})
    assert res_1.status_code == 200
    assert res_1.json()["source"] == "template"
    assert res_1.json()["fallback_reason"] == "disabled"
    assert len(stub_1.calls) == 0

    stub_2 = _StubGeminiClient(["unused"])
    with _draft_client(client_stub=stub_2, gemini_api_key="   ", api_key="secret") as client:
        res_2 = client.post("/generate-draft", json=req_payload, headers={"X-API-Key": "secret"})
    assert res_2.status_code == 200
    assert res_2.json()["source"] == "template"
    assert res_2.json()["fallback_reason"] == "disabled"
    assert len(stub_2.calls) == 0


def test_generate_draft_slow_gemini_respects_total_budget() -> None:
    req_payload = _load_fixture_request()
    stub = _StubGeminiClient(["unused"], delay_s=6.0)
    budget_s = 0.8

    with _draft_client(
        client_stub=stub,
        gemini_timeout_s=0.35,
        total_budget_s=budget_s,
        api_key="secret",
    ) as client:
        start = time.perf_counter()
        res = client.post("/generate-draft", json=req_payload, headers={"X-API-Key": "secret"})
        elapsed = time.perf_counter() - start

    assert res.status_code == 200
    assert res.json()["source"] == "template"
    assert res.json()["fallback_reason"] == "timeout"
    assert elapsed <= budget_s + 1.0


@pytest.mark.parametrize(
    "bad_schedule_payload",
    [
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
        {
            "customer": {"name": "Siti Aminah", "segment": "LANSIA"},
            "schedule": {"class_name": "Senam Sehat Pagi", "date": "2026-12-08", "time": ""},
            "priority": "HIGH",
            "message_type": "REMINDER",
        },
    ],
)
def test_generate_draft_incomplete_schedule_422(bad_schedule_payload: dict[str, object]) -> None:
    with _draft_client(client_stub=_StubGeminiClient(["unused"]), api_key="secret") as client:
        res = client.post(
            "/generate-draft",
            json=bad_schedule_payload,
            headers={"X-API-Key": "secret"},
        )
    assert res.status_code == 422
    assert (
        res.json()["detail"][0]["msg"]
        == "Data jadwal belum lengkap: lengkapi nama kelas, tanggal, dan jam."
    )


def test_generate_draft_name_over_100_chars_returns_422() -> None:
    payload = _load_fixture_request()
    payload["customer"] = {"name": "A" * 101, "segment": "LANSIA"}
    with _draft_client(client_stub=_StubGeminiClient(["unused"]), api_key="secret") as client:
        res = client.post("/generate-draft", json=payload, headers={"X-API-Key": "secret"})
    assert res.status_code == 422


def test_google_genai_client_error_mapping(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_response = MagicMock()
    fake_response.text = "Halo Bapak/Ibu Siti Aminah..."
    fake_models = MagicMock()
    fake_models.generate_content.return_value = fake_response
    fake_sdk = MagicMock()
    fake_sdk.models = fake_models

    captured_kwargs: dict[str, object] = {}

    client_calls = 0

    def _fake_client(**kwargs: object) -> MagicMock:
        nonlocal client_calls
        client_calls += 1
        captured_kwargs.update(kwargs)
        return fake_sdk

    monkeypatch.setattr("app.draft.gemini.genai.Client", _fake_client)
    client = GoogleGenAIClient(api_key="dummy", model="gemini-3.5-flash-lite")
    assert client.generate("sys", "usr", 6.0) == "Halo Bapak/Ibu Siti Aminah..."
    assert client_calls == 1
    assert captured_kwargs.get("api_key") == "dummy"
    config = fake_models.generate_content.call_args.kwargs["config"]
    http_options = config.http_options
    assert getattr(http_options, "timeout", None) == 6000
    assert getattr(http_options, "headers", None) == {"X-Server-Timeout": "10"}
    retry_options = getattr(http_options, "retry_options", None)
    assert getattr(retry_options, "attempts", None) == 1

    fake_models.generate_content.side_effect = errors.APIError(403, {"error": {"message": "bad"}})
    with pytest.raises(GeminiCallError) as exc_403:
        client.generate("sys", "usr", 6.0)
    assert exc_403.value.reason == "invalid_key"
    assert exc_403.value.retryable is False
    assert client_calls == 1

    fake_models.generate_content.side_effect = errors.APIError(429, {"error": {"message": "limit"}})
    with pytest.raises(GeminiCallError) as exc_429:
        client.generate("sys", "usr", 6.0)
    assert exc_429.value.reason == "quota"
    assert exc_429.value.retryable is True

    fake_models.generate_content.side_effect = errors.APIError(503, {"error": {"message": "down"}})
    with pytest.raises(GeminiCallError) as exc_503:
        client.generate("sys", "usr", 6.0)
    assert exc_503.value.reason == "api_error"
    assert exc_503.value.retryable is True

    fake_models.generate_content.side_effect = httpx.ReadTimeout("timed out")
    with pytest.raises(GeminiCallError) as exc_to:
        client.generate("sys", "usr", 6.0)
    assert exc_to.value.reason == "timeout"
    assert exc_to.value.retryable is True


def test_google_genai_client_enforces_timeout_and_sends_min_10s_server_deadline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    received_headers: dict[str, str] = {}
    stop_event = threading.Event()
    server_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server_sock.bind(("127.0.0.1", 0))
    server_sock.listen(1)
    port = server_sock.getsockname()[1]

    def _serve() -> None:
        conn, _ = server_sock.accept()
        try:
            buf = b""
            while b"\r\n\r\n" not in buf:
                chunk = conn.recv(4096)
                if not chunk:
                    break
                buf += chunk
            header_block = buf.split(b"\r\n\r\n", 1)[0].decode("latin-1")
            for line in header_block.split("\r\n")[1:]:
                if ":" in line:
                    key, val = line.split(":", 1)
                    received_headers[key.strip().lower()] = val.strip()
            stop_event.wait(timeout=10.0)
        finally:
            conn.close()

    thread = threading.Thread(target=_serve, daemon=True)
    thread.start()

    monkeypatch.setenv("GOOGLE_GEMINI_BASE_URL", f"http://127.0.0.1:{port}")
    client = GoogleGenAIClient(api_key="dummy", model="gemini-3.5-flash-lite")

    start = time.perf_counter()
    try:
        with pytest.raises(GeminiCallError) as exc_info:
            client.generate("sys", "usr", timeout_s=0.5)
        elapsed = time.perf_counter() - start
    finally:
        stop_event.set()
        thread.join(timeout=2.0)
        server_sock.close()

    assert exc_info.value.reason == "timeout"
    assert exc_info.value.retryable is True
    assert elapsed < 2.0
    assert received_headers.get("x-server-timeout") == "10"
