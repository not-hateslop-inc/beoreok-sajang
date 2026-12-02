FROM python:3.12.16-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 HOME=/home/app
WORKDIR /app
COPY requirements.txt ./
COPY rag/requirements.txt ./rag/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt \
    && useradd --uid 10001 --create-home app
RUN chmod 755 /home/app
ENV HF_HOME=/tmp/huggingface TORCH_HOME=/tmp/torch TRITON_CACHE_DIR=/tmp/triton
COPY app.py conversation_store.py index.html ./
COPY rag ./rag
COPY config ./config
COPY web ./web
USER app
EXPOSE 8780
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8780/healthz', timeout=4)"
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8780", "--workers", "1", "--proxy-headers", "--forwarded-allow-ips", "*"]
