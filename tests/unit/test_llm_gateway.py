import json
import sys
from pathlib import Path

import pytest


SERVICE_DIR = Path(__file__).resolve().parents[2] / "services" / "llm-gateway"
sys.path.insert(0, str(SERVICE_DIR))

import main  # noqa: E402


def parse_event(line: str) -> dict:
    assert line.startswith("data: ")
    return json.loads(line[6:])


@pytest.fixture(autouse=True)
def reset_gateway_state(monkeypatch):
    monkeypatch.setattr(main, "circuit_breaker", main.CircuitBreaker())


@pytest.mark.asyncio
async def test_falls_back_when_requested_provider_fails_before_first_token(monkeypatch):
    monkeypatch.setattr(main, "FALLBACK", ["gemini"])
    monkeypatch.setenv("GEMINI_API_KEY", "server-gemini-key")
    calls = []

    async def fake_stream(provider, model, api_key, messages, temperature):
        calls.append((provider, model, api_key))
        if provider == "groq":
            raise RuntimeError("provider unavailable")
        yield "Hello from fallback"

    monkeypatch.setattr(main, "stream_one", fake_stream)
    req = main.ChatRequest(
        provider="groq",
        messages=[{"role": "user", "content": "hi"}],
    )

    events = [parse_event(event) async for event in main.chat_events(req, "user-groq-key")]

    assert calls == [
        ("groq", None, "user-groq-key"),
        ("gemini", None, "server-gemini-key"),
    ]
    assert events[0] == {"type": "token", "text": "Hello from fallback"}
    assert events[-1]["type"] == "done"
    assert events[-1]["provider_used"] == "gemini"
    assert events[-1]["fallback"] is True


@pytest.mark.asyncio
async def test_user_api_key_is_never_written_to_logs(monkeypatch, caplog):
    secret = "do-not-log-this-user-api-key"
    monkeypatch.setattr(main, "FALLBACK", [])

    async def fake_stream(provider, model, api_key, messages, temperature):
        assert api_key == secret
        raise RuntimeError(f"upstream rejected credential {secret}")
        yield "unreachable"

    monkeypatch.setattr(main, "stream_one", fake_stream)
    req = main.ChatRequest(
        provider="groq",
        messages=[{"role": "user", "content": "hi"}],
    )

    with caplog.at_level("WARNING", logger="llm-gateway"):
        events = [parse_event(event) async for event in main.chat_events(req, secret)]

    assert events[-1]["type"] == "error"
    assert events[-1]["code"] == "all_providers_failed"
    assert secret not in caplog.text


@pytest.mark.asyncio
async def test_all_unavailable_providers_emit_clear_error(monkeypatch):
    monkeypatch.setattr(main, "FALLBACK", [])

    async def unavailable(provider, model, api_key, messages, temperature):
        raise ConnectionError("provider offline")
        yield "unreachable"

    monkeypatch.setattr(main, "stream_one", unavailable)
    req = main.ChatRequest(
        provider="groq",
        messages=[{"role": "user", "content": "hi"}],
    )

    events = [parse_event(event) async for event in main.chat_events(req, "test-key")]

    assert events[-1] == {
        "type": "error",
        "code": "all_providers_failed",
        "message": "No available provider could answer. Check provider keys and connectivity.",
    }


@pytest.mark.asyncio
async def test_stream_failure_after_first_token_does_not_switch_provider(monkeypatch):
    monkeypatch.setattr(main, "FALLBACK", ["gemini"])
    monkeypatch.setenv("GEMINI_API_KEY", "server-gemini-key")
    calls = []

    async def partial_then_fail(provider, model, api_key, messages, temperature):
        calls.append(provider)
        if provider == "groq":
            yield "partial answer"
            raise RuntimeError("connection lost")
        raise AssertionError("must not switch providers after streaming starts")
        yield "unreachable"

    monkeypatch.setattr(main, "stream_one", partial_then_fail)
    req = main.ChatRequest(provider="groq", messages=[{"role": "user", "content": "hi"}])

    events = [parse_event(event) async for event in main.chat_events(req, "user-key")]

    assert calls == ["groq"]
    assert events[0] == {"type": "token", "text": "partial answer"}
    assert events[-1]["type"] == "error"
    assert events[-1]["code"] == "stream_interrupted"


@pytest.mark.asyncio
async def test_circuit_breaker_opens_after_configured_failures():
    breaker = main.CircuitBreaker(threshold=2, reset_after=10)

    await breaker.record_failure("groq")
    assert await breaker.is_open("groq") is False
    await breaker.record_failure("groq")
    assert await breaker.is_open("groq") is True

    await breaker.record_success("groq")
    assert await breaker.is_open("groq") is False


@pytest.mark.asyncio
async def test_unknown_provider_returns_invalid_provider_error():
    req = main.ChatRequest(provider="not-configured", messages=[{"role": "user", "content": "hi"}])

    events = [parse_event(event) async for event in main.chat_events(req, None)]

    assert events == [
        {
            "type": "error",
            "code": "invalid_provider",
            "message": "The requested provider is not supported.",
        }
    ]


