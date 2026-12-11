
import os

import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from qdrant_client import QdrantClient
from qdrant_client.http import models as qm
from sentence_transformers import CrossEncoder


# ============================================================
# 1. APPLICATION INITIALIZATION
# ============================================================

app = FastAPI(
    title="StudyRAG Retrieval Service",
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
    "studyrag_chunks"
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
    top_k: int = Field(default=3, ge=1, le=5)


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

@app.post("/search")
def search(req: SearchRequest):
    """
    Retrieves candidate chunks and reranks them by relevance.

    Pipeline:
        1. Validate the query.
        2. Generate the query embedding.
        3. Apply the optional course filter.
        4. Retrieve the initial candidates from Qdrant.
        5. Rerank candidates using a cross-encoder.
        6. Return the best top_k chunks.
    """

    # --------------------------------------------------------
    # Step 1: Validate the query
    # --------------------------------------------------------

    query = req.query.strip()

    if not query:
        raise HTTPException(
            status_code=400,
            detail="Query cannot be empty",
        )

    # --------------------------------------------------------
    # Step 2: Generate the query embedding
    # --------------------------------------------------------

    try:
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
                f"Expected {EMBED_DIM} dimensions, "
                f"received {len(query_vector)}"
            )

    except Exception as e:
        raise HTTPException(
            status_code=503,
            detail=f"Embedding service error: {e}",
        )

    # --------------------------------------------------------
    # Step 3: Build the optional course filter
    # --------------------------------------------------------

    query_filter = None

    if req.course and req.course.strip():
        query_filter = qm.Filter(
            must=[
                qm.FieldCondition(
                    key="course",
                    match=qm.MatchValue(
                        value=req.course.strip()
                    ),
                )
            ]
        )

    # --------------------------------------------------------
    # Step 4: Retrieve candidate chunks from Qdrant
    # --------------------------------------------------------
    # We retrieve more chunks than we intend to return.
    # The reranker will decide which candidates are most relevant.

    try:
        hits = qdrant.search(
            collection_name=COLLECTION,
            query_vector=query_vector,
            query_filter=query_filter,
            limit=RETRIEVAL_CANDIDATES,
            with_payload=True,
        )

    except Exception as e:
        raise HTTPException(
            status_code=503,
            detail=f"Qdrant search error: {e}",
        )

    if not hits:
        return {
            "query": query,
            "course_filter": req.course,
            "candidates_retrieved": 0,
            "total_results": 0,
            "results": [],
        }

    # --------------------------------------------------------
    # Step 5: Prepare candidates for reranking
    # --------------------------------------------------------

    candidates = []

    # Track normalized text to avoid exact duplicates.
    seen_chunks = set()

    for hit in hits:
        payload = hit.payload or {}
        chunk_text = payload.get("text", "")

        # Ignore empty chunks and chunks below the
        # minimum word count (5 words by default).
        if not isinstance(chunk_text, str):
            continue

        if len(chunk_text.split()) < MIN_CHUNK_WORDS:
            continue

        # Normalize text before checking duplicates.
        normalized_text = " ".join(
            chunk_text.lower().split()
        )

        # Skip exact duplicate chunks.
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

    if not candidates:
        return {
            "query": query,
            "course_filter": req.course,
            "candidates_retrieved": len(hits),
            "total_results": 0,
            "results": [],
        }

    # --------------------------------------------------------
    # Step 6: Rerank candidates
    # --------------------------------------------------------
    # The cross-encoder evaluates each question/chunk pair.
    # Unlike vector similarity, it considers both texts together.

    try:
        model = get_reranker()

        pairs = [
            [query, candidate["text"]]
            for candidate in candidates
        ]

        rerank_scores = model.predict(
            pairs,
            show_progress_bar=False,
        )

        for candidate, rerank_score in zip(
            candidates,
            rerank_scores,
        ):
            candidate["rerank_score"] = float(rerank_score)

        # Highest reranker score first.
        candidates.sort(
            key=lambda item: item["rerank_score"],
            reverse=True,
        )

    except Exception as e:
        raise HTTPException(
            status_code=503,
            detail=f"Reranker error: {e}",
        )

    # --------------------------------------------------------
    # Step 7: Select the best final chunks
    # --------------------------------------------------------

    selected_candidates = candidates[:req.top_k]

    results = [
        SearchResult(**candidate)
        for candidate in selected_candidates
    ]

    # --------------------------------------------------------
    # Step 8: Return the final response
    # --------------------------------------------------------

    return {
        "query": query,
        "course_filter": req.course,
        "candidates_retrieved": len(hits),
        "total_results": len(results),
        "results": results,
    }


# ============================================================
# 7. AVAILABLE COURSES ENDPOINT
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
