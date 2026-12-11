import json
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


SERVICE_DIR = Path(__file__).resolve().parents[2] / "services" / "llm-gateway"
sys.path.insert(0, str(SERVICE_DIR))

import main  # noqa: E402


def _events(response_text: str) -> list[dict]:
    return [
        json.loads(line[6:])
        for line in response_text.splitlines()
        if line.startswith("data: ")
    ]


@pytest.mark.skipif(
    os.getenv("RUN_LLM_INTEGRATION") != "1",
    reason="set RUN_LLM_INTEGRATION=1 when Ollama is running",
)
def test_chat_streams_from_local_qwen_model(monkeypatch):
    monkeypatch.setitem(
        main.PROVIDERS["ollama"],
        "base_url",
        os.getenv("OLLAMA_BASE_URL", "http://localhost:11434/v1"),
    )
    monkeypatch.setitem(main.PROVIDERS["ollama"], "model", "qwen2.5:3b")

    response = TestClient(main.app).post(
        "/chat",
        json={
            "provider": "ollama",
            "model": "qwen2.5:3b",
            "temperature": 0.2,
            "messages": [
                {
                    "role": "user",
                    "content": "In one sentence, what does TCP's three-way handshake establish?",
                }
            ],
        },
    )

    assert response.status_code == 200
    events = _events(response.text)
    assert any(event["type"] == "token" for event in events)
    assert events[-1]["type"] == "done"
    assert events[-1]["provider_used"] == "ollama"
    assert events[-1]["model"] == "qwen2.5:3b"
    assert events[-1]["fallback"] is False


@pytest.mark.skipif(
    os.getenv("RUN_LLM_INTEGRATION") != "1",
    reason="set RUN_LLM_INTEGRATION=1 when Ollama is running",
)
def test_pre_token_cloud_failure_falls_back_to_local_qwen(monkeypatch):
    monkeypatch.setitem(
        main.PROVIDERS["ollama"],
        "base_url",
        os.getenv("OLLAMA_BASE_URL", "http://localhost:11434/v1"),
    )
    monkeypatch.setitem(main.PROVIDERS["ollama"], "model", "qwen2.5:3b")
    monkeypatch.setattr(main, "FALLBACK", ["gemini", "ollama"])
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    real_stream_one = main.stream_one

    async def fail_groq_then_use_real_ollama(provider, model, api_key, messages, temperature):
        if provider == "groq":
            raise RuntimeError("simulated invalid cloud credential")
        async for token in real_stream_one(provider, model, api_key, messages, temperature):
            yield token

    monkeypatch.setattr(main, "stream_one", fail_groq_then_use_real_ollama)
    response = TestClient(main.app).post(
        "/chat",
        headers={"X-Api-Key": "deliberately-invalid-test-key"},
        json={
            "provider": "groq",
            "temperature": 0.2,
            "messages": [
                {"role": "user", "content": "What does an ACK packet acknowledge in TCP?"}
            ],
        },
    )

    assert response.status_code == 200
    events = _events(response.text)
    assert any(event["type"] == "token" for event in events)
    assert events[-1]["type"] == "done"
    assert events[-1]["provider_used"] == "ollama"
    assert events[-1]["fallback"] is True
