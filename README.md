<div align="center">

<img src="services/ui/public/assets/Porma.png" alt="PORMA" width="360">

# PORMA — Academic AI Assistant

**A course-aware AI assistant that helps students learn from their own academic materials.**

![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-API-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Qdrant](https://img.shields.io/badge/Qdrant-Vector%20Database-DC244C)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

</div>

PORMA is a Retrieval-Augmented Generation (RAG) platform designed around university course materials. Instead of relying only on a language model's general knowledge, it retrieves relevant passages from the selected academic module, reranks them, and supplies them as context to the model. The student can then receive an answer grounded in the available course documents, with source information.

The project combines a React-based student interface with independently deployed services for document ingestion, embeddings, retrieval, request orchestration, and language-model access.

> **Project status:** Academic/research prototype. Its answers depend on the coverage and quality of the indexed documents and should be checked against the original course materials.

---

## Table of contents

- [Features](#features)
- [How it works](#how-it-works)
- [Technology stack](#technology-stack)
- [Project structure](#project-structure)
- [Quick start with Docker](#quick-start-with-docker)
- [Configuration](#configuration)
- [Running the frontend locally](#running-the-frontend-locally)
- [Document ingestion](#document-ingestion)
- [Evaluation and testing](#evaluation-and-testing)
- [Services and ports](#services-and-ports)
- [Current limitations](#current-limitations)
- [Acknowledgements](#acknowledgements)

---

## Features

- **Course-aware question answering:** students can ask questions with a course/module selected so retrieval can be restricted to that course.
- **Grounded retrieval:** semantic search over indexed course chunks, followed by cross-encoder reranking to improve the relevance of the final context.
- **Document ingestion:** upload and process PDF, DOCX, and PPTX course materials through an asynchronous ingestion pipeline.
- **Asynchronous processing:** RabbitMQ queues ingestion jobs; Redis stores job state; failed jobs can be routed to a dead-letter queue.
- **Streaming answers:** the LLM gateway streams generated text using Server-Sent Events (SSE).
- **Multiple model providers:** supports local Ollama and configured cloud providers such as Groq, Gemini, and OpenRouter. The gateway exposes provider status and can use a configured fallback chain.
- **Student interface and authentication:** React interface with student sign-in backed by Supabase configuration and academic-email domain validation.
- **Learning-oriented responses:** the interface supports structured learning artifacts such as quizzes and flashcards in addition to normal chat responses.
- **Evaluation tools:** scripts and stored results for retrieval/RAG evaluation and language-model latency/quality checks.
- **Containerized services:** Docker Compose runs the application services and supporting infrastructure together.

## How it works

PORMA has two connected workflows: **question answering** and **document indexing**. They share the Embedding Service and the Qdrant vector store. The LLM Gateway is used by the question-answering workflow to access the selected language model provider.

### Question-answering workflow

```mermaid
flowchart LR
    UI[Web UI] --> GW[RAG Gateway<br/>Orchestrator]
    GW --> RET[Retrieval Service]
    RET --> EMB[Embedding Service]
    EMB --> Q[(Qdrant<br/>Vector Store)]
    GW --> LLM[LLM Gateway]
    LLM --> PROVIDERS[Ollama, Groq,<br/>Gemini, OpenRouter]
```

1. A student submits a question through the web interface, optionally selecting a course and including conversation history.
2. The RAG Gateway orchestrates the request and calls the Retrieval Service.
3. The Retrieval Service uses the Embedding Service to encode the question with `BAAI/bge-m3` (1024 dimensions by default).
4. It searches Qdrant for relevant chunks, applying a course filter when one is provided, then reranks the candidates with `BAAI/bge-reranker-v2-m3`.
5. The gateway sends the question and retrieved context to the LLM Gateway.
6. The LLM Gateway calls the selected provider and streams the generated answer back to the interface using Server-Sent Events (SSE).

### Document-indexing workflow

```mermaid
flowchart LR
    DOC[PDF, DOCX, PPTX] --> ING[Ingestion API]
    ING --> MQ[RabbitMQ queue]
    ING --> REDIS[(Redis<br/>Job status)]
    MQ --> WORKER[Ingestion Worker<br/>Parsing and chunking]
    WORKER --> EMB[Embedding Service]
    EMB --> Q[(Qdrant<br/>Vector Store)]
```

1. A course document is uploaded through the Ingestion API.
2. The API stores the uploaded file, creates an ingestion job, publishes it to RabbitMQ, and records its status in Redis.
3. The Ingestion Worker consumes the queued job, extracts the document text, and splits it into overlapping token-based chunks.
4. The worker sends the chunks to the Embedding Service. The resulting vectors and their metadata are stored in Qdrant for later retrieval.

**Document parsing:** PDFs are currently processed with PyMuPDF by extracting selectable text. DOCX and PPTX files are processed with Docling. Scanned/image-only PDFs that contain no selectable text are not handled by an OCR fallback in the current parser.

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS |
| UI server / API proxy | Node.js, Express, TypeScript |
| Backend APIs | Python, FastAPI, Pydantic |
| Embeddings | Sentence Transformers, `BAAI/bge-m3` |
| Vector search | Qdrant |
| Reranking | `BAAI/bge-reranker-v2-m3` |
| Document processing | PyMuPDF, Docling, tiktoken |
| Messaging and job state | RabbitMQ, Redis |
| LLM integration | OpenAI-compatible chat API, Ollama, Groq, Gemini, OpenRouter |
| Authentication | Supabase |
| Deployment | Docker, Docker Compose |

## Project structure

```text
PORMA-RAG_System/
├── data/
│   ├── manifest.csv           # Course/document inventory
│   ├── raw/                   # Place course source files here (not committed)
│   └── sample/                # Small sample PDFs
├── docs/
│   ├── diagrams/              # Architecture diagrams
│   └── report/                # Project and service documentation
├── eval/
│   ├── questions.json         # Evaluation questions
│   ├── questions_sample.json  # Sample evaluation set
│   ├── run_evaluation.py      # RAG evaluation runner
│   └── results/               # Evaluation and benchmark outputs
├── services/
│   ├── embedding/             # Text embedding API
│   ├── gateway/               # Main RAG orchestration API
│   ├── ingestion/             # Upload API, parser, worker, Qdrant utilities
│   ├── llm-gateway/            # Provider registry and streaming model API
│   ├── retrieval/             # Qdrant search and reranking API
│   └── ui/                    # React frontend and Express server
├── tests/
│   ├── integration/           # Service integration tests
│   └── unit/                  # Unit and API tests
├── tools/                     # Ingestion, evaluation and benchmark utilities
└── docker-compose.yml          # Multi-service deployment
```

---

## Quick start with Docker

### Requirements

- Git
- Docker Desktop (Windows/macOS) or Docker Engine with the Compose plugin
- Internet access on the first run to download container images and model weights
- Sufficient RAM and disk space for the embedding and reranking models

### 1. Clone the repository

```bash
git clone https://github.com/Ahouari-Mohamed/PORMA-RAG_System.git
cd PORMA-RAG_System
```

### 2. Create the environment file

The Compose file expects a root `.env` file. Create one from your shell:

```bash
# macOS / Linux
touch .env

# Windows PowerShell
New-Item -ItemType File -Path .env -Force
```

Add the configuration required for your setup. For student authentication, configure the Supabase values shown below. Add cloud-provider keys only for providers you intend to use.

```dotenv
# Supabase student authentication
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
# Optional: use only on trusted server-side deployments
# SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
ACADEMIC_EMAIL_DOMAINS=your-university-domain.ac.ma
SESSION_SECRET=replace-with-a-long-random-secret

# Optional cloud LLM provider keys
GROQ_API_KEY=
GEMINI_API_KEY=
OPENROUTER_API_KEY=

# Optional provider/model configuration
OLLAMA_MODEL=qwen2.5:3b
FALLBACK_CHAIN=groq,gemini,openrouter,ollama
```

Keep `.env` private and do not commit API keys or service-role credentials. The Compose file also supports port overrides; see [Services and ports](#services-and-ports).

### 4. Start the application

Start the application and infrastructure services:

```bash
docker compose up --build -d
```

Open the student interface at <http://localhost:3000>.

To follow the logs:

```bash
docker compose ps
docker compose logs -f gateway
docker compose logs -f retrieval
docker compose logs -f ingestion-worker
docker compose logs -f ui
```

Stop the stack:

```bash
docker compose down
```

The named external volumes are retained when the containers are stopped. Do not remove them unless you intend to delete the stored vectors, uploaded documents, or cached model data.

### Optional: run the local Ollama model

The local LLM service is behind the `local-llm` Compose profile. Start the stack with that profile to launch Ollama and pull the configured default model (`qwen2.5:3b`):

```bash
docker compose --profile local-llm up --build -d
```

Ollama is exposed at <http://localhost:11434>. The first model download can take some time. Local inference performance depends on the available CPU, memory, and GPU resources.

## Configuration

The application reads its configuration from environment variables in the root `.env` file. The following are the main settings used by the current services:

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` / `VITE_SUPABASE_URL` | Supabase project URL for student authentication |
| `SUPABASE_ANON_KEY` / `VITE_SUPABASE_ANON_KEY` | Supabase public/anonymous key |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional server-side Supabase key; keep it secret |
| `ACADEMIC_EMAIL_DOMAINS` | Comma-separated allowed academic email domains |
| `SESSION_SECRET` | Secret used to sign student session tokens |
| `GROQ_API_KEY` | Credentials for the Groq provider |
| `GEMINI_API_KEY` | Credentials for the Gemini provider |
| `OPENROUTER_API_KEY` | Credentials for the OpenRouter provider |
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL` | Local Ollama endpoint and model |
| `FALLBACK_CHAIN` | Ordered provider fallback list |
| `EMBED_MODEL` / `EMBED_DIM` | Embedding model and vector dimension (defaults: `BAAI/bge-m3`, `1024`) |
| `CHUNK_TOKENS` / `CHUNK_OVERLAP` | Chunk size and overlap (defaults: `400`, `50`) |
| `QDRANT_COLLECTION` | Qdrant collection used for document chunks |
| `RETRIEVAL_CANDIDATES` | Number of initial retrieval candidates before reranking (default: `30`) |

For the LLM gateway's provider defaults, fallback behavior, streaming format, and circuit-breaker settings, see [`services/llm-gateway/README.md`](services/llm-gateway/README.md).

## Running the frontend locally

The UI is in `services/ui` and uses Node.js. Install dependencies and start the development server:

```bash
cd services/ui
npm install
npm run dev
```

The local development server uses the root `.env` file when present. The UI server starts on port `3000` by default. For a production frontend build:

```bash
npm run build
npm run start
```

When running the UI outside Docker, make sure the backend services are running and that the service URLs/ports in the environment are reachable from your machine.

## Document ingestion

The ingestion service accepts these document extensions:

- `.pdf`
- `.docx`
- `.pptx`

The ingestion API stores uploads and queues processing jobs; the worker handles parsing, chunking, embedding, and vector storage. The parser defaults to **400 tokens per chunk** with **50 tokens of overlap**. Course and source metadata are stored with each chunk so retrieval can filter by course and return source details.

The repository includes a document inventory at [`data/manifest.csv`](data/manifest.csv) and a small sample under `data/sample/`. The `data/raw/` directory is reserved for the course source files and is intentionally not populated with the full private/course corpus in the repository.

## Evaluation and testing

### Run the test suite

From the repository root, install the relevant service development dependencies, then run the tests. For the LLM gateway unit and API tests:

```bash
pip install -r services/llm-gateway/requirements-dev.txt
python -m pytest tests/unit -q
```

Integration tests that use a live model are opt-in. For the local Ollama integration workflow, start Ollama and set the flags in PowerShell:

```powershell
$env:RUN_LLM_INTEGRATION='1'
$env:OLLAMA_BASE_URL='http://localhost:11434/v1'
python -m pytest tests/integration -q
```

The gateway end-to-end test can also be run inside the gateway container when the Docker services are up:

```bash
docker compose exec gateway python -m pytest tests/integration/test_gateway_e2e.py -v -s
```

### Run the RAG evaluation

The repository contains the evaluation runner and question sets in `eval/`. Check the script's available arguments before launching an evaluation:

```bash
python eval/run_evaluation.py --help
```

LLM gateway benchmark and prompt-check utilities are available in `tools/`, including `bench_llm.py`, `plot_llm_bench.py`, and `eval_llm_prompt.py`. Their usage and output files are described in [`docs/report/llm_gateway.md`](docs/report/llm_gateway.md).

## Services and ports

| Component | Default host port | Purpose |
| --- | ---: | --- |
| UI | `3000` | Student web application |
| Main gateway | `8000` | RAG orchestration and chat API |
| Ingestion API | `8001` | Document upload and ingestion jobs |
| Embedding API | `8002` | Text-to-vector conversion |
| Retrieval API | `8003` | Semantic search and reranking |
| LLM gateway | `8004` | Model providers and streaming responses |
| Qdrant | `6333` | Vector database HTTP API |
| RabbitMQ | `5672` | Message broker |
| RabbitMQ management | `15672` | Broker management interface |
| Redis | `6379` | Ingestion job state |
| Ollama (optional) | `11434` | Local language model endpoint |

The host ports for the application services can be overridden through the corresponding `UI_PORT`, `GATEWAY_PORT`, `INGESTION_PORT`, `EMBEDDING_PORT`, `RETRIEVAL_PORT`, `LLM_GATEWAY_PORT`, and `QDRANT_PORT` variables.

## Current limitations

- **OCR is not implemented in the current PDF parser.** It extracts selectable text with PyMuPDF and reports an error when no selectable text is found. Scanned/image-only PDF support requires an OCR extension.
- **Document formats are limited** to PDF, DOCX, and PPTX in the ingestion API.
- **The available knowledge depends on the indexed corpus.** If a course or topic is missing from the uploaded materials, retrieval may not provide relevant evidence.
- **Model output still needs review.** RAG and reranking can improve grounding but do not guarantee that every generated answer is correct or fully cited.
- **Cloud providers require valid credentials and may have usage limits.** Local Ollama avoids a cloud API key but needs sufficient local compute resources.

## Acknowledgements

PORMA builds on the work of the open-source communities and maintainers behind:

- [FastAPI](https://fastapi.tiangolo.com/)
- [React](https://react.dev/) and [Vite](https://vite.dev/)
- [Qdrant](https://qdrant.tech/)
- [Sentence Transformers](https://www.sbert.net/)
- [Docling](https://docling-project.github.io/docling/)
- [PyMuPDF](https://pymupdf.readthedocs.io/)
- [RabbitMQ](https://www.rabbitmq.com/) and [Redis](https://redis.io/)
- [Ollama](https://ollama.com/)
- [Supabase](https://supabase.com/)

---

<div align="center">

**PORMA — Bringing course materials closer to students through retrieval-augmented generation.**

</div>
