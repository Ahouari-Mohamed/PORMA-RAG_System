"""Provider settings for OpenAI-compatible chat completion APIs."""

import os


PROVIDERS: dict[str, dict[str, object]] = {
    "ollama": {
        "base_url": os.getenv("OLLAMA_BASE_URL", "http://ollama:11434/v1"),
        "model": os.getenv("OLLAMA_MODEL", "qwen2.5:3b"),
        "needs_key": False,
        "env_key": None,
        "timeout": 120.0,
    },
    "groq": {
        "base_url": "https://api.groq.com/openai/v1",
        "model": os.getenv("GROQ_MODEL", "openai/gpt-oss-20b"),
        "needs_key": True,
        "env_key": "GROQ_API_KEY",
        "timeout": 30.0,
    },
    "gemini": {
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        "model": os.getenv("GEMINI_MODEL", "gemini-3.5-flash"),
        "needs_key": True,
        "env_key": "GEMINI_API_KEY",
        "timeout": 30.0,
    },
    "openrouter": {
        "base_url": "https://openrouter.ai/api/v1",
        "model": os.getenv("OPENROUTER_MODEL", "openrouter/free"),
        "needs_key": True,
        "env_key": "OPENROUTER_API_KEY",
        "timeout": 45.0,
    },
}

_configured_fallbacks = os.getenv("FALLBACK_CHAIN", "groq,gemini,openrouter,ollama")
FALLBACK = [provider.strip().lower() for provider in _configured_fallbacks.split(",") if provider.strip()]
