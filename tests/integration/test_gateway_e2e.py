import json
import os

import httpx


GATEWAY_URL = os.getenv(
    "GATEWAY_URL",
    "http://localhost:8000",
)

TEST_PROVIDER = os.getenv(
    "TEST_LLM_PROVIDER",
    "gemini",
)


def test_complete_rag_pipeline():

    payload = {
        "question": "Explique le fonctionnement du protocole TCP.",
        "course": None,
        "top_k": 3,
        "provider": TEST_PROVIDER,
        "history": [],
    }

    events = []

    print("\nEnvoi de la question au gateway StudyRAG...\n")

    with httpx.Client(timeout=180.0) as client:

        with client.stream(
            "POST",
            f"{GATEWAY_URL}/chat",
            json=payload,
        ) as response:

            assert response.status_code == 200, (
                f"HTTP {response.status_code}: "
                f"{response.read().decode('utf-8', errors='replace')}"
            )

            assert "text/event-stream" in response.headers.get(
                "content-type", ""
            )

            for line in response.iter_lines():

                if not line.startswith("data:"):
                    continue

                raw_data = line[len("data:"):].strip()

                if not raw_data:
                    continue

                event = json.loads(raw_data)
                events.append(event)

                if event["type"] == "token":

                    print(
                        event.get("text", ""),
                        end="",
                        flush=True,
                    )

                elif event["type"] == "sources":

                    print("\n\nSources récupérées :")

                    for source in event.get("sources", []):

                        print(
                            f"- {source.get('file')} "
                            f"(page {source.get('page')})"
                        )

                elif event["type"] == "done":

                    print("\n\nGénération terminée.")

                    print(
                        "Fournisseur :",
                        event.get("provider_used"),
                    )

                    print(
                        "Modèle :",
                        event.get("model"),
                    )

                    print(
                        "Fallback :",
                        event.get("fallback"),
                    )

                    print(
                        "Temps total :",
                        event.get("total_ms"),
                        "ms",
                    )

                elif event["type"] == "error":

                    raise AssertionError(
                        f"Erreur retournée par le gateway : {event}"
                    )

    # ------------------------------------------
    # Validation des événements
    # ------------------------------------------

    event_types = [
        event["type"]
        for event in events
    ]

    token_events = [
        event for event in events
        if event["type"] == "token"
    ]

    source_events = [
        event for event in events
        if event["type"] == "sources"
    ]

    done_events = [
        event for event in events
        if event["type"] == "done"
    ]

    # Vérifier que le modèle a généré une réponse
    assert token_events, "Aucun token de réponse reçu."

    answer = "".join(
        event.get("text", "")
        for event in token_events
    )

    assert answer.strip(), "La réponse générée est vide."

    # Vérifier que les sources ont été retournées
    assert source_events, "Aucun événement de sources reçu."

    sources = source_events[-1].get("sources", [])

    assert sources, "Aucun document n'a été récupéré."

    # Vérifier les métadonnées de fin
    assert done_events, "Aucun événement de fin reçu."

    assert "sources" in event_types
    assert "done" in event_types

    print("\n========== TEST RÉUSSI ==========")
    print("Longueur de la réponse :", len(answer))
    print("Nombre de sources :", len(sources))
    print("Événements reçus :", event_types)
