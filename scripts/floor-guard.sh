#!/usr/bin/env bash
set -euo pipefail

FORBIDDEN_REGEX='@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable|#\s*noqa|type:\s*ignore|istanbul ignore|pragma: no cover|\.(skip|only)\(|\b(xit|xdescribe|xtest)\(|pytest\.mark\.skip|NotImplementedError|Not implemented|catch\s*(\([^)]*\))?\s*\{\s*\}'

status=0

if matches=$(git grep -nE "$FORBIDDEN_REGEX" -- backend/ web/ ai-service/ ml/ scripts/ ':!scripts/floor-guard.sh' ':!scripts/floor-guard.test.sh' 2>/dev/null); then
  echo "ERROR: Pola terlarang ditemukan (CONSTRAINTS.md §1):" >&2
  echo "$matches" >&2
  status=1
fi

tracked_env=$(git ls-files | grep -E '(^|/)\.env(\.|$)' | grep -vE '(^|/)\.env\.example$' || true)
if [ -n "$tracked_env" ]; then
  echo "ERROR: Berkas .env ter-track git (dilarang commit secret):" >&2
  echo "$tracked_env" >&2
  status=1
fi

if key_matches=$(git grep -nE 'AIza[0-9A-Za-z_-]{35}' -- . ':!scripts/floor-guard.sh' ':!scripts/floor-guard.test.sh' 2>/dev/null); then
  echo "ERROR: Terdeteksi pola Google API key di berkas ter-track:" >&2
  echo "$key_matches" >&2
  status=1
fi

exit "$status"
