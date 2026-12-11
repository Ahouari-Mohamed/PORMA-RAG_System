import json
import time
import sys

from datetime import datetime
from pathlib import Path

import httpx


# ==================================================
# CONFIGURATION
# ==================================================

BASE_DIR = Path(__file__).resolve().parent

QUESTIONS_FILE = BASE_DIR / "questions.json"

RESULTS_DIR = BASE_DIR / "results"

GATEWAY_URL = "http://localhost:8000"

TOP_K = 3

TIMEOUT = 180.0

PROVIDERS = [
    "ollama",
    "groq",
    "gemini",
    "openrouter",
]


# ==================================================
# TEE: DISPLAY AND SAVE TERMINAL OUTPUT
# ==================================================

class Tee:
    """
    Writes output to both the terminal and a text file.
    """

    def __init__(self, *streams):
        self.streams = streams

    def write(self, text):
        for stream in self.streams:
            stream.write(text)
            stream.flush()

    def flush(self):
        for stream in self.streams:
            stream.flush()


# ==================================================
# LOAD QUESTIONS
# ==================================================

def load_questions():

    with open(QUESTIONS_FILE, "r", encoding="utf-8") as file:
        return json.load(file)


# ==================================================
# SAVE RESULTS
# ==================================================

def save_results(results, json_path):

    with open(json_path, "w", encoding="utf-8") as file:

        json.dump(
            results,
            file,
            indent=4,
            ensure_ascii=False,
        )


# ==================================================
# DISPLAY RETRIEVED CHUNKS
# ==================================================

def display_sources(sources):

    print("\n")
    print("=" * 75)
    print("RETRIEVED CHUNKS")
    print("=" * 75)

    if not sources:
        print("No sources retrieved.")
        return

    for index, source in enumerate(sources, start=1):

        print("\n" + "-" * 75)
        print(f"CHUNK {index}")
        print("-" * 75)

        print("Document    :", source.get("file", "Unknown"))
        print("Page        :", source.get("page", "Unknown"))
        print("Course      :", source.get("course", "Unknown"))
        print("Chunk index :", source.get("chunk_index", "Unknown"))

        scores = {
            key: value
            for key, value in source.items()
            if "score" in key.lower()
        }

        print("\nScores:")

        if scores:
            for key, value in scores.items():
                print(f"  {key}: {value}")
        else:
            print("  No score information available.")

        chunk_text = (
            source.get("text")
            or source.get("content")
            or source.get("chunk")
            or source.get("page_content")
        )

        print("\nFull chunk text:")
        print("-" * 75)

        if chunk_text:
            print(chunk_text)
        else:
            print("Chunk text not available in the source response.")

        print("-" * 75)

    print("\n" + "=" * 75)


# ==================================================
# EVALUATE ONE QUESTION WITH ONE PROVIDER
# ==================================================

def evaluate_question(
    client,
    question_data,
    provider,
    display_chunks=True,
):

    question_id = question_data["id"]

    question = question_data["question"]

    course = question_data["course"]

    expected_file = question_data.get("expected_file")

    expected_page = question_data.get("expected_page")

    keywords = question_data.get("keywords", [])

    payload = {
        "question": question,
        "course": course,
        "top_k": TOP_K,
        "provider": provider,
        "history": [],
    }

    print("\n" + "=" * 75)

    print(f"Question ID : {question_id}")
    print(f"Cours       : {course}")
    print(f"Provider    : {provider}")
    print(f"Question    : {question}")

    # Timing
    start_time = time.perf_counter()

    first_token_time = None

    answer_parts = []

    sources = []

    completion = {}

    retrieval_time_ms = None

    error = None

    sources_received = False

    try:

        with client.stream(
            "POST",
            f"{GATEWAY_URL}/chat",
            json=payload,
        ) as response:

            response.raise_for_status()

            content_type = response.headers.get(
                "content-type", ""
            )

            if "text/event-stream" not in content_type:

                raise RuntimeError(
                    f"Unexpected response: {content_type}"
                )

            for line in response.iter_lines():

                if not line.startswith("data:"):
                    continue

                raw_data = line[len("data:"):].strip()

                if not raw_data:
                    continue

                event = json.loads(raw_data)

                event_type = event.get("type")

                # ----------------------------------
                # RETRIEVED SOURCES
                # ----------------------------------

                if event_type == "sources":

                    sources = event.get("sources", [])

                    retrieval_time_ms = event.get(
                        "retrieval_time_ms"
                    )

                    sources_received = True

                    # Display chunks only once per question.
                    # Subsequent providers still receive and
                    # store their sources without displaying them.

                    if display_chunks:
                        display_sources(sources)

                # ----------------------------------
                # GENERATED TOKENS
                # ----------------------------------

                elif event_type == "token":

                    if first_token_time is None:

                        first_token_time = time.perf_counter()

                    text = event.get("text", "")

                    answer_parts.append(text)

                    print(text, end="", flush=True)

                # ----------------------------------
                # COMPLETION METADATA
                # ----------------------------------

                elif event_type == "done":

                    completion = event

                # ----------------------------------
                # ERRORS
                # ----------------------------------

                elif event_type == "error":

                    raise RuntimeError(str(event))

    except Exception as exception:

        error = str(exception)

        print("\nRequest error:", error)

    end_time = time.perf_counter()

    # ==================================================
    # CALCULATE TIMING METRICS
    # ==================================================

    total_time_ms = round(
        (end_time - start_time) * 1000,
        2,
    )

    ttft_ms = None

    if first_token_time is not None:

        ttft_ms = round(
            (first_token_time - start_time) * 1000,
            2,
        )

    answer = "".join(answer_parts)

    generation_time_ms = completion.get("total_ms")

    if retrieval_time_ms is not None:

        retrieval_time_ms = round(
            float(retrieval_time_ms),
            2,
        )

    # ==================================================
    # EVALUATE RETRIEVED DOCUMENTS
    # ==================================================

    expected_file_found = any(
        (source.get("file") or "").lower() == expected_file.lower()
        for source in sources
    ) if expected_file else False

    expected_page_found = any(
        (source.get("file") or "").lower() == expected_file.lower()
        and str(source.get("page")) == str(expected_page)
        for source in sources
    ) if expected_file and expected_page is not None else False

    # ==================================================
    # EVALUATE ANSWER KEYWORDS
    # ==================================================

    answer_lower = answer.lower()

    matched_keywords = [
        keyword
        for keyword in keywords
        if keyword.lower() in answer_lower
    ]

    missing_keywords = [
        keyword
        for keyword in keywords
        if keyword.lower() not in answer_lower
    ]

    keyword_coverage = round(
        len(matched_keywords) / len(keywords) * 100,
        2,
    ) if keywords else None

    # ==================================================
    # BUILD RESULT
    # ==================================================

    result = {

        "question_id": question_id,

        "course": course,

        "question": question,

        "provider": provider,

        "provider_used": completion.get(
            "provider_used",
            provider,
        ),

        "model": completion.get("model"),

        "status": "success" if not error and answer.strip() else "error",

        "error": error,

        "answer": answer,

        "retrieval_time_ms": retrieval_time_ms,

        "generation_time_ms": generation_time_ms,

        "total_time_ms": total_time_ms,

        "ttft_ms": ttft_ms,

        "fallback": completion.get("fallback"),

        "number_of_sources": len(sources),

        "sources": sources,

        "expected_file": expected_file,

        "expected_file_found": expected_file_found,

        "expected_page": expected_page,

        "expected_page_found": expected_page_found,

        "matched_keywords": matched_keywords,

        "missing_keywords": missing_keywords,

        "keyword_coverage": keyword_coverage,

    }

    print("\n\n--- Résultat ---")

    print("Statut :", result["status"])

    print("Temps de récupération :", retrieval_time_ms, "ms")

    print("Temps de génération :", generation_time_ms, "ms")

    print("Temps total :", total_time_ms, "ms")

    print("TTFT :", ttft_ms, "ms")

    print("Document attendu trouvé :", expected_file_found)

    print("Page attendue trouvée :", expected_page_found)

    print("Couverture des mots-clés :", keyword_coverage, "%")

    return result, sources_received


