# LLM gateway and model evaluation

The LLM gateway is the StudyRAG boundary to language models. It accepts a provider, optional model override, temperature, and conversation messages at `POST /chat`. The response uses Server-Sent Events (SSE): token events carry generated text, followed by a completion event with the provider and model used, fallback status, time to first token (TTFT), and total elapsed time. `GET /providers` lets the UI present the configured choices, while `/health` supports service checks.

All configured providers expose an OpenAI-compatible chat API, so one asynchronous client handles Ollama, Groq, Gemini and OpenRouter. The registry keeps each provider's endpoint, model, key requirement, and timeout in one place. Model names are configurable because provider catalogs can change. Ollama defaults to `qwen2.5:3b`; cloud providers use server-side environment keys when no per-request key is provided.

The gateway first tries the provider selected by the user. If it fails before sending a token, the service walks the configured fallback chain and skips cloud providers without a server key. It never changes providers after answer text has begun; a mid-stream failure produces a `stream_interrupted` event so the caller cannot mistake a partial answer for a complete one. Three consecutive failures open a provider circuit for 60 seconds by default. Caller-supplied API keys are used only for the selected request and are not logged or stored. Log entries include provider names and exception classes, not exception content, which could contain request details.

## Local Ollama benchmark

The benchmark sent the same short TCP congestion-control prompt through the gateway at concurrency 1, 2, 4, and 8. Each level ran three times; the table reports medians across runs. All 45 chat requests completed successfully.

| Concurrent requests | Median TTFT (s) | Median mean total time (s) | Median output throughput (chars/s) |
| ---: | ---: | ---: | ---: |
| 1 | 0.285 | 1.439 | 685.5 |
| 2 | 0.843 | 1.940 | 727.1 |
| 4 | 2.116 | 3.281 | 762.7 |
| 8 | 4.337 | 5.499 | 788.8 |

![Median gateway latency and throughput by concurrency](../../eval/results/llm_bench.png)

On this machine, increasing concurrency from one to eight raised median TTFT by about 15 times and mean completion time by about 3.8 times. Aggregate character throughput increased modestly, from about 686 to 789 chars/s, while individual users waited longer for the first token. This is consistent with local inference becoming queue-bound under load. These measurements describe this machine and prompt only; they should not be treated as general hardware performance figures. The raw results are in `eval/results/llm_bench.csv`.

## Limits and remaining evaluation

Local Ollama keeps prompts on the machine and can work without a cloud account, but its response time depends on available CPU/GPU resources. Cloud providers move inference off-device, which can improve local responsiveness, but StudyRAG sends the conversation content to the selected provider and depends on that provider's service, key, and quota. The gateway reports the provider actually used so a fallback is visible to the caller.

The prompt spot-check used one shared system instruction and three cases per model: a French question with a French context, a question whose requested year was absent from the context, and a grounded selective-repeat question. Each model answered the French question in French and abstained on the missing year. Gemma cited both supported answers; Qwen 2.5 3B and Llama 3.2 3B cited the grounded English answer but omitted the citation in French.

| Model | Same language as question | Citations on supported answers | Abstained on unsupported year |
| --- | --- | ---: | --- |
| Qwen 2.5 3B | Yes (1/1) | 1/2 | Yes |
| Llama 3.2 3B | Yes (1/1) | 1/2 | Yes |
| Gemma 3 4B | Yes (1/1) | 2/2 | Yes |

These are small-sample prompt checks, not a broad quality benchmark. The raw answers and response times are recorded in `eval/results/model_quality.csv`; the manual summary is in `eval/results/model_quality_summary.csv`. Qwen remains the configured default to match the shared project contract and the selected deployment model. Gemma showed the strongest citation compliance in this spot-check, so the leader should consider it if a larger prompt set confirms that result.

The live integration check exercised `qwen2.5:3b` through the gateway and exercised fallback to that model after a simulated pre-token Groq failure. No cloud request was made. Cloud-provider latency, cost, real credential rejection, and live cloud fallback still require valid Groq and Gemini keys. The benchmark currently supports conclusions about local concurrency only. Small-model answers can still omit citations or state unsupported facts; downstream UI and evaluation should retain retrieved source references and judge answer grounding explicitly.
