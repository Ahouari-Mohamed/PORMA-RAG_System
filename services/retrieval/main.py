
import json
import os
import time

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from qdrant_client import QdrantClient
from qdrant_client.http import models as qm
from sentence_transformers import CrossEncoder
from starlette.concurrency import run_in_threadpool


# ============================================================
# 1. APPLICATION INITIALIZATION
# ============================================================

app = FastAPI(
    title="PORMA Retrieval Service",
)


# ============================================================
# 2. CONFIGURATION
# ============================================================

EMBEDDING_URL = os.getenv(
    "EMBEDDING_URL",
    "http://embedding:8000"
).rstrip("/")

QDRANT_URL = os.getenv(
    "QDRANT_URL",
    "http://qdrant:6333"
)

COLLECTION = os.getenv(
    "QDRANT_COLLECTION",
    "PORMA_chunks"
)

EMBED_DIM = int(os.getenv("EMBED_DIM", "1024"))

# Retrieve 30 candidates instead of 10.
RETRIEVAL_CANDIDATES = int(
    os.getenv("RETRIEVAL_CANDIDATES", "30")
)

# Minimum number of words required in a chunk.
MIN_CHUNK_WORDS = int(
    os.getenv("MIN_CHUNK_WORDS", "5")
)

# Multilingual reranker model.
RERANKER_MODEL = os.getenv(
    "RERANKER_MODEL",
    "BAAI/bge-reranker-v2-m3"
)

# Maximum sequence length processed by the reranker.
RERANKER_MAX_LENGTH = int(
    os.getenv("RERANKER_MAX_LENGTH", "512")
)


# ============================================================
# 3. CLIENT INITIALIZATION
# ============================================================

qdrant = QdrantClient(url=QDRANT_URL)

embedding_client = httpx.Client(timeout=60)

# Loaded only when the first search request arrives.
# This avoids loading the model unnecessarily at startup.
reranker = None


def get_reranker():
    """
    Load the reranker once and reuse it for subsequent requests.

    CPU is explicitly selected because the current development
    machine does not have a dedicated GPU.
    """

    global reranker

    if reranker is None:
        reranker = CrossEncoder(
            RERANKER_MODEL,
            max_length=RERANKER_MAX_LENGTH,
            device="cpu",
            automodel_args={
                "low_cpu_mem_usage": False
            },
        )

    return reranker


# ============================================================
# 4. API DATA MODELS
# ============================================================

class SearchRequest(BaseModel):
    """
    Parameters accepted by the /search endpoint.

    top_k represents the number of final chunks returned
    after reranking, not the number initially retrieved.
    """

    query: str = Field(min_length=1)
    course: str | None = None
    top_k: int = Field(default=3, ge=1, le=10)


class SearchResult(BaseModel):
    """
    Retrieved chunk with source information and relevance scores.

    score:
        Original Qdrant similarity score.

    rerank_score:
        Score assigned by the cross-encoder reranker.
    """

    text: str
    file: str
    page: int | None
    course: str
    chunk_index: int
    score: float
    rerank_score: float


# ============================================================
# 5. HEALTH AND READINESS ENDPOINTS
# ============================================================

@app.get("/health")
def health():
    """
    Basic health check.
    """

    return {
        "status": "ok",
        "service": "retrieval",
    }


@app.get("/ready")
def ready():
    """
    Verify that the Qdrant collection is accessible.
    """

    try:
        qdrant.get_collection(collection_name=COLLECTION)

        return {
            "status": "ready",
            "collection": COLLECTION,
        }

    except Exception as e:
        raise HTTPException(
            status_code=503,
            detail=f"Qdrant not ready: {e}",
        )


# ============================================================
# 6. DOCUMENT RETRIEVAL AND RERANKING
# ============================================================

