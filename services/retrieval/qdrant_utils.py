import os
import uuid

from qdrant_client import QdrantClient
from qdrant_client.http import models as qm


# ============================================================
# 1. QDRANT CONFIGURATION
# ============================================================

# Qdrant connection URL.
QDRANT_URL = os.getenv(
    "QDRANT_URL",
    "http://qdrant:6333",
)

# Name of the collection used to store document chunks.
COLLECTION = os.getenv(
    "QDRANT_COLLECTION",
    "studyrag_chunks",
)

# Dimension of the embedding vectors.
# Must match the embedding model configuration.
EMBED_DIM = int(
    os.getenv("EMBED_DIM", "1024")
)


# ============================================================
# 2. DETERMINISTIC POINT ID CONFIGURATION
# ============================================================

# Frozen namespace used to generate UUID v5 identifiers.
#
# IMPORTANT:
# NEVER CHANGE THIS VALUE.
#
# Changing the namespace would generate different point IDs
# for existing documents, potentially creating duplicates
# during subsequent ingestion operations.

_NS = uuid.UUID(
    "6f1b3c2a-9d4e-4a1b-9c2e-8f0a1b2c3d4e"
)


# ============================================================
# 3. QDRANT CLIENT INITIALIZATION
# ============================================================

def get_client() -> QdrantClient:
    """
    Create and return a Qdrant client.

    The client is used by the ingestion worker to communicate
    with the Qdrant vector database.
    """

    return QdrantClient(
        url=QDRANT_URL,
    )


# ============================================================
# 4. COLLECTION INITIALIZATION
# ============================================================

def ensure_collection(client: QdrantClient) -> None:
    """
    Ensure that the Qdrant collection exists.

    If the collection already exists, no changes are made.

    Otherwise, create it with:
        - Vector dimension: EMBED_DIM
        - Similarity metric: Cosine
        - Payload index: course (Keyword)

    The course index allows efficient filtering by course.
    """

    # Retrieve existing collection names.
    existing = {
        collection.name
        for collection in client.get_collections().collections
    }

    # Avoid recreating an existing collection.
    if COLLECTION in existing:
        return

    # Create the vector collection.
    client.create_collection(
        collection_name=COLLECTION,
        vectors_config=qm.VectorParams(
            size=EMBED_DIM,
            distance=qm.Distance.COSINE,
        ),
    )

    # Create an index for course-based filtering.
    client.create_payload_index(
        collection_name=COLLECTION,
        field_name="course",
        field_schema=qm.PayloadSchemaType.KEYWORD,
    )


# ============================================================
# 5. DETERMINISTIC POINT ID GENERATION
# ============================================================

def point_id(
    course: str,
    filename: str,
    chunk_index: int,
) -> str:
    """
    Generate a deterministic UUID v5 for a document chunk.

    The identifier depends on:
        - Course name
        - Original filename
        - Chunk index

    Identical inputs always produce the same ID.

    This allows an existing chunk to be updated instead of
    creating a new point during re-ingestion.
    """

    identifier = f"{course}:{filename}:{chunk_index}"

    return str(
        uuid.uuid5(_NS, identifier)
    )


# ============================================================
# 6. CHUNK STORAGE IN QDRANT
# ============================================================

def upsert_chunks(
    client,
    course,
    filename,
    chunks,
    vectors,
):
    """
    Store document chunks and their embedding vectors in Qdrant.

    Each Qdrant point contains:

        ID:
            Deterministic UUID generated from document metadata.

        Vector:
            Numerical representation of the chunk text.

        Payload:
            course       -> Course/module name
            file         -> Original filename
            chunk_index  -> Position of the chunk
            page         -> Original page number, when available
            text         -> Extracted chunk content

    The function verifies that every chunk has a corresponding
    embedding vector before performing the upsert.
    """

    # Ensure that each chunk has exactly one embedding.
    if len(chunks) != len(vectors):
        raise ValueError(
            "chunks/vectors length mismatch"
        )

    # Build Qdrant points.
    points = [
        qm.PointStruct(
            id=point_id(
                course,
                filename,
                i,
            ),
            vector=vec,
            payload={
                "course": course,
                "file": filename,
                "chunk_index": i,
                "page": chunk.get("page"),
                "text": chunk["text"],
            },
        )
        for i, (chunk, vec) in enumerate(
            zip(chunks, vectors)
        )
    ]

    # Insert new points or update existing points.
    client.upsert(
        collection_name=COLLECTION,
        points=points,
    )
