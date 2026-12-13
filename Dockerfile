FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
RUN pip install --no-cache-dir uv==0.9.* && useradd --create-home --uid 10001 app
WORKDIR /app
COPY pyproject.toml uv.lock README.md ./
COPY src ./src
COPY data ./data
RUN uv sync --locked --no-dev
ENV PATH="/app/.venv/bin:$PATH" OBJECT_STORE_ROOT=/tmp/farmmargin-objects
USER app
EXPOSE 8000
# Render sets PORT; the app factory builds no connections at import time.
CMD ["sh", "-c", "exec uvicorn farmmargin.main:create_app --factory --host 0.0.0.0 --port ${PORT:-8000}"]
