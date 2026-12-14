# Ring size finder (onehand-service): Node server + Python vision worker.
FROM node:24-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-venv python3-pip libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt ./
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt

COPY . .

ENV RING_PYTHON=/opt/venv/bin/python \
    RING_VISION_THREADS=1 \
    RING_SAVE_TEST_PHOTOS=false \
    NODE_ENV=production \
    PORT=8080
# Set these in the host's dashboard, not here:
#   ADMIN_PIN   (protects the admin pages on the public link)
#   PUBLIC_URL  (the https address of the deployed app, used for the QR code)
EXPOSE 8080
CMD ["node", "server.mjs"]
