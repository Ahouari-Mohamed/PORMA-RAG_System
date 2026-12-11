# LLM gateway

This service is the only StudyRAG component that calls language models. The other services call `POST /chat` and receive a Server-Sent Events (SSE) stream. The container listens on port `8000`; the project Compose setup exposes it at `http://localhost:8004`.

## Providers and models

`GET /providers` lists the five configured providers, their default model, and whether a key is required. Model names can change or be retired by their providers. The configured defaults are:

| Provider | Default model | Key |
| --- | --- | --- |
| Ollama | `qwen2.5:3b` | No |
| Groq | `openai/gpt-oss-20b` | `GROQ_API_KEY` |
| Gemini | `gemini-2.5-flash` | `GEMINI_API_KEY` |
| OpenRouter | `openrouter/free` | `OPENROUTER_API_KEY` |

Ollama uses `OLLAMA_BASE_URL` (default `http://ollama:11434/v1`) and `OLLAMA_MODEL`. Cloud model overrides are `GROQ_MODEL`, `GEMINI_MODEL` and `OPENROUTER_MODEL`. Create keys in the respective provider consoles (GroqCloud, Google AI Studio and OpenRouter), then place them in the untracked local `.env` file. Never commit keys. A caller may provide a key for the selected provider in the `X-Api-Key` header; it is used for that request only and is not logged or persisted.

## API

`GET /health` returns `{"status":"ok","service":"llm-gateway"}`.

`GET /providers` returns `{"providers":[{"id":"ollama","default_model":"qwen2.5:3b","needs_key":false}, ...]}`.

`POST /chat` accepts JSON:

```json
{
  "provider": "ollama",
  "model": null,
  "temperature": 0.2,
  "messages": [{"role": "user", "content": "Explain TCP slow start."}]
}
```

The response is `text/event-stream`, with one JSON object in each `data:` event:

```text
data: {"type":"token","text":"TCP "}

data: {"type":"done","provider_used":"ollama","model":"qwen2.5:3b","fallback":false,"ttft_ms":310,"total_ms":1800}

```

`done` reports the provider and model used, whether fallback occurred, time to first token (TTFT), and total elapsed milliseconds. If the requested provider fails before sending content, the gateway tries configured fallback providers in order. `FALLBACK_CHAIN` defaults to `groq,gemini,ollama`; unknown IDs and duplicates are ignored. Fallback providers need server-side keys in `.env` (Ollama needs none). The selected provider is tried first with the caller's key when supplied, otherwise its server key.

After three consecutive failures, a provider's circuit opens for 60 seconds and the gateway skips it. Configure this with `CIRCUIT_BREAKER_FAILURES` and `CIRCUIT_BREAKER_RESET_SECONDS`.

## Stream errors

| Code | Meaning |
| --- | --- |
| `invalid_provider` | The requested provider ID is not in the registry. |
| `all_providers_failed` | No configured provider with an available key could start and complete a response. |
| `stream_interrupted` | The selected provider failed after sending at least one token; the gateway ends the stream and does not splice in a different model's answer. |

Malformed requests (including invalid temperature or missing messages) receive the normal FastAPI `422` JSON validation response before an SSE stream starts. The service logs provider IDs and exception class names only, never exception contents or API keys.

## Verification

Install development dependencies with `pip install -r services/llm-gateway/requirements-dev.txt`, then run the no-network unit and API checks with `python -m pytest tests/unit -q` from the repository root. The live Ollama integration checks are skipped by default. Start Ollama with `docker compose --profile local-llm up -d ollama ollama-init`; after `qwen2.5:3b` is available, enable the checks in PowerShell with `$env:RUN_LLM_INTEGRATION='1'; $env:OLLAMA_BASE_URL='http://localhost:11434/v1'` and run `python -m pytest tests/integration -q`. The fallback integration check simulates a pre-token Groq failure, then sends the fallback request to the real local Ollama model; it does not make a cloud request.

For the streaming benchmark, start the gateway and run `python tools/bench_llm.py` from the repository root. Set `LLM_BENCH_PROVIDERS` to the provider IDs you want to measure. Results are written to `eval/results/llm_bench.csv`; run with working server-side keys for cloud measurements.

To regenerate the benchmark chart from the CSV, install development dependencies and run `python tools/plot_llm_bench.py`. It writes `eval/results/llm_bench.png` for the report.

To compare the three small local models on language matching, source citations, and abstention, run `python tools/eval_llm_prompt.py` from the repository root with Ollama available. The script saves all prompts' raw answers and elapsed time to `eval/results/model_quality.csv`.

The Member 3 report section, including the benchmark graph, is in `docs/report/llm_gateway.md`.
