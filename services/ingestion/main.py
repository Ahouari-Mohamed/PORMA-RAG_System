import base64
import json
import os
import uuid
from pathlib import Path

import fitz
import pika
import redis
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel


# ============================================================
# 1. APPLICATION CONFIGURATION
# ============================================================

app = FastAPI(
    title="PORMA Ingestion Service",
)

# Read service connection settings from environment variables.
RABBITMQ_URL = os.getenv("RABBITMQ_URL")
REDIS_URL = os.getenv("REDIS_URL")

# Directory where uploaded documents are temporarily stored.
UPLOAD_DIR = Path(
    os.getenv("UPLOAD_DIR", "/data/uploads")
)

# RabbitMQ queue configuration.
QUEUE = "ingest_jobs"
DLQ = "ingest_jobs_dlq"

# Supported document formats.
ALLOWED_EXT = {
    ".pdf",
    ".pptx",
    ".docx",
}


# ============================================================
# 2. INITIALIZATION
# ============================================================

# Create the upload directory if it does not already exist.
UPLOAD_DIR.mkdir(
    parents=True,
    exist_ok=True,
)

# Initialize the Redis client.
# decode_responses=True allows Redis values to be returned as strings.
r = redis.from_url(
    REDIS_URL,
    decode_responses=True,
)


# ============================================================
# 3. RABBITMQ JOB PUBLISHING
# ============================================================

def _publish(msg: dict) -> None:
    """
    Publish an ingestion job to RabbitMQ.

    The main queue is configured with a Dead Letter Queue (DLQ).
    Messages rejected without requeueing are automatically sent
    to the DLQ.

    Persistent messages are used so that RabbitMQ can retain them
    when the broker restarts.
    """

    # Establish a connection to RabbitMQ.
    params = pika.URLParameters(RABBITMQ_URL)
    conn = pika.BlockingConnection(params)
    ch = conn.channel()

    # Declare the Dead Letter Queue first.
    ch.queue_declare(
        queue=DLQ,
        durable=True,
    )

    # Declare the main ingestion queue.
    # Failed messages can be redirected to the DLQ.
    ch.queue_declare(
        queue=QUEUE,
        durable=True,
        arguments={
            "x-dead-letter-exchange": "",
            "x-dead-letter-routing-key": DLQ,
        },
    )

    # Publish the job message to the main queue.
    ch.basic_publish(
        exchange="",
        routing_key=QUEUE,
        body=json.dumps(msg),
        properties=pika.BasicProperties(
            delivery_mode=2,  # Persistent message
        ),
    )

    conn.close()


# ============================================================
# 4. HEALTH CHECK ENDPOINT
# ============================================================

@app.get("/health")
def health():
    """
    Check whether the ingestion API is responding.
    """

    return {
        "status": "ok",
        "service": "ingestion",
    }


# ============================================================
# 5. DOCUMENT INGESTION ENDPOINT
# ============================================================

@app.post("/ingest")
async def ingest(
    file: UploadFile = File(...),
    course: str = Form(...),
):
    """
    Receive a document and schedule an ingestion job.

    Workflow:
        1. Validate the document extension.
        2. Validate the course name.
        3. Generate a unique job ID.
        4. Save the uploaded document.
        5. Register the job in Redis.
        6. Publish the job to RabbitMQ.

    The actual document processing is handled asynchronously
    by the ingestion worker.
    """

    # --------------------------------------------------------
    # Validate the uploaded document
    # --------------------------------------------------------

    ext = Path(file.filename).suffix.lower()

    if ext not in ALLOWED_EXT:
        raise HTTPException(
            status_code=415,
            detail=f"unsupported file type: {ext}",
        )

    if not course.strip():
        raise HTTPException(
            status_code=400,
            detail="course is required",
        )

    # --------------------------------------------------------
    # Generate a unique job ID and save the document
    # --------------------------------------------------------

    job_id = str(uuid.uuid4())

    dest = UPLOAD_DIR / f"{job_id}{ext}"

    contents = await file.read()

    if not contents:
        raise HTTPException(
            status_code=400,
            detail="empty file",
        )

    dest.write_bytes(contents)

    # --------------------------------------------------------
    # Register the job status in Redis
    # --------------------------------------------------------

    r.hset(
        f"job:{job_id}",
        mapping={
            "status": "queued",
            "course": course,
            "filename": file.filename,
        },
    )

    # --------------------------------------------------------
    # Publish the job to RabbitMQ
    # --------------------------------------------------------

    _publish({
        "job_id": job_id,
        "course": course,
        "filename": file.filename,
        "filepath": str(dest),
    })

    # Return the ID so the client can track the job.
    return {
        "job_id": job_id,
    }


# ============================================================
# 6. JOB STATUS ENDPOINT
# ============================================================

@app.get("/jobs/{job_id}")
def get_job(job_id: str):
    """
    Retrieve the current status and information of an ingestion job.

    The job information is stored in Redis using the key:
        job:<job_id>
    """

    job = r.hgetall(
        f"job:{job_id}"
    )

    if not job:
        raise HTTPException(
            status_code=404,
            detail="job not found",
        )

    return job


class ExtractPdfRequest(BaseModel):
    filename: str = "document.pdf"
    data: str


@app.post("/extract")
def extract_pdf_text(req: ExtractPdfRequest):
    """Extract selectable text from a base64-encoded PDF attachment without ingesting it."""
    try:
        pdf_bytes = base64.b64decode(req.data)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 payload")

    try:
        pages: list[str] = []
        with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
            for idx, page in enumerate(doc, start=1):
                txt = page.get_text("text").strip()
                if txt:
                    pages.append(f"[Page {idx}]\n{txt}")
        text = "\n\n".join(pages)
        return {
            "filename": req.filename,
            "pages_extracted": len(pages),
            "text": text[:100_000],
        }
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"PDF extraction failed: {exc}")
