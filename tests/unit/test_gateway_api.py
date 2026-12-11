import importlib.util
import json
from pathlib import Path

import httpx
from fastapi.testclient import TestClient


GATEWAY_MAIN_PATH = (
    Path(__file__).resolve().parents[2] / "services" / "gateway" / "main.py"
)
SPEC = importlib.util.spec_from_file_location("gateway_main", GATEWAY_MAIN_PATH)
assert SPEC is not None and SPEC.loader is not None
gateway_main = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(gateway_main)


def test_eval_and_ui_functions_are_separated():
    assert hasattr(gateway_main, "retrieve_context_eval")
    assert hasattr(gateway_main, "prepare_context_eval")
    assert hasattr(gateway_main, "build_messages_eval")
    assert hasattr(gateway_main, "chat_eval")

    assert hasattr(gateway_main, "retrieve_context_ui")
    assert hasattr(gateway_main, "prepare_context_ui")
    assert hasattr(gateway_main, "ui_providers")
    assert hasattr(gateway_main, "ui_retrieve")
    assert hasattr(gateway_main, "ui_chat")


def test_ui_providers_proxies_llm_gateway(monkeypatch):
    payload = {
        "providers": [
            {
                "id": "ollama",
                "default_model": "qwen2.5:3b",
                "needs_key": False,
                "configured": True,
                "status": "degraded",
                "failures": 1,
                "in_flight": 0,
                "retry_after_s": 0,
            }
        ]
    }

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/providers"
        return httpx.Response(200, json=payload)

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(gateway_main.httpx, "AsyncClient", mock_client)

    response = TestClient(gateway_main.app).get("/providers")

    assert response.status_code == 200
    assert response.json() == payload


def test_ui_retrieve_returns_formatted_sources(monkeypatch):
    retrieval_payload = {
        "results": [
            {
                "text": "TCP uses a 3-way handshake (SYN, SYN-ACK, ACK).",
                "file": "RES_CH02.pdf",
                "page": 4,
                "course": "Reseaux",
                "chunk_index": 1,
                "score": 0.88,
                "rerank_score": 0.94,
            }
        ]
    }

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/search"
        return httpx.Response(200, json=retrieval_payload)

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(gateway_main.httpx, "AsyncClient", mock_client)

    response = TestClient(gateway_main.app).post(
        "/ui/retrieve",
        json={"query": "TCP handshake", "course": "Reseaux", "top_k": 3},
    )

    assert response.status_code == 200
    body = response.json()
    assert len(body["sources"]) == 1
    assert body["sources"][0]["file"] == "RES_CH02.pdf"
    assert "TCP uses a 3-way handshake" in body["context"]


def test_ui_chat_streams_fallback_events(monkeypatch):
    sse_body = (
        'data: {"type":"token","text":"Hello"}\n\n'
        'data: {"type":"done","provider_used":"groq","model":"openai/gpt-oss-20b","fallback":true,"ttft_ms":12,"total_ms":35}\n\n'
    )

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/chat"
        req_json = json.loads(request.content.decode("utf-8"))
        assert req_json["provider"] == "ollama"
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=sse_body.encode("utf-8"),
        )

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(gateway_main.httpx, "AsyncClient", mock_client)

    response = TestClient(gateway_main.app).post(
        "/ui/chat",
        json={
            "provider": "ollama",
            "messages": [{"role": "user", "content": "Explain TCP"}],
        },
    )

    assert response.status_code == 200
    events = [
        json.loads(line[len("data:"):].strip())
        for line in response.text.splitlines()
        if line.startswith("data:")
    ]
    assert events[0] == {"type": "token", "text": "Hello"}
    assert events[1]["type"] == "done"
    assert events[1]["provider_used"] == "groq"
    assert events[1]["fallback"] is True


def test_gateway_courses_proxy(monkeypatch):
    details_payload = {
        "total_courses": 1,
        "courses": [
            {
                "course": "Reseaux",
                "total_chunks": 12,
                "document_count": 1,
                "documents": ["RES_CH02.pdf"],
                "preview": "TCP uses a 3-way handshake.",
            }
        ],
    }

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/courses/details"
        return httpx.Response(200, json=details_payload)

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(gateway_main.httpx, "AsyncClient", mock_client)

    response = TestClient(gateway_main.app).get("/courses/details")
    assert response.status_code == 200
    assert response.json() == details_payload