# ==================================================
# MAIN EVALUATION
# ==================================================

def main(timestamp):

    RESULTS_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    questions = load_questions()

    json_path = RESULTS_DIR / f"evaluation_{timestamp}.json"

    txt_path = RESULTS_DIR / f"evaluation_{timestamp}.txt"

    results = []

    total_tests = len(questions) * len(PROVIDERS)

    current_test = 0

    print("\n" + "=" * 75)

    print("STUDYRAG - RAG EVALUATION")

    print("=" * 75)

    print("Questions :", len(questions))

    print("Providers :", len(PROVIDERS))

    print("Total tests :", total_tests)

    print("Gateway :", GATEWAY_URL)

    print("=" * 75)

    with httpx.Client(timeout=TIMEOUT) as client:

        for question_data in questions:

            # Track whether chunks have already been displayed
            # for this question.

            chunks_displayed = False

            print("\n\n" + "#" * 75)
            print(f"QUESTION {question_data['id']}")
            print("#" * 75)

            for provider in PROVIDERS:

                current_test += 1

                print(
                    f"\nTEST {current_test}/{total_tests}"
                )

                result, sources_received = evaluate_question(
                    client,
                    question_data,
                    provider,
                    display_chunks=not chunks_displayed,
                )

                results.append(result)

                # Mark chunks as displayed only if a sources
                # event was actually received.

                if sources_received:
                    chunks_displayed = True

                # Save after every test so partial results
                # are preserved if a later request fails.

                save_results(
                    results,
                    json_path,
                )

    # ==================================================
    # FINAL SUMMARY
    # ==================================================

    successful = [
        result for result in results
        if result["status"] == "success"
    ]

    failed = [
        result for result in results
        if result["status"] == "error"
    ]

    print("\n\n" + "=" * 75)

    print("EVALUATION TERMINÉE")

    print("=" * 75)

    print("Total des tests :", total_tests)

    print("Réussis :", len(successful))

    print("Échoués :", len(failed))

    print("\nRésultats par fournisseur :")

    for provider in PROVIDERS:

        provider_results = [
            result for result in successful
            if result["provider"] == provider
        ]

        if not provider_results:
            continue

        avg_total = sum(
            result["total_time_ms"]
            for result in provider_results
        ) / len(provider_results)

        print(
            f"{provider}: "
            f"{len(provider_results)} tests réussis, "
            f"temps moyen = {avg_total:.2f} ms"
        )

    print("\nFichiers sauvegardés:")

    print(json_path)

    print(txt_path)


# ==================================================
# ENTRY POINT
# ==================================================

if __name__ == "__main__":

    RESULTS_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    # Generate one timestamp for both output files.

    timestamp = datetime.now().strftime(
        "%Y%m%d_%H%M%S"
    )

    txt_path = RESULTS_DIR / f"evaluation_{timestamp}.txt"

    original_stdout = sys.stdout

    try:

        with open(
            txt_path,
            "w",
            encoding="utf-8",
        ) as log_file:

            sys.stdout = Tee(
                original_stdout,
                log_file,
            )

            main(timestamp)

    finally:

        sys.stdout = original_stdout
