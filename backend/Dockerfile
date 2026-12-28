# FORTRESS FINANCIAL — FastAPI + SQLite backend container
# Build context: repository root (see fly.toml). SQLite data lives on a mounted volume at /data.
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    FORTRESS_ENV=production \
    FORTRESS_DATA_DIR=/data

WORKDIR /app

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/alembic.ini ./
COPY backend/alembic ./alembic
COPY backend/app ./app
COPY backend/scripts ./scripts

RUN mkdir -p /data

EXPOSE 8000
# Migrate first, then serve on the port the platform provides (Fly sets internal 8000).
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
