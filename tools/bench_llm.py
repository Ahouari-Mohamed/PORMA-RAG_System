"""Benchmark LLM gateway streaming latency at several concurrency levels.

Run from the repository root after starting the gateway. Each provider and
concurrency level is measured three times; the CSV contains medians across runs.
"""

import asyncio
import csv
import json
import os
import statistics
import time
from pathlib import Path
from typing import Any

import httpx


URL = os.getenv("LLM_GATEWAY_URL", "http://localhost:8004/chat")
PROMPT = [
    {
        "role": "user",
        "content": "Explain TCP congestion control in about 120 words.",
    }
]
PROVIDERS = [
    item.strip()
    for item in os.getenv("LLM_BENCH_PROVIDERS", "ollama,groq,gemini").split(",")
    if item.strip()
]
LEVELS = [1, 2, 4, 8]
RUNS = 3
OUTPUT = Path(os.getenv("LLM_BENCH_OUTPUT", "eval/results/llm_bench.csv"))


async def one(client: httpx.AsyncClient, provider: str) -> dict[str, Any]:
    body = {"provider": provider, "messages": PROMPT, "temperature": 0.2}
    started = time.perf_counter()
    ttft: float | None = None
    chars = 0
    error = ""
    provider_used: str | None = None
    fallback = False
    try:
        async with client.stream("POST", URL, json=body) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                event = json.loads(line[5:].strip())
                if event.get("type") == "token":
                    if ttft is None:
                        ttft = time.perf_counter() - started
                    chars += len(event.get("text", ""))
                elif event.get("type") == "error":
                    error = event.get("code", "stream_error")
                elif event.get("type") == "done":
                    provider_used = event.get("provider_used")
                    fallback = bool(event.get("fallback", False))
    except Exception as exc:
        error = type(exc).__name__

    total = time.perf_counter() - started
    if fallback or (provider_used is not None and provider_used != provider):
        error = f"fallback_to_{provider_used or 'unknown'}"
    elif not error and provider_used is None:
        error = "missing_done_event"
    return {
        "ok": int(not error and ttft is not None and provider_used == provider),
        "ttft_s": ttft,
        "total_s": total,
        "chars": chars,
        "error": error,
        "provider_used": provider_used or "",
        "fallback": int(fallback),
    }


async def run(provider: str, concurrency: int) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=180) as client:
        wall_started = time.perf_counter()
        results = await asyncio.gather(*(one(client, provider) for _ in range(concurrency)))
        wall = time.perf_counter() - wall_started

    successful = [item for item in results if item["ok"]]
    return {
        "ok": len(successful),
        "wall_s": wall,
        "avg_ttft_s": statistics.mean(item["ttft_s"] for item in successful) if successful else None,
        "avg_total_s": statistics.mean(item["total_s"] for item in successful) if successful else None,
        "chars_per_s": sum(item["chars"] for item in successful) / wall if wall else 0.0,
        "errors": ";".join(sorted({item["error"] for item in results if item["error"]})),
        "fallbacks": sum(item["fallback"] for item in results),
        "providers_used": ";".join(sorted({item["provider_used"] for item in results if item["provider_used"]})),
    }


def median(values: list[float]) -> float | None:
    present = [value for value in values if value is not None]
    return statistics.median(present) if present else None


async def main() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    columns = [
        "provider",
        "concurrency",
        "runs",
        "median_ok",
        "median_wall_s",
        "median_avg_ttft_s",
        "median_avg_total_s",
        "median_chars_per_s",
        "median_fallbacks",
        "providers_used",
        "errors",
    ]
    with OUTPUT.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=columns)
        writer.writeheader()
        for provider in PROVIDERS:
            for concurrency in LEVELS:
                samples = []
                for run_number in range(1, RUNS + 1):
                    result = await run(provider, concurrency)
                    samples.append(result)
                    print(provider, concurrency, f"run {run_number}/{RUNS}", result)
                row = {
                    "provider": provider,
                    "concurrency": concurrency,
                    "runs": RUNS,
                    "median_ok": median([float(item["ok"]) for item in samples]),
                    "median_wall_s": median([item["wall_s"] for item in samples]),
                    "median_avg_ttft_s": median([item["avg_ttft_s"] for item in samples]),
                    "median_avg_total_s": median([item["avg_total_s"] for item in samples]),
                    "median_chars_per_s": median([item["chars_per_s"] for item in samples]),
                    "median_fallbacks": median([float(item["fallbacks"]) for item in samples]),
                    "providers_used": ";".join(sorted({item["providers_used"] for item in samples if item["providers_used"]})),
                    "errors": ";".join(sorted({item["errors"] for item in samples if item["errors"]})),
                }
                writer.writerow(row)
                stream.flush()
    print(f"Wrote benchmark results to {OUTPUT}")


if __name__ == "__main__":
    asyncio.run(main())
