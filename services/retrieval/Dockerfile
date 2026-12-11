FROM python:3.11-slim

WORKDIR /app

# Install CPU-only PyTorch first.
RUN pip install --no-cache-dir \
    --index-url https://download.pytorch.org/whl/cpu \
    torch==2.3.1

# Install application dependencies.
COPY requirements.txt .

RUN pip install --no-cache-dir -r requirements.txt

# Hugging Face model cache.
ENV HF_HOME=/app/.cache/huggingface

COPY . .

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
