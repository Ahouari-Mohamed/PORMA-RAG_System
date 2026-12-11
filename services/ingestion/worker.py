import json
import os
import time

from concurrent.futures import ThreadPoolExecutor
from functools import partial

import pika
import redis

from qdrant_utils import (
    get_client,
    ensure_collection,
    upsert_chunks,
)

from parsing import parse_and_chunk


# ============================================================
# 1. WORKER CONFIGURATION
# ============================================================

RABBITMQ_URL = os.getenv("RABBITMQ_URL")
REDIS_URL = os.getenv("REDIS_URL")
EMBEDDING_URL = os.getenv("EMBEDDING_URL")

# RabbitMQ queue names.
QUEUE = "ingest_jobs"
DLQ = "ingest_jobs_dlq"

# Maximum number of processing attempts.
MAX_ATTEMPTS = 3

# Number of texts sent to the embedding service per request.
BATCH_SIZE = 16


# ============================================================
# 2. WORKER INITIALIZATION
# ============================================================

# Use one processing thread.
#
# This avoids concurrent use of the shared Docling converter.
executor = ThreadPoolExecutor(
    max_workers=1,
)

# Redis client used to track ingestion job statuses.
r = redis.from_url(
    REDIS_URL,
    decode_responses=True,
)


# ============================================================
# 3. REDIS JOB STATUS MANAGEMENT
# ============================================================

def set_status(
    job_id: str,
    status: str,
    **extra,
):
    """
    Update the status and additional information of a job in Redis.

    Redis key:
        job:<job_id>

    Possible statuses include:
        queued
        processing
        done
        failed
    """

    r.hset(
        f"job:{job_id}",
        mapping={
            "status": status,
            **extra,
        },
    )


# ============================================================
# 4. EMBEDDING GENERATION
# ============================================================

def embed_texts(
    texts: list[str],
) -> list[list[float]]:
    """
    Generate embedding vectors for a list of text chunks.

    Texts are divided into batches to avoid sending
    excessively large requests to the embedding service.

    Each batch is sent to:
        POST /embed

    Returns:
        A list of embedding vectors.
    """

    import httpx

    out = []

    # Process texts in batches.
    for i in range(0, len(texts), BATCH_SIZE):

        batch = texts[i:i + BATCH_SIZE]

        # Send the batch to the embedding service.
        resp = httpx.post(
            f"{EMBEDDING_URL}/embed",
            json={
                "texts": batch,
            },
            timeout=120,
        )

        # Raise an exception if the request failed.
        resp.raise_for_status()

        # Collect the returned embedding vectors.
        out.extend(
            resp.json()["embeddings"]
        )

    return out


# ============================================================
# 5. DOCUMENT PROCESSING PIPELINE
# ============================================================

def process(msg: dict):
    """
    Process one ingestion job.

    Pipeline:
        1. Read job information.
        2. Update Redis status to processing.
        3. Extract and chunk document content.
        4. Generate embeddings.
        5. Initialize Qdrant collection if necessary.
        6. Store chunks and vectors in Qdrant.
        7. Update Redis status to done.

    This function runs in the processing thread.
    """

    job_id = msg["job_id"]
    course = msg["course"]
    filename = msg["filename"]
    filepath = msg["filepath"]

    # Update job status.
    set_status(
        job_id,
        "processing",
    )

    print(
        f"[worker] processing job {job_id}",
        flush=True,
    )

    # --------------------------------------------------------
    # Step 1: Extract and split document content
    # --------------------------------------------------------

    chunks = parse_and_chunk(filepath)

    if not chunks:
        raise ValueError(
            "no text extracted from file"
        )

    # Extract text from each chunk.
    texts = [
        chunk["text"]
        for chunk in chunks
    ]

    # --------------------------------------------------------
    # Step 2: Generate embedding vectors
    # --------------------------------------------------------

    vectors = embed_texts(texts)

    # --------------------------------------------------------
    # Step 3: Initialize Qdrant
    # --------------------------------------------------------

    client = get_client()

    ensure_collection(client)

    # --------------------------------------------------------
    # Step 4: Store chunks and vectors
    # --------------------------------------------------------

    upsert_chunks(
        client,
        course,
        filename,
        chunks,
        vectors,
    )

    # --------------------------------------------------------
    # Step 5: Mark the job as completed
    # --------------------------------------------------------

    set_status(
        job_id,
        "done",
        chunks=len(chunks),
    )

    print(
        f"[worker] processing completed: "
        f"{job_id}, chunks={len(chunks)}",
        flush=True,
    )


