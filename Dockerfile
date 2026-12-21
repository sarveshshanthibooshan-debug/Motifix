# Container for free hosts (Hugging Face Spaces, Render, Fly.io). CPU-only PyTorch keeps the image small.
FROM python:3.12-slim
WORKDIR /app
COPY motifix-app/requirements.txt .
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r requirements.txt
COPY motifix-app/ .
ENV PORT=7860
EXPOSE 7860
CMD ["sh", "-c", "uvicorn backend.app:app --host 0.0.0.0 --port ${PORT}"]