@pytest.mark.asyncio
async def test_circuit_breaker_snapshot_reflects_stress_and_open_cooldown():
    breaker = main.CircuitBreaker(threshold=2, reset_after=30)

    assert breaker.snapshot("ollama")["status"] == "healthy"

    await breaker.enter("ollama")
    assert breaker.snapshot("ollama")["status"] == "healthy"
    await breaker.enter("ollama")
    snap_busy = breaker.snapshot("ollama")
    assert snap_busy["status"] == "degraded"
    assert snap_busy["in_flight"] == 2
    await breaker.exit("ollama")
    await breaker.exit("ollama")
    assert breaker.snapshot("ollama")["status"] == "healthy"

    await breaker.record_failure("ollama")
    snap_err = breaker.snapshot("ollama")
    assert snap_err["status"] == "degraded"
    assert snap_err["failures"] == 1

    await breaker.record_failure("ollama")
    snap_open = breaker.snapshot("ollama")
    assert snap_open["status"] == "open"
    assert snap_open["retry_after_s"] >= 1


@pytest.mark.asyncio
async def test_chat_events_releases_in_flight_on_fallback(monkeypatch):
    monkeypatch.setattr(main, "FALLBACK", ["groq"])
    monkeypatch.setenv("GROQ_API_KEY", "test-groq-key")

    async def fake_stream(provider, model, api_key, messages, temperature):
        if provider == "ollama":
            raise RuntimeError("ollama overloaded")
        yield "fallback ok"

    monkeypatch.setattr(main, "stream_one", fake_stream)
    req = main.ChatRequest(provider="ollama", messages=[{"role": "user", "content": "hi"}])

    events = [parse_event(event) async for event in main.chat_events(req, None)]

    assert events[-1]["type"] == "done"
    assert events[-1]["provider_used"] == "groq"
    assert events[-1]["fallback"] is True
    assert main.circuit_breaker.snapshot("ollama")["status"] == "degraded"
    assert main.circuit_breaker.snapshot("ollama")["in_flight"] == 0
    assert main.circuit_breaker.snapshot("groq")["status"] == "healthy"
    assert main.circuit_breaker.snapshot("groq")["in_flight"] == 0


def test_default_fallback_order_is_groq_gemini_openrouter_ollama(monkeypatch):
    import importlib
    import providers

    monkeypatch.delenv("FALLBACK_CHAIN", raising=False)
    reloaded = importlib.reload(providers)
    assert reloaded.FALLBACK == ["groq", "gemini", "openrouter", "ollama"]


@pytest.mark.asyncio
async def test_falls_back_in_order_on_timeout_and_connection_errors(monkeypatch):
    monkeypatch.setattr(main, "FALLBACK", ["groq", "gemini", "openrouter", "ollama"])
    monkeypatch.setenv("GROQ_API_KEY", "k-groq")
    monkeypatch.setenv("GEMINI_API_KEY", "k-gemini")
    monkeypatch.setenv("OPENROUTER_API_KEY", "k-openrouter")
    attempts = []

    async def fake_stream(provider, model, api_key, messages, temperature):
        attempts.append(provider)
        if provider == "ollama":
            raise TimeoutError("request took too long")
        if provider == "groq":
            raise ConnectionError("no connection")
        if provider == "gemini":
            raise TimeoutError("gemini timed out")
        yield "Réponse OpenRouter"

    monkeypatch.setattr(main, "stream_one", fake_stream)
    req = main.ChatRequest(provider="ollama", messages=[{"role": "user", "content": "bonjour"}])

    events = [parse_event(event) async for event in main.chat_events(req, None)]

    assert attempts == ["ollama", "groq", "gemini", "openrouter"]
    assert events[0] == {"type": "token", "text": "Réponse OpenRouter"}
    assert events[-1]["type"] == "done"
    assert events[-1]["provider_used"] == "openrouter"
    assert events[-1]["fallback"] is True


@pytest.mark.asyncio
async def test_stream_one_constructs_async_openai_client_without_timeout_typeerror(monkeypatch):
    class _Delta:
        content = "OK"

    class _Choice:
        delta = _Delta()

    class _Chunk:
        choices = [_Choice()]

    class _FakeStream:
        def __aiter__(self):
            return self

        async def __anext__(self):
            if getattr(self, "_done", False):
                raise StopAsyncIteration
            self._done = True
            return _Chunk()

    async def fake_create(self, **kwargs):
        return _FakeStream()

    monkeypatch.setattr(main.AsyncOpenAI, "chat", property(lambda self: type("_Chat", (), {"completions": type("_Comp", (), {"create": fake_create})()})()))

    tokens = [
        tok
        async for tok in main.stream_one(
            "groq",
            None,
            "test-key",
            [{"role": "user", "content": "hi"}],
            0.2,
        )
    ]
    assert tokens == ["OK"]