# ============================================================
# 6. JOB RESULT HANDLING
# ============================================================

def finish_job(
    connection,
    channel,
    delivery_tag,
    msg,
    future,
):
    """
    Handle the result of document processing.

    IMPORTANT:
        This function executes in the Pika main thread.

        RabbitMQ ACK/NACK operations must be executed through
        the connection's main thread, not directly from the
        processing thread.
    """

    # Check whether the RabbitMQ connection is still available.
    if not connection.is_open or not channel.is_open:

        print(
            "[worker] connection closed before job acknowledgement",
            flush=True,
        )

        return

    job_id = msg.get(
        "job_id",
        "?",
    )

    try:

        # Retrieve the processing result.
        # If processing failed, this raises the exception.
        future.result()

    except Exception as e:

        # Increment the number of processing attempts.
        attempts = int(
            msg.get("_attempts") or 0
        ) + 1

        print(
            f"[worker] job {job_id} "
            f"attempt {attempts} failed: {e}",
            flush=True,
        )

        # ----------------------------------------------------
        # Maximum attempts reached: send job to DLQ
        # ----------------------------------------------------

        if attempts >= MAX_ATTEMPTS:

            try:
                set_status(
                    job_id,
                    "failed",
                    error=str(e),
                )

            except Exception as redis_error:

                print(
                    f"[worker] Redis status update failed: "
                    f"{redis_error}",
                    flush=True,
                )

            # Reject the message without requeueing.
            # RabbitMQ redirects it to the configured DLQ.
            channel.basic_nack(
                delivery_tag=delivery_tag,
                requeue=False,
            )

            print(
                f"[worker] job {job_id} moved to DLQ",
                flush=True,
            )

        # ----------------------------------------------------
        # Retry the job
        # ----------------------------------------------------

        else:

            msg["_attempts"] = attempts

            try:

                # Update Redis before scheduling the retry.
                set_status(
                    job_id,
                    "queued",
                    attempts=attempts,
                    error=str(e),
                )

                # Publish the retry message.
                channel.basic_publish(
                    exchange="",
                    routing_key=QUEUE,
                    body=json.dumps(msg),
                    properties=pika.BasicProperties(
                        delivery_mode=2,
                    ),
                    mandatory=True,
                )

                # Acknowledge the original message only after
                # the retry has been successfully published.
                channel.basic_ack(
                    delivery_tag=delivery_tag,
                )

                print(
                    f"[worker] job {job_id} "
                    f"scheduled for retry {attempts}",
                    flush=True,
                )

            except Exception as publish_error:

                print(
                    f"[worker] retry publishing failed: "
                    f"{publish_error}",
                    flush=True,
                )

                # Preserve the original message if retry
                # publishing fails.
                channel.basic_nack(
                    delivery_tag=delivery_tag,
                    requeue=True,
                )

    else:

        # Processing succeeded.
        # Acknowledge the RabbitMQ message.
        channel.basic_ack(
            delivery_tag=delivery_tag,
        )

        print(
            f"[worker] job {job_id} "
            f"acknowledged successfully",
            flush=True,
        )


# ============================================================
# 7. THREAD-SAFE RESULT SCHEDULING
# ============================================================

