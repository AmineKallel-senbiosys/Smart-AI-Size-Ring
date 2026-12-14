# AI Ring Size (Velia)

Web ring sizing for Velia: product page, online sizing modal (known size, kit, ring on screen, paper strip), optional camera / one-hand vision service, and optional Velio chat backend.

## Requirements

- **Node.js 22 LTS** (npm). Next.js 16 needs 20.9 or newer.
- **Python 3.11, 3.12 or 3.13** (only for the camera flow `onehand-service`, and `velio`). Python 3.10 or older does not work (numpy 2.4).
- Linux only: `sudo apt install -y libgl1 libglib2.0-0` (opencv / mediapipe need them even without a screen).

## Quick start (web app)

```bash
git clone https://github.com/AmineKallel-senbiosys/Smart-AI-Size-Ring.git
cd Smart-AI-Size-Ring

npm install
npm run dev
```

Open **http://localhost:3456**

That is enough for the Velia product page and the on-screen sizing flow.

## Python services (camera flow)

The environment must live **inside `onehand-service`**: the Node service starts the Python worker from `onehand-service/.venv` by itself. A different location works only if you set `RING_PYTHON=/full/path/to/python`.

```bash
# Windows: double-click setup-python.bat
# macOS / Linux:
python3 -m venv onehand-service/.venv
onehand-service/.venv/bin/pip install --upgrade pip
onehand-service/.venv/bin/pip install -r onehand-service/requirements.txt
onehand-service/.venv/bin/python -c "import cv2, mediapipe, numpy, onnxruntime; print('OK')"
```

`requirements.txt` (root) = vision worker + the optional Velio chat. `onehand-service/requirements.txt` = vision worker only.

### One-hand / camera service

```bash
npm run onehand
# → http://127.0.0.1:4185
```

Models live in `onehand-service/models/`. Captured photos and validation CSVs stay local and are gitignored.

### Velio chat backend (optional)

1. Copy env file and set your OpenAI key:

```bash
cp .env.example .env
# edit .env → OPEN_AI_API_KEY=...
```

2. Start Velio:

```bash
npm run velio
# → http://127.0.0.1:8001
```

Knowledge base: `KB/velio_kb.yaml`.

## Deploy on a VPS (production)

### What the project runs

| Part | Port | Notes |
| --- | --- | --- |
| Next.js app (`npm start`) | 3456 | The only part exposed to the internet, behind https |
| `onehand-service` (`node server.mjs`) | 4185 | Starts **2 Python workers** (measurement + live camera check). Private: Next proxies `/api/session` and `/api/inspect` to it |
| `velio` (optional chat) | 8001 | Not needed for sizing |

There is **no database**. Sessions are kept in memory (a restart drops the sessions in progress). Test photos, `validated.csv` and settings are files under `onehand-service/data/`.

### Recommended server

CPU only, **no GPU needed** (onnxruntime and mediapipe run on CPU).

| | Light test (1-2 people) | **Demo / tests (2-4 people)** | Production (public) |
| --- | --- | --- | --- |
| OS | Ubuntu 24.04 LTS, x86_64 | Ubuntu 24.04 LTS, x86_64 | Ubuntu 24.04 LTS, x86_64 |
| CPU | 2 vCPU | **4 vCPU** | 4 to 8 vCPU (dedicated cores), sized by a load test |
| RAM | 4 GB + 4 GB swap | **8 GB** (+ 4 GB swap for the build) | 8 to 16 GB |
| Disk | 30 GB SSD | **40 GB SSD / NVMe** | 60 GB NVMe |
| Network | public IPv4 + a **domain name** | same | same |

Why: each Python worker loads MediaPipe and the MobileSAM model (about 0.5 to 1 GB RAM each, to be measured on your server with `ps -o rss,cmd -C python`). A phone sends a live check about every 1.5 s while the camera is open, and the workers handle one image at a time, so CPU speed decides how many people can scan at once. `next build` needs about 3 GB, hence the swap. Choose a Swiss or EU region (Swiss nFADP / GDPR). Use x86_64 (not ARM) for the Python wheels. The numbers above are estimates: load-test with 3-5 phones before launch.

### What to install

