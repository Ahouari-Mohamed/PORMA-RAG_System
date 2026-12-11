FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Install dependencies
COPY services/llm-gateway/requirements.txt services/llm-gateway/requirements-dev.txt ./

RUN pip install --no-cache-dir -r requirements.txt \
    && pip install --no-cache-dir -r requirements-dev.txt \
    && useradd --create-home --uid 10001 --no-log-init app

# Copy gateway source files
COPY --chown=app:app services/llm-gateway/main.py services/llm-gateway/providers.py ./

# Copy tests
COPY --chown=app:app tests/ ./tests/

RUN mkdir -p /app/.pytest_cache && chown -R app:app /app/.pytest_cache

USER app:app

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]