def _sse_event(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


def _embed_query(query: str) -> tuple[list[float], float]:
    started = time.perf_counter()
    response = embedding_client.post(
        f"{EMBEDDING_URL}/embed",
        json={"texts": [query]},
    )
    response.raise_for_status()
    data = response.json()
    embeddings = data.get("embeddings")

    if not embeddings or not embeddings[0]:
        raise ValueError("Embedding service returned no vector")

    query_vector = embeddings[0]
    if len(query_vector) != EMBED_DIM:
        raise ValueError(
            f"Expected {EMBED_DIM} dimensions, received {len(query_vector)}"
        )

    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
    return query_vector, elapsed_ms


def _search_qdrant_candidates(
    query_vector: list[float],
    course: str | None,
) -> tuple[list, list[dict], float]:
    started = time.perf_counter()

    query_filter = None
    if course and course.strip():
        query_filter = qm.Filter(
            must=[
                qm.FieldCondition(
                    key="course",
                    match=qm.MatchValue(value=course.strip()),
                )
            ]
        )

    hits = qdrant.search(
        collection_name=COLLECTION,
        query_vector=query_vector,
        query_filter=query_filter,
        limit=RETRIEVAL_CANDIDATES,
        with_payload=True,
    )

    candidates = []
    seen_chunks = set()

    for hit in hits:
        payload = hit.payload or {}
        chunk_text = payload.get("text", "")

        if not isinstance(chunk_text, str):
            continue
        if len(chunk_text.split()) < MIN_CHUNK_WORDS:
            continue

        normalized_text = " ".join(chunk_text.lower().split())
        if normalized_text in seen_chunks:
            continue

        seen_chunks.add(normalized_text)
        candidates.append({
            "text": chunk_text,
            "file": payload.get("file", ""),
            "page": payload.get("page"),
            "course": payload.get("course", ""),
            "chunk_index": payload.get("chunk_index", -1),
            "score": float(hit.score),
        })

    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
    return hits, candidates, elapsed_ms


def _rerank_candidates(
    query: str,
    candidates: list[dict],
    top_k: int,
) -> tuple[list[SearchResult], float]:
    started = time.perf_counter()
    model = get_reranker()
    pairs = [[query, candidate["text"]] for candidate in candidates]
    rerank_scores = model.predict(pairs, show_progress_bar=False)

    for candidate, rerank_score in zip(candidates, rerank_scores):
        candidate["rerank_score"] = float(rerank_score)

    candidates.sort(key=lambda item: item["rerank_score"], reverse=True)
    selected_candidates = candidates[:top_k]
    results = [SearchResult(**candidate) for candidate in selected_candidates]
    elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
    return results, elapsed_ms


@app.post("/search")
def search(req: SearchRequest):
    """
    Retrieves candidate chunks and reranks them by relevance.
    """
    query = req.query.strip()
    if not query:
        raise HTTPException(status_code=400, detail="Query cannot be empty")

    try:
        query_vector, _ = _embed_query(query)
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Embedding service error: {e}")

    try:
        hits, candidates, _ = _search_qdrant_candidates(query_vector, req.course)
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Qdrant search error: {e}")

    if not hits or not candidates:
        return {
            "query": query,
            "course_filter": req.course,
            "candidates_retrieved": len(hits),
            "total_results": 0,
            "results": [],
        }

    try:
        results, _ = _rerank_candidates(query, candidates, req.top_k)
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Reranker error: {e}")

    return {
        "query": query,
        "course_filter": req.course,
        "candidates_retrieved": len(hits),
        "total_results": len(results),
        "results": results,
    }


@app.post("/search/stream")
async def search_stream(req: SearchRequest):
    """
    Stream live retrieval progress (embedding -> Qdrant search -> CrossEncoder rerank)
    and return the ranked results via SSE.
    """
    query = req.query.strip()
    if not query:
        raise HTTPException(status_code=400, detail="Query cannot be empty")

    async def event_stream():
        total_start = time.perf_counter()

        yield _sse_event({
            "type": "step",
            "step": "embedding",
            "status": "active",
            "detail": "Vectorisation de la question via le service d'embedding",
        })

        try:
            query_vector, embed_ms = await run_in_threadpool(_embed_query, query)
        except Exception as e:
            msg = f"Embedding service error: {e}"
            yield _sse_event({"type": "step", "step": "embedding", "status": "error", "detail": msg})
            yield _sse_event({"type": "error", "message": msg})
            return

        yield _sse_event({
            "type": "step",
            "step": "embedding",
            "status": "completed",
            "embed_ms": embed_ms,
            "dimensions": len(query_vector),
        })

        yield _sse_event({
            "type": "step",
            "step": "qdrant_search",
            "status": "active",
            "course_filter": req.course,
        })

        try:
            hits, candidates, search_ms = await run_in_threadpool(
                _search_qdrant_candidates, query_vector, req.course
            )
        except Exception as e:
            msg = f"Qdrant search error: {e}"
            yield _sse_event({"type": "step", "step": "qdrant_search", "status": "error", "detail": msg})
            yield _sse_event({"type": "error", "message": msg})
            return

        yield _sse_event({
            "type": "step",
            "step": "qdrant_search",
            "status": "completed",
            "candidates_retrieved": len(hits),
            "unique_candidates": len(candidates),
            "search_ms": search_ms,
        })

        if not hits or not candidates:
            total_ms = round((time.perf_counter() - total_start) * 1000, 2)
            yield _sse_event({
                "type": "results",
                "query": query,
                "course_filter": req.course,
                "candidates_retrieved": len(hits),
                "total_results": 0,
                "results": [],
                "timings": {
                    "embed_ms": embed_ms,
                    "search_ms": search_ms,
                    "rerank_ms": 0.0,
                    "total_ms": total_ms,
                },
            })
            return

        yield _sse_event({
            "type": "step",
            "step": "reranking",
            "status": "active",
            "candidates": len(candidates),
            "model": RERANKER_MODEL,
        })

        try:
            results, rerank_ms = await run_in_threadpool(
                _rerank_candidates, query, candidates, req.top_k
            )
        except Exception as e:
            msg = f"Reranker error: {e}"
            yield _sse_event({"type": "step", "step": "reranking", "status": "error", "detail": msg})
            yield _sse_event({"type": "error", "message": msg})
            return

        yield _sse_event({
            "type": "step",
            "step": "reranking",
            "status": "completed",
            "total_results": len(results),
            "rerank_ms": rerank_ms,
        })

        total_ms = round((time.perf_counter() - total_start) * 1000, 2)
        yield _sse_event({
            "type": "results",
            "query": query,
            "course_filter": req.course,
            "candidates_retrieved": len(hits),
            "total_results": len(results),
            "results": [r.model_dump() for r in results],
            "timings": {
                "embed_ms": embed_ms,
                "search_ms": search_ms,
                "rerank_ms": rerank_ms,
                "total_ms": total_ms,
            },
        })

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


# ============================================================
# 7. AVAILABLE COURSES ENDPOINTS
# ============================================================

@app.get("/courses")
def courses():
    """
    Retrieves all unique course names stored in Qdrant.
    """

    unique_courses = set()
    offset = None

    try:
        while True:

            points, next_offset = qdrant.scroll(
                collection_name=COLLECTION,
                limit=512,
                offset=offset,
                with_payload=["course"],
                with_vectors=False,
            )

            for point in points:

                payload = point.payload or {}
                course = payload.get("course")

                if course:
                    unique_courses.add(course)

            if next_offset is None:
                break

            offset = next_offset

    except Exception as e:
        raise HTTPException(
            status_code=503,
            detail=f"Qdrant error: {e}",
        )

    return {
        "total_courses": len(unique_courses),
        "courses": sorted(unique_courses),
    }


@app.get("/courses/details")
def courses_details():
    """
    Retrieves live Qdrant statistics, indexed files, and sample excerpts per course key.
    """
    by_course: dict[str, dict] = {}
    offset = None

    try:
        while True:
            points, next_offset = qdrant.scroll(
                collection_name=COLLECTION,
                limit=512,
                offset=offset,
                with_payload=["course", "file", "chunk_index", "text"],
                with_vectors=False,
            )

            for point in points:
                payload = point.payload or {}
                course = payload.get("course")
                if not course:
                    continue

                entry = by_course.setdefault(
                    course,
                    {
                        "course": course,
                        "total_chunks": 0,
                        "documents": set(),
                        "preview": "",
                        "preview_chunk_index": None,
                    },
                )
                entry["total_chunks"] += 1
                filename = payload.get("file")
                if filename:
                    entry["documents"].add(filename)

                text = payload.get("text")
                chunk_idx = payload.get("chunk_index")
                if isinstance(text, str) and len(text.split()) >= MIN_CHUNK_WORDS:
                    prev_idx = entry["preview_chunk_index"]
                    if not entry["preview"] or (
                        isinstance(chunk_idx, int)
                        and (prev_idx is None or chunk_idx < prev_idx)
                    ):
                        entry["preview"] = " ".join(text.split())[:320]
                        entry["preview_chunk_index"] = chunk_idx if isinstance(chunk_idx, int) else 0

            if next_offset is None:
                break

            offset = next_offset

    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Qdrant error: {e}")

    items = []
    for course_key in sorted(by_course):
        data = by_course[course_key]
        docs = sorted(data["documents"])
        items.append({
            "course": course_key,
            "total_chunks": data["total_chunks"],
            "document_count": len(docs),
            "documents": docs,
            "preview": data["preview"],
        })

    return {
        "total_courses": len(items),
        "courses": items,
    }


@app.get("/courses/{course}")
def course_detail(course: str):
    """
    Retrieves indexed documents and representative Qdrant excerpts for one course key.
    """
    course_key = course.strip()
    if not course_key:
        raise HTTPException(status_code=400, detail="Course key is required")

    docs_map: dict[str, dict] = {}
    excerpts_by_file: dict[str, dict] = {}
    total_chunks = 0
    offset = None

    scroll_filter = qm.Filter(
        must=[
            qm.FieldCondition(
                key="course",
                match=qm.MatchValue(value=course_key),
            )
        ]
    )

    try:
        while True:
            points, next_offset = qdrant.scroll(
                collection_name=COLLECTION,
                scroll_filter=scroll_filter,
                limit=512,
                offset=offset,
                with_payload=["file", "page", "chunk_index", "text"],
                with_vectors=False,
            )

            for point in points:
                payload = point.payload or {}
                total_chunks += 1
                filename = str(payload.get("file") or "Document")
                page = payload.get("page")
                chunk_index = payload.get("chunk_index", 0)
                text = payload.get("text")

                doc_entry = docs_map.setdefault(
                    filename,
                    {"file": filename, "chunk_count": 0, "pages": set()},
                )
                doc_entry["chunk_count"] += 1
                if isinstance(page, int):
                    doc_entry["pages"].add(page)

                if isinstance(text, str) and len(text.split()) >= MIN_CHUNK_WORDS:
                    cleaned = " ".join(text.split())[:360]
                    existing = excerpts_by_file.get(filename)
                    if existing is None or (
                        isinstance(chunk_index, int)
                        and chunk_index < existing.get("chunk_index", 999999)
                    ):
                        excerpts_by_file[filename] = {
                            "file": filename,
                            "page": page,
                            "chunk_index": chunk_index if isinstance(chunk_index, int) else 0,
                            "text": cleaned,
                        }

            if next_offset is None:
                break

            offset = next_offset

    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Qdrant error: {e}")

    documents = [
        {
            "file": docs_map[fname]["file"],
            "chunk_count": docs_map[fname]["chunk_count"],
            "pages": sorted(docs_map[fname]["pages"]),
        }
        for fname in sorted(docs_map)
    ]

    excerpts = [
        excerpts_by_file[fname]
        for fname in sorted(excerpts_by_file)[:6]
    ]

    return {
        "course": course_key,
        "total_chunks": total_chunks,
        "document_count": len(documents),
        "documents": documents,
        "excerpts": excerpts,
    }