| Item | How |
| --- | --- |
| Packages | `git curl ca-certificates build-essential ufw caddy python3 python3-venv python3-pip libgl1 libglib2.0-0` (apt) |
| Node.js 22 LTS | NodeSource (`deploy/setup-vps.sh` does it) |
| Python packages | `onehand-service/.venv` + `onehand-service/requirements.txt` (numpy, mediapipe, opencv-contrib-python, onnxruntime) |
| https | Caddy (automatic certificate) with a domain pointing to the server. The camera does not work without https |
| Process manager | systemd units in `deploy/` |
| Firewall | open only 22, 80, 443. **Keep 4185 and 3456 closed** (the service listens on all interfaces) |

ngrok is only for local tests, you do not need it on a VPS.

### Quick install

1. Create the DNS record `size.example.com` -> the server IP.
2. On the server, as root:

```bash
git clone <repo-url> /opt/ai-ring-size
bash /opt/ai-ring-size/deploy/setup-vps.sh size.example.com <repo-url>
```

The script (an untested template, read it first) installs the packages, Node 22, swap, builds the app, creates the Python environment, writes `.env.local` with random `CONFIG_PIN` / `ADMIN_PIN`, installs the systemd services and Caddy, and enables the firewall.

### Settings (`/opt/ai-ring-size/.env.local`)

| Variable | Value in production |
| --- | --- |
| `NEXT_PUBLIC_PUBLIC_URL` | `https://size.example.com` (used by the QR code; **rebuild** after changing it: `npm run build`) |
| `PUBLIC_URL` | same address (for the measurement service) |
| `ONEHAND_SERVICE_URL` | `http://127.0.0.1:4185` |
| `CONFIG_PIN`, `ADMIN_PIN` | at least 6 characters, never the example value |
| `RING_SAVE_TEST_PHOTOS` | `false`. Hand photos are personal data: only `true` while testing |
| `RING_PYTHON` | only if the Python environment is not in `onehand-service/.venv` |
| `RING_VISION_THREADS` | `1` (default). Raise only if the server has idle cores |

### Operate

```bash
systemctl status ring-size-web ring-size-onehand
journalctl -u ring-size-onehand -f          # measurement service + Python messages
journalctl -u ring-size-web -f              # web app
# update
cd /opt/ai-ring-size && sudo -u ringsize git pull && sudo -u ringsize npm ci && sudo -u ringsize npm run build
systemctl restart ring-size-onehand ring-size-web
# quick checks
curl -s http://127.0.0.1:4185/api/public-url     # service answers
curl -sI https://size.example.com | head -1       # site answers over https
```

Back up `onehand-service/data/` (validated tests, settings) if you keep it.

### Troubleshooting

- **"worker could not start" / `ModuleNotFoundError`**: the Python environment is missing or in the wrong place. Run the check command in the Python section; look for `onehand-service/.venv`.
- **`ImportError: libGL.so.1` or `libgthread`**: `apt install -y libgl1 libglib2.0-0`.
- **numpy / mediapipe will not install**: Python is older than 3.11 (`python3 --version`). Use Ubuntu 24.04.
- **The camera does not open on the phone**: the site is not on https, or the QR code points to the wrong address (`NEXT_PUBLIC_PUBLIC_URL`).
- **Phone scan works on `/test` but result is slow**: the server CPU is the limit; check `top` while a phone scans.
- **Page flashes while testing in dev mode**: fixed in `next.config.ts` (the dev watcher ignores `onehand-service/data`). It never happens in production.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js app on port **3456** |
| `npm run dev:lan` | Same, bound to `0.0.0.0` (LAN) |
| `npm run build` | Production build |
| `npm start` | Serve production build on **3456** |
| `npm run onehand` | One-hand measurement service (needs `onehand-service/.venv`) |
| `npm run velio` | Velio FastAPI chat (needs venv + `.env`) |
| `npm run tunnel` | ngrok to local 3456 (camera on phone) |

## Camera on a phone

Camera needs **https** (or localhost). Typical flow:

```bash
npm run dev
npm run tunnel
```

Open the https URL ngrok prints, or set `NEXT_PUBLIC_PUBLIC_URL` in `.env`.

## Project layout

```
src/                 Next.js app (PDP, sizing modal, scan, sizer)
public/velia/        Velia UI assets
onehand-service/     Node + Python vision worker
velio/               Optional FastAPI chat agent
KB/                  Velio knowledge base
requirements.txt     Python deps (vision worker + optional Velio)
deploy/              VPS files: setup script, systemd services, Caddyfile
```

## Notes

- Do not commit `.env` / `.env.local` (gitignored). Use `.env.example` as the template.
- Local measurement data under `onehand-service/data/` and `/outputs/` is ignored.
- Sizing logic targets Velia stock sizes **US 6 · 8 · 10 · 12**.
