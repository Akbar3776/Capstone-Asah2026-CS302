#!/usr/bin/env bash
set -euo pipefail

if [ -z "${APP_URL:-}" ]; then
  echo "ERROR: Variabel environment APP_URL wajib diisi (isi dengan alamat demo Anda, contoh: APP_URL=https://gymnasyum.example.com)." >&2
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "ERROR: Perintah 'curl' tidak ditemukan di PATH." >&2
  exit 1
fi

MAX_WAIT_S="${WARMUP_MAX_WAIT_S:-120}"
BASE_URL="${APP_URL%/}"

NAMES=("backend-health" "web-root" "ai-service-health")
URLS=("${BASE_URL}/api/health" "${BASE_URL}/" "http://localhost:7860/health")
PASSED=(0 0 0)

start_ts="$(date +%s)"
deadline=$((start_ts + MAX_WAIT_S))

while true; do
  all_ok=1
  for i in 0 1 2; do
    if [ "${PASSED[$i]}" -eq 1 ]; then
      continue
    fi
    res="$(curl -sS -o /dev/null --max-time 5 -w "%{http_code} %{time_total}" "${URLS[$i]}" 2>/dev/null || echo "000 0")"
    code="${res%% *}"
    elapsed="${res#* }"
    if [ "$code" = "200" ]; then
      PASSED[$i]=1
      echo "[warmup] OK ${NAMES[$i]} (${URLS[$i]}): HTTP 200 (${elapsed}s)"
    else
      all_ok=0
    fi
  done

  if [ "$all_ok" -eq 1 ]; then
    echo "[warmup] Semua pengecekan siap (3/3)."
    exit 0
  fi

  now_ts="$(date +%s)"
  if [ "$now_ts" -ge "$deadline" ]; then
    failed=()
    for i in 0 1 2; do
      if [ "${PASSED[$i]}" -eq 0 ]; then
        failed+=("${NAMES[$i]}")
      fi
    done
    echo "ERROR: Warmup gagal dalam ${MAX_WAIT_S}s untuk cek: ${failed[*]}" >&2
    exit 1
  fi

  sleep 2
done
