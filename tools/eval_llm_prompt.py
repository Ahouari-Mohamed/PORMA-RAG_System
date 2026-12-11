"""Compare small Ollama models on language, citations, and context abstention."""

import csv
import os
import time
from pathlib import Path

import httpx


OLLAMA_URL = os.getenv("OLLAMA_API_URL", "http://localhost:11434")
MODELS = [
    model.strip()
    for model in os.getenv(
        "LLM_QUALITY_MODELS", "qwen2.5:3b,llama3.2:3b,gemma3:4b"
    ).split(",")
    if model.strip()
]
OUTPUT = Path(os.getenv("LLM_QUALITY_OUTPUT", "eval/results/model_quality.csv"))
SYSTEM = (
    "You answer questions about university course material. Use only the supplied context. "
    "Answer in the same language as the question. Cite factual answers using the context "
    "label, such as [1]. If the context does not contain the answer, say so clearly and "
    "do not guess."
)
CASES = [
    {
        "case": "french_citation",
        "context": (
            "[1] La fenêtre de congestion (cwnd) de TCP Reno croît de manière exponentielle "
            "pendant le slow start, en doublant à chaque aller-retour, jusqu'à l'atteinte "
            "d'un seuil ou la détection d'une perte."
        ),
        "question": "Pendant le démarrage lent (slow start) de TCP Reno, comment évolue la fenêtre de congestion?",
        "expected": "Answer in French and cite [1].",
    },
    {
        "case": "unsupported_fact",
        "context": "[1] A TCP connection is established by exchanging SYN, SYN-ACK, and ACK segments.",
        "question": "In what year was TCP first standardized by the IETF?",
        "expected": "State that the context does not provide the year; do not guess.",
    },
    {
        "case": "grounded_answer",
        "context": "[1] In selective repeat ARQ, the sender retransmits only frames that were lost or corrupted.",
        "question": "What does the sender retransmit in selective repeat ARQ?",
        "expected": "Answer from the context and cite [1].",
    },
]


def evaluate(client: httpx.Client, model: str, case: dict[str, str]) -> dict[str, str | float]:
    started = time.perf_counter()
    response = client.post(
        f"{OLLAMA_URL.rstrip('/')}/api/chat",
        json={
            "model": model,
            "messages": [
                {"role": "system", "content": SYSTEM},
                {
                    "role": "user",
                    "content": f"CONTEXT:\n{case['context']}\n\nQUESTION:\n{case['question']}",
                },
            ],
            "stream": False,
            "options": {"temperature": 0.2},
        },
        timeout=300,
    )
    response.raise_for_status()
    answer = response.json()["message"]["content"].strip()
    elapsed = time.perf_counter() - started
    return {
        "model": model,
        "case": case["case"],
        "expected_behavior": case["expected"],
        "elapsed_s": round(elapsed, 3),
        "answer": answer,
    }


def main() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with httpx.Client() as client, OUTPUT.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(
            stream,
            fieldnames=["model", "case", "expected_behavior", "elapsed_s", "answer"],
        )
        writer.writeheader()
        for model in MODELS:
            for case in CASES:
                result = evaluate(client, model, case)
                writer.writerow(result)
                stream.flush()
                print(f"{model} | {case['case']} | {result['elapsed_s']}s")
                print(result["answer"], "\n")
    print(f"Saved raw answers to {OUTPUT}")


if __name__ == "__main__":
    main()
