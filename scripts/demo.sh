#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

require_cmd() {
  local cmd="$1"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Perintah '$cmd' tidak ditemukan di PATH." >&2
    exit 1
  fi
}

require_file() {
  local file_path="$1"
  if [ ! -f "$file_path" ]; then
    echo "ERROR: Berkas '$file_path' tidak ditemukan. Salin dari '${file_path}.example' dan lengkapi." >&2
    exit 1
  fi
}

get_env_val() {
  local file_path="$1"
  local key="$2"
  local line val
  line="$(grep -E "^[[:space:]]*${key}=" "$file_path" | tail -n1 || true)"
  if [ -z "$line" ]; then
    printf ''
    return 0
  fi
  val="${line#*=}"
  val="${val%$'\r'}"
  val="${val#"${val%%[![:space:]]*}"}"
  val="${val%"${val##*[![:space:]]}"}"
  if [[ "$val" =~ ^\".*\"$ ]] || [[ "$val" =~ ^\'.*\'$ ]]; then
    val="${val:1:${#val}-2}"
  fi
  printf '%s' "$val"
}

is_placeholder() {
  local val="$1"
  local lower
  lower="$(printf '%s' "$val" | tr '[:upper:]' '[:lower:]')"
  if [ -z "$lower" ] || [[ "$lower" == replace-with* ]] || [ "$lower" = "changeme" ] || [ "$lower" = "placeholder" ] || [ "$lower" = "secret" ] || [ "$lower" = "local" ] || [ "$lower" = "test" ]; then
    return 0
  fi
  return 1
}

require_cmd docker
require_cmd node
require_cmd npm
require_cmd cloudflared
require_cmd curl

require_file ".env"
require_file "backend/.env"
require_file "ai-service/.env"

jwt_secret="$(get_env_val "backend/.env" "JWT_SECRET")"
if is_placeholder "$jwt_secret" || [ "${#jwt_secret}" -lt 32 ]; then
  echo "ERROR: JWT_SECRET di backend/.env harus >= 32 karakter dan bukan nilai placeholder." >&2
  exit 1
fi

be_ai_key="$(get_env_val "backend/.env" "AI_SERVICE_API_KEY")"
ai_key="$(get_env_val "ai-service/.env" "AI_SERVICE_API_KEY")"
if is_placeholder "$be_ai_key" || is_placeholder "$ai_key"; then
  echo "ERROR: AI_SERVICE_API_KEY di backend/.env dan ai-service/.env tidak boleh kosong atau placeholder." >&2
  exit 1
fi
if [ "$be_ai_key" != "$ai_key" ]; then
  echo "ERROR: AI_SERVICE_API_KEY di backend/.env dan ai-service/.env tidak sama." >&2
  exit 1
fi

admin_password="$(get_env_val "backend/.env" "ADMIN_PASSWORD")"
if [ -n "$admin_password" ] && [[ "$admin_password" == replace-with* ]]; then
  echo "ERROR: ADMIN_PASSWORD di backend/.env masih berisi placeholder." >&2
  exit 1
fi

backend_port="$(get_env_val "backend/.env" "PORT")"
backend_port="${backend_port:-3000}"
if ! node -e "const net=require('node:net');const p=Number(process.argv[1]);const s=net.createServer();s.once('error',()=>process.exit(1));s.listen(p,()=>s.close(()=>process.exit(0)));" "$backend_port"; then
  echo "ERROR: Port $backend_port sudah dipakai proses lain. Hentikan server backend dev sebelum menjalankan demo.sh." >&2
  exit 1
fi

BACKEND_PID=""
GAI_STARTED=0
CF_TMP_CFG=""
CLEANED_UP=0

cleanup() {
  if [ "$CLEANED_UP" -eq 1 ]; then
    return 0
  fi
  CLEANED_UP=1
  echo ""
  echo "[demo] Menghentikan backend dan container ai-service..."
  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
    kill "$BACKEND_PID" >/dev/null 2>&1 || true
    wait "$BACKEND_PID" >/dev/null 2>&1 || true
  fi
  if [ "$GAI_STARTED" -eq 1 ]; then
    docker rm -f gai >/dev/null 2>&1 || true
  fi
  if [ -n "$CF_TMP_CFG" ] && [ -f "$CF_TMP_CFG" ]; then
    rm -f "$CF_TMP_CFG"
  fi
  echo "[demo] Selesai dihentikan. Container PostgreSQL (db) dibiarkan tetap berjalan."
}

trap cleanup EXIT INT TERM

echo "[demo] Memastikan PostgreSQL siap..."
docker compose up -d --wait db

echo "[demo] Menjalankan migrasi Prisma (db:deploy)..."
npm --prefix backend run db:deploy

echo "[demo] Membangun web dan backend..."
npm --prefix web run build
npm --prefix backend run build

echo "[demo] Membangun image ai-service..."
docker build -t gymnasyum-ai ai-service

docker rm -f gai >/dev/null 2>&1 || true
echo "[demo] Menjalankan container ai-service di 127.0.0.1:7860..."
docker run -d --rm --name gai -p 127.0.0.1:7860:7860 --env-file ai-service/.env -e ENV=production gymnasyum-ai >/dev/null
GAI_STARTED=1

ai_ready=0
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:7860/health >/dev/null 2>&1; then
    ai_ready=1
    break
  fi
  sleep 1
done
if [ "$ai_ready" -ne 1 ]; then
  echo "ERROR: Container ai-service gagal sehat di http://127.0.0.1:7860/health dalam 30 detik." >&2
  exit 1
fi

mkdir -p "$REPO_ROOT/logs"
WEB_DIST_DIR="$REPO_ROOT/web/dist"
if command -v cygpath >/dev/null 2>&1; then
  WEB_DIST_DIR="$(cygpath -m "$WEB_DIST_DIR")"
fi

echo "[demo] Menjalankan backend produksi di 127.0.0.1:3000 (log: logs/backend.log)..."
(
  cd "$REPO_ROOT/backend"
  exec env NODE_ENV=production HOST=127.0.0.1 WEB_DIST_DIR="$WEB_DIST_DIR" AI_SERVICE_URL="http://localhost:7860" node dist/src/server.js
) > "$REPO_ROOT/logs/backend.log" 2>&1 &
BACKEND_PID=$!

backend_ready=0
for _ in $(seq 1 30); do
  if ! kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
    echo "ERROR: Proses backend berhenti lebih awal. Periksa logs/backend.log:" >&2
    tail -n 20 "$REPO_ROOT/logs/backend.log" >&2 || true
    exit 1
  fi
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    backend_ready=1
    break
  fi
  sleep 1
done
if [ "$backend_ready" -ne 1 ]; then
  echo "ERROR: Backend gagal sehat di http://127.0.0.1:3000/api/health dalam 30 detik." >&2
  tail -n 20 "$REPO_ROOT/logs/backend.log" >&2 || true
  exit 1
fi

tunnel_token="$(get_env_val ".env" "TUNNEL_TOKEN")"
app_url="$(get_env_val ".env" "APP_URL")"

CF_TMP_CFG="$(mktemp "${TMPDIR:-/tmp}/gymnasyum-cf-XXXXXX.yml")"
printf 'no-autoupdate: true\n' > "$CF_TMP_CFG"
cf_cfg_arg="$CF_TMP_CFG"
if command -v cygpath >/dev/null 2>&1; then
  cf_cfg_arg="$(cygpath -m "$CF_TMP_CFG")"
fi

if [ -n "$tunnel_token" ]; then
  echo "[demo] Menjalankan Cloudflare Tunnel bernama untuk ${app_url:-APP_URL} (Ctrl+C untuk berhenti)..."
  TUNNEL_TOKEN="$tunnel_token" cloudflared tunnel --config "$cf_cfg_arg" --metrics 127.0.0.1:0 run
else
  echo "[demo] PERINGATAN: TUNNEL_TOKEN kosong di .env — menjalankan quick tunnel cadangan (URL acak)."
  cloudflared tunnel --config "$cf_cfg_arg" --metrics 127.0.0.1:0 --url http://localhost:3000
fi
