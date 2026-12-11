
import asyncio
import json
import logging
import math
import os
import time
from collections.abc import AsyncIterator
from typing import Any

from fastapi import FastAPI, Header
from fastapi.responses import StreamingResponse
from openai import AsyncOpenAI, Timeout as OpenAITimeout
from pydantic import BaseModel, ConfigDict, Field

from providers import FALLBACK, PROVIDERS


log = logging.getLogger("llm-gateway")
app = FastAPI(title="llm-gateway")


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider: str = "ollama"
    model: str | None = None
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    messages: list[dict[str, Any]] = Field(min_length=1)


class CircuitBreaker:
    """Temporarily skip a provider after repeated failed requests."""

    def __init__(self, threshold: int = 3, reset_after: float = 60.0) -> None:
        self.threshold = threshold
        self.reset_after = reset_after
        self._failures: dict[str, int] = {}
        self._open_until: dict[str, float] = {}
        self._in_flight: dict[str, int] = {}
        self._lock = asyncio.Lock()

    async def is_open(self, provider: str) -> bool:
        async with self._lock:
            until = self._open_until.get(provider, 0.0)
            if until <= time.monotonic():
                self._open_until.pop(provider, None)
                return False
            return True

    async def record_failure(self, provider: str) -> None:
        async with self._lock:
            failures = self._failures.get(provider, 0) + 1
            if failures >= self.threshold:
                self._failures[provider] = 0
                self._open_until[provider] = time.monotonic() + self.reset_after
                log.warning("provider %s circuit opened", provider)
            else:
                self._failures[provider] = failures

    async def record_success(self, provider: str) -> None:
        async with self._lock:
            self._failures.pop(provider, None)
            self._open_until.pop(provider, None)

    async def enter(self, provider: str) -> None:
        async with self._lock:
            self._in_flight[provider] = self._in_flight.get(provider, 0) + 1

    async def exit(self, provider: str) -> None:
        async with self._lock:
            current = self._in_flight.get(provider, 0)
            if current <= 1:
                self._in_flight.pop(provider, None)
            else:
                self._in_flight[provider] = current - 1

    def snapshot(self, provider: str) -> dict[str, Any]:
        now = time.monotonic()
        until = self._open_until.get(provider, 0.0)
        failures = self._failures.get(provider, 0)
        in_flight = self._in_flight.get(provider, 0)
        if until > now:
            status = "open"
            retry_after_s = max(1, math.ceil(until - now))
        elif failures > 0 or in_flight >= 2:
            status = "degraded"
            retry_after_s = 0
        else:
            status = "healthy"
            retry_after_s = 0
        return {
            "status": status,
            "failures": failures,
            "in_flight": in_flight,
            "retry_after_s": retry_after_s,
        }


circuit_breaker = CircuitBreaker(
    threshold=max(1, int(os.getenv("CIRCUIT_BREAKER_FAILURES", "3"))),
    reset_after=max(1.0, float(os.getenv("CIRCUIT_BREAKER_RESET_SECONDS", "60"))),
)


def _sse(event: dict[str, Any]) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False, separators=(',', ':'))}\n\n"


async def stream_one(
    provider_id: str,
    model: str | None,
    api_key: str | None,
    messages: list[dict[str, Any]],
    temperature: float,
) -> AsyncIterator[str]:
    config = PROVIDERS[provider_id]
    timeout = float(config["timeout"])
    connect_timeout = float(os.getenv("LLM_CONNECT_TIMEOUT_SECONDS", "5.0"))
    async with AsyncOpenAI(
        base_url=str(config["base_url"]),
        api_key=api_key or "ollama",
        timeout=OpenAITimeout(timeout, connect=connect_timeout),
        max_retries=0,
    ) as client:
        response = await client.chat.completions.create(
            model=model or str(config["model"]),
            messages=messages,
            temperature=temperature,
            stream=True,
        )
        async for event in response:
            if not event.choices:
                continue
            token = event.choices[0].delta.content
            if isinstance(token, str) and token:
                yield token


async def chat_events(req: ChatRequest, user_key: str | None) -> AsyncIterator[str]:
    requested_provider = req.provider.strip().lower()
    if requested_provider not in PROVIDERS:
        yield _sse({"type": "error", "code": "invalid_provider", "message": "The requested provider is not supported."})
        return

    chain = [requested_provider]
    chain.extend(provider for provider in FALLBACK if provider != requested_provider)
    # Keep order while removing duplicates and ignore unknown environment entries.
    chain = list(dict.fromkeys(provider for provider in chain if provider in PROVIDERS))
    started_at = time.perf_counter()

    for index, provider_id in enumerate(chain):
        config = PROVIDERS[provider_id]
        is_requested = index == 0
        env_key_name = config["env_key"]
        api_key = user_key if is_requested and user_key else (
            os.getenv(str(env_key_name), "") if env_key_name else ""
        )
        if bool(config["needs_key"]) and not api_key:
            continue
        if await circuit_breaker.is_open(provider_id):
            continue

        first_token = False
        await circuit_breaker.enter(provider_id)
        try:
            async for token in stream_one(
                provider_id,
                req.model if is_requested else None,
                api_key,
                req.messages,
                req.temperature,
            ):
                if not first_token:
                    first_token = True
                    ttft_ms = int((time.perf_counter() - started_at) * 1000)
                yield _sse({"type": "token", "text": token})

            # A provider returning a successful but empty response is treated as failure.
            if not first_token:
                raise RuntimeError("provider returned no content")

            await circuit_breaker.record_success(provider_id)
            yield _sse(
                {
                    "type": "done",
                    "provider_used": provider_id,
                    "model": req.model if is_requested and req.model else config["model"],
                    "fallback": not is_requested,
                    "ttft_ms": ttft_ms,
                    "total_ms": int((time.perf_counter() - started_at) * 1000),
                }
            )
            return
        except Exception as exc:
            # Do not log exception text: SDK/network errors can include request details.
            log.warning("provider %s failed (%s)", provider_id, type(exc).__name__)
            await circuit_breaker.record_failure(provider_id)
            if first_token:
                yield _sse(
                    {
                        "type": "error",
                        "code": "stream_interrupted",
                        "message": f"{provider_id} stopped during the answer.",
                    }
                )
                return
        finally:
            await circuit_breaker.exit(provider_id)

    yield _sse(
        {
            "type": "error",
            "code": "all_providers_failed",
            "message": "No available provider could answer. Check provider keys and connectivity.",
        }
    )


@app.post("/chat")
async def chat(
    req: ChatRequest,
    x_api_key: str | None = Header(default=None, alias="X-Api-Key"),
) -> StreamingResponse:
    return StreamingResponse(
        chat_events(req, x_api_key),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/providers")
def providers() -> dict[str, list[dict[str, Any]]]:
    items: list[dict[str, Any]] = []
    for provider_id, config in PROVIDERS.items():
        env_key = config["env_key"]
        configured = (not bool(config["needs_key"])) or bool(os.getenv(str(env_key), ""))
        cb = circuit_breaker.snapshot(provider_id)
        items.append(
            {
                "id": provider_id,
                "default_model": config["model"],
                "needs_key": config["needs_key"],
                "configured": configured,
                **cb,
            }
        )
    return {"providers": items}


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "llm-gateway"}
