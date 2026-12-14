#!/usr/bin/env bash
# Velia ring size - one-time setup of a fresh Ubuntu 24.04 LTS (x86_64) VPS.
# Usage (as root):  bash setup-vps.sh size.example.com https://github.com/<you>/<repo>.git
# UNTESTED TEMPLATE: read it once, run it on a new server, and check each step.
set -euo pipefail
DOMAIN="${1:?usage: setup-vps.sh <domain> <git-repo-url>}"
REPO="${2:?usage: setup-vps.sh <domain> <git-repo-url>}"
APP_USER=ringsize
APP_DIR=/opt/ai-ring-size

echo "== 1. system packages"
apt-get update
apt-get install -y git curl ca-certificates build-essential ufw caddy \
  python3 python3-venv python3-pip libgl1 libglib2.0-0

echo "== 2. Node.js 22 LTS"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "== 3. swap (the Next.js build needs about 3 GB; skipped if the server already has some)"
if [ "$(swapon --show | wc -l)" -eq 0 ]; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== 4. app user and code"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
[ -d "$APP_DIR/.git" ] || git clone "$REPO" "$APP_DIR"
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"

echo "== 5. settings (.env.local)"
if [ ! -f "$APP_DIR/.env.local" ]; then
  PIN=$(head -c 12 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 12)
  cat > "$APP_DIR/.env.local" <<ENV
NEXT_PUBLIC_PUBLIC_URL=https://$DOMAIN
PUBLIC_URL=https://$DOMAIN
ONEHAND_SERVICE_URL=http://127.0.0.1:4185
CONFIG_PIN=$PIN
ADMIN_PIN=$PIN
# real customers: never save their hand photos (GDPR / nFADP)
RING_SAVE_TEST_PHOTOS=false
ENV
  chown "$APP_USER":"$APP_USER" "$APP_DIR/.env.local"; chmod 600 "$APP_DIR/.env.local"
  echo "   CONFIG_PIN / ADMIN_PIN generated in $APP_DIR/.env.local"
fi

echo "== 6. web app build"
sudo -u "$APP_USER" bash -c "cd $APP_DIR && npm ci && npm run build"

echo "== 7. Python environment of the vision worker"
sudo -u "$APP_USER" bash -c "cd $APP_DIR && python3 -m venv onehand-service/.venv \
  && onehand-service/.venv/bin/pip install --upgrade pip \
  && onehand-service/.venv/bin/pip install -r onehand-service/requirements.txt \
  && onehand-service/.venv/bin/python -c 'import cv2, mediapipe, numpy, onnxruntime; print(\"python packages OK\")'"

echo "== 8. services"
cp "$APP_DIR"/deploy/ring-size-*.service /etc/systemd/system/
sed "s/size.example.com/$DOMAIN/" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now ring-size-onehand ring-size-web
systemctl restart caddy

echo "== 9. firewall: only ssh, http, https (4185 and 3456 stay private)"
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp
ufw --force enable

echo "Done. Open https://$DOMAIN (the DNS record of $DOMAIN must already point to this server)."
echo "Logs: journalctl -u ring-size-web -f   |   journalctl -u ring-size-onehand -f"
