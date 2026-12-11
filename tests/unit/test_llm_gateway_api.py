import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


SERVICE_DIR = Path(__file__).resolve().parents[2] / "services" / "llm-gateway"
sys.path.insert(0, str(SERVICE_DIR))

import main  # noqa: E402


def test_providers_endpoint_lists_all_five_providers():
    response = TestClient(main.app).get("/providers")

    assert response.status_code == 200
    providers = response.json()["providers"]
    assert {provider["id"] for provider in providers} == {
        "ollama",
        "groq",
        "gemini",
        "openrouter",
    }
    for provider in providers:
        assert provider["status"] in {"healthy", "degraded", "open"}
        assert "configured" in provider
        assert "failures" in provider
        assert "in_flight" in provider
        assert "retry_after_s" in provider


@pytest.mark.asyncio
async def test_providers_endpoint_reports_degraded_and_open_states(monkeypatch):
    breaker = main.CircuitBreaker(threshold=2, reset_after=45)
    monkeypatch.setattr(main, "circuit_breaker", breaker)
    await breaker.record_failure("groq")

    res_degraded = TestClient(main.app).get("/providers").json()["providers"]
    groq_degraded = next(p for p in res_degraded if p["id"] == "groq")
    assert groq_degraded["status"] == "degraded"
    assert groq_degraded["failures"] == 1

    await breaker.record_failure("groq")
    res_open = TestClient(main.app).get("/providers").json()["providers"]
    groq_open = next(p for p in res_open if p["id"] == "groq")
    assert groq_open["status"] == "open"
    assert groq_open["retry_after_s"] >= 1


def test_chat_rejects_invalid_request_before_streaming():
    client = TestClient(main.app)

    empty_messages = client.post("/chat", json={"messages": []})
    invalid_temperature = client.post(
        "/chat",
        json={"messages": [{"role": "user", "content": "hi"}], "temperature": 3.0},
    )

    assert empty_messages.status_code == 422
    assert invalid_temperature.status_code == 422