def schedule_result(
    connection,
    channel,
    delivery_tag,
    msg,
    future,
):
    """
    Schedule the processing result callback in the Pika thread.

    The processing thread must not directly manipulate
    the RabbitMQ connection or channel.
    """

    try:

        connection.add_callback_threadsafe(
            partial(
                finish_job,
                connection,
                channel,
                delivery_tag,
                msg,
                future,
            )
        )

    except pika.exceptions.ConnectionWrongStateError:

        print(
            f"[worker] connection closed before result callback: "
            f"{msg.get('job_id', '?')}",
            flush=True,
        )


# ============================================================
# 8. RABBITMQ MESSAGE CONSUMER
# ============================================================

def make_on_message(connection):
    """
    Create the RabbitMQ message callback.

    The callback:
        1. Decodes the received message.
        2. Submits document processing to the executor.
        3. Registers a callback to handle the result.

    RabbitMQ's event loop remains available while the
    document is being processed.
    """

    def on_message(
        ch,
        method,
        properties,
        body,
    ):

        # Decode the received RabbitMQ message.
        try:

            msg = json.loads(body)

        except Exception as e:

            print(
                f"[worker] invalid message: {e}",
                flush=True,
            )

            # Reject invalid messages without requeueing.
            ch.basic_nack(
                delivery_tag=method.delivery_tag,
                requeue=False,
            )

            return

        job_id = msg.get(
            "job_id",
            "?",
        )

        print(
            f"[worker] received job {job_id}",
            flush=True,
        )

        # Submit processing to the worker thread.
        future = executor.submit(
            process,
            msg,
        )

        # When processing finishes, schedule the result
        # handling in the Pika main thread.
        future.add_done_callback(
            lambda completed: schedule_result(
                connection,
                ch,
                method.delivery_tag,
                msg,
                completed,
            )
        )

    return on_message


# ============================================================
# 9. RABBITMQ CONSUMER MAIN LOOP
# ============================================================

def main():
    """
    Start the RabbitMQ consumer.

    The worker continuously:
        - Connects to RabbitMQ.
        - Declares the ingestion queues.
        - Enables publisher confirmations.
        - Configures message prefetching.
        - Consumes ingestion jobs.

    If the connection fails, the worker attempts to reconnect
    after five seconds.
    """

    while True:

        conn = None

        try:

            # ------------------------------------------------
            # Establish RabbitMQ connection
            # ------------------------------------------------

            params = pika.URLParameters(
                RABBITMQ_URL
            )

            conn = pika.BlockingConnection(
                params
            )

            ch = conn.channel()

            # ------------------------------------------------
            # Declare main queue and Dead Letter Queue
            # ------------------------------------------------

            ch.queue_declare(
                queue=DLQ,
                durable=True,
            )

            ch.queue_declare(
                queue=QUEUE,
                durable=True,
                arguments={
                    "x-dead-letter-exchange": "",
                    "x-dead-letter-routing-key": DLQ,
                },
            )

            # Enable publisher confirmations for retry messages.
            ch.confirm_delivery()

            # Only one unacknowledged job at a time.
            ch.basic_qos(
                prefetch_count=1,
            )

            # ------------------------------------------------
            # Start consuming messages
            # ------------------------------------------------

            ch.basic_consume(
                queue=QUEUE,
                on_message_callback=make_on_message(conn),
            )

            print(
                "[worker] waiting for jobs...",
                flush=True,
            )

            ch.start_consuming()

        except KeyboardInterrupt:

            print(
                "[worker] shutting down",
                flush=True,
            )

            break

        except Exception as e:

            print(
                f"[worker] connection error: {e}. "
                "Reconnecting in 5s...",
                flush=True,
            )

            time.sleep(5)

        finally:

            if conn and conn.is_open:
                conn.close()

    # Wait for any running processing task before shutting down.
    executor.shutdown(
        wait=True,
    )


# ============================================================
# 10. WORKER ENTRY POINT
# ============================================================

if __name__ == "__main__":
    main()