def test_ui_rag_chat_streams_live_pipeline_and_sources(monkeypatch):
    retrieval_sse = (
        'data: {"type":"step","step":"embedding","status":"active"}\n\n'
        'data: {"type":"step","step":"embedding","status":"completed","embed_ms":14.2,"dimensions":1024}\n\n'
        'data: {"type":"step","step":"qdrant_search","status":"active","course_filter":"Reseaux"}\n\n'
        'data: {"type":"step","step":"qdrant_search","status":"completed","candidates_retrieved":10,"unique_candidates":8,"search_ms":9.5}\n\n'
        'data: {"type":"step","step":"reranking","status":"active","candidates":8,"model":"BAAI/bge-reranker-v2-m3"}\n\n'
        'data: {"type":"step","step":"reranking","status":"completed","total_results":1,"rerank_ms":21.0}\n\n'
        + 'data: '
        + json.dumps({
            "type": "results",
            "query": "Explain TCP handshake",
            "course_filter": "Reseaux",
            "candidates_retrieved": 10,
            "total_results": 1,
            "results": [
                {
                    "text": "TCP establishes connections via SYN, SYN-ACK, ACK.",
                    "file": "RES_CH02.pdf",
                    "page": 4,
                    "course": "Reseaux",
                    "chunk_index": 2,
                    "score": 0.91,
                    "rerank_score": 0.96,
                }
            ],
        })
        + '\n\n'
    )

    llm_sse = (
        'data: {"type":"token","text":"Le protocole TCP "}\n\n'
        'data: {"type":"token","text":"utilise 3 étapes."}\n\n'
        'data: {"type":"done","provider_used":"ollama","model":"qwen2.5:3b","fallback":false,"ttft_ms":15,"total_ms":45}\n\n'
    )

    seen_retrieval_payload = {}
    seen_llm_payload = {}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/search/stream":
            seen_retrieval_payload.update(json.loads(request.content.decode("utf-8")))
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                content=retrieval_sse.encode("utf-8"),
            )
        if request.url.path == "/chat":
            seen_llm_payload.update(json.loads(request.content.decode("utf-8")))
            return httpx.Response(
                200,
                headers={"content-type": "text/event-stream"},
                content=llm_sse.encode("utf-8"),
            )
        raise AssertionError(f"Unexpected request path: {request.url.path}")

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(gateway_main.httpx, "AsyncClient", mock_client)

    response = TestClient(gateway_main.app).post(
        "/ui/rag/chat",
        json={
            "question": "Explain TCP handshake",
            "course": "Reseaux",
            "top_k": 3,
            "provider": "ollama",
            "actionType": "chat",
            "history": [{"role": "user", "content": "Bonjour"}],
            "attachments": [],
            "chat_id": "11111111-1111-4111-8111-111111111111",
            "student_id": "stu-42",
        },
    )

    assert response.status_code == 200
    assert seen_retrieval_payload == {
        "query": "Explain TCP handshake",
        "course": "Reseaux",
        "top_k": 3,
    }
    assert seen_llm_payload["provider"] == "ollama"
    assert "RES_CH02.pdf" in seen_llm_payload["messages"][0]["content"]

    events = [
        json.loads(line[len("data:"):].strip())
        for line in response.text.splitlines()
        if line.startswith("data:")
    ]

    step_pairs = [
        (e["step"], e["status"])
        for e in events
        if e["type"] == "step"
    ]
    assert ("searching_documents", "completed") in step_pairs
    assert ("retrieving_context", "completed") in step_pairs
    assert ("preparing_prompt", "completed") in step_pairs
    assert ("generating_answer", "completed") in step_pairs
    assert ("streaming_response", "completed") in step_pairs
    assert ("displaying_sources", "completed") in step_pairs
    assert ("completed", "completed") in step_pairs

    deltas = [e["text"] for e in events if e["type"] == "delta"]
    assert "".join(deltas) == "Le protocole TCP utilise 3 étapes."

    source_events = [e for e in events if e["type"] == "sources"]
    assert len(source_events) == 1
    assert source_events[0]["sources"][0]["documentTitle"] == "RES_CH02.pdf"
    assert source_events[0]["sources"][0]["courseKey"] == "Reseaux"

    meta_events = [e for e in events if e["type"] == "meta"]
    assert len(meta_events) == 1
    assert meta_events[0]["meta"]["chatId"] == "11111111-1111-4111-8111-111111111111"
    assert meta_events[0]["meta"]["studentId"] == "stu-42"
    assert events[-1] == {"type": "done"}


def test_ui_rag_chat_reports_error_when_retrieval_unavailable(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def mock_client(*args, **kwargs):
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(gateway_main.httpx, "AsyncClient", mock_client)

    response = TestClient(gateway_main.app).post(
        "/ui/rag/chat",
        json={
            "question": "Explain TCP",
            "course": "Reseaux",
            "top_k": 3,
            "provider": "ollama",
            "actionType": "chat",
            "history": [],
            "attachments": [],
            "chat_id": "11111111-1111-4111-8111-111111111111",
            "student_id": None,
        },
    )

    assert response.status_code == 200
    events = [
        json.loads(line[len("data:"):].strip())
        for line in response.text.splitlines()
        if line.startswith("data:")
    ]
    assert any(e["type"] == "step" and e["status"] == "error" for e in events)
    assert any(e["type"] == "error" for e in events)
    assert not any(e["type"] == "delta" for e in events)
