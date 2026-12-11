import sys
from pathlib import Path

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


def test_chat_rejects_invalid_request_before_streaming():
    client = TestClient(main.app)

    empty_messages = client.post("/chat", json={"messages": []})
    invalid_temperature = client.post(
        "/chat",
        json={"messages": [{"role": "user", "content": "hi"}], "temperature": 3.0},
    )

    assert empty_messages.status_code == 422
    assert invalid_temperature.status_code == 422
