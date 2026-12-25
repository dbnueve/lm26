FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8002

WORKDIR /app

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r ./backend/requirements.txt

COPY data/ ./data/
COPY backend/ ./backend/

WORKDIR /app/backend

EXPOSE 8002

# Single worker required because GAME_STATE and MP2 sessions live in memory.
CMD ["sh", "-c", "exec uvicorn server:app --host 0.0.0.0 --port ${PORT:-8002} --workers 1"]
