import json
import os
import sys
from pathlib import Path

import pytest
from dotenv import load_dotenv
from fastapi.testclient import TestClient

# Locate project root and load its .env file
PROJECT_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(PROJECT_ROOT / ".env")

# Import the LLM Gateway
SERVICE_DIR = PROJECT_ROOT / "services" / "llm-gateway"
sys.path.insert(0, str(SERVICE_DIR))

import main


# Run live tests only when explicitly enabled
RUN_LIVE = os.getenv("RUN_LLM_LIVE") == "1"

PROVIDER_KEYS = {
    "groq": "GROQ_API_KEY",
    "gemini": "GEMINI_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
}


def parse_events(response_text):
    events = []

    for line in response_text.splitlines():
        if line.startswith("data: "):
            events.append(json.loads(line[6:]))

    return events


@pytest.mark.parametrize(
    "provider",
    ["ollama", "groq", "gemini", "openrouter"],
)
def test_live_provider_returns_real_answer(provider, monkeypatch):

    if not RUN_LIVE:
        pytest.skip("Set RUN_LLM_LIVE=1 to run live API tests")

    # Get API key for cloud providers
    key_name = PROVIDER_KEYS.get(provider)
    api_key = os.getenv(key_name) if key_name else None

    if key_name and not api_key:
        pytest.skip(f"{key_name} is not configured")

    # Prevent fallback: test only the selected provider
    monkeypatch.setattr(main, "FALLBACK", [])

    # Get configured model
    model = str(main.PROVIDERS[provider]["model"])

    # Use host-accessible Ollama URL when tests run outside Docker
    if provider == "ollama":
        monkeypatch.setitem(
            main.PROVIDERS["ollama"],
            "base_url",
            os.getenv(
                "OLLAMA_BASE_URL",
                "http://localhost:11434/v1",
            ),
        )

    client = TestClient(main.app)

    headers = {}
    if api_key:
        headers["X-Api-Key"] = api_key

    response = client.post(
        "/chat",
        headers=headers,
        json={
            "provider": provider,
            "model": model,
            "temperature": 0.2,
            "messages": [
                {
                    "role": "user",
                    "content": (
                        "Explain the TCP three-way handshake "
                        "in two short sentences."
                    ),
                }
            ],
        },
    )

    assert response.status_code == 200, (
        f"{provider} returned HTTP {response.status_code}: "
        f"{response.text}"
    )

    # Wait for the complete SSE response
    events = parse_events(response.text)

    errors = [
        event for event in events
        if event.get("type") == "error"
    ]

    assert not errors, f"{provider} returned an error: {errors}"

    tokens = [
        event["text"]
        for event in events
        if event.get("type") == "token"
    ]

    assert tokens, f"{provider} returned no generated answer"

    assert events[-1]["type"] == "done"

    assert events[-1]["provider_used"] == provider
    assert events[-1]["fallback"] is False

    answer = "".join(tokens)

    print(f"\nProvider: {provider}")
    print(f"Model: {model}")
    print(f"Answer: {answer}")
    print(f"TTFT: {events[-1]['ttft_ms']} ms")
    print(f"Total: {events[-1]['total_ms']} ms")
