#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMPDIR="$(mktemp -d)"
trap 'rm -rf "$TMPDIR"' EXIT

mkdir -p "$TMPDIR/scripts" "$TMPDIR/backend" "$TMPDIR/web" "$TMPDIR/ai-service" "$TMPDIR/ml"
cp "$REPO_ROOT/scripts/floor-guard.sh" "$TMPDIR/scripts/floor-guard.sh"
chmod +x "$TMPDIR/scripts/floor-guard.sh"

cd "$TMPDIR"
git init -q
git config user.email "test@example.com"
git config user.name "Test"

cat <<'EOF' > backend/clean.ts
export function exitHandler(context: string): number {
  if (context === "ok") {
    return 0;
  }
  return 1;
}
EOF
git add scripts/floor-guard.sh backend/clean.ts
git commit -q -m "init clean"

if ! bash scripts/floor-guard.sh; then
  echo "FAIL: clean repo ditolak oleh floor-guard" >&2
  exit 1
fi

assert_blocks() {
  local name="$1"
  local file="$2"
  local content="$3"
  mkdir -p "$(dirname "$file")"
  printf '%s\n' "$content" > "$file"
  git add "$file"
  if bash scripts/floor-guard.sh >/dev/null 2>&1; then
    echo "FAIL: pola '$name' lolos floor-guard" >&2
    exit 1
  fi
  git rm -qf "$file"
}

assert_blocks "ts-ignore" "backend/bad.ts" "// @ts-ignore"
assert_blocks "ts-expect-error" "backend/bad.ts" "// @ts-expect-error"
assert_blocks "ts-nocheck" "backend/bad.ts" "// @ts-nocheck"
assert_blocks "eslint-disable" "web/bad.ts" "/* eslint-disable */"
assert_blocks "noqa" "ml/bad.py" "x = 1  # noqa: F401"
assert_blocks "type-ignore" "ai-service/bad.py" "x = 1  # type: ignore"
assert_blocks "istanbul-ignore" "backend/bad.ts" "/* istanbul ignore next */"
assert_blocks "pragma-no-cover" "ml/bad.py" "if False:  # pragma: no cover"
assert_blocks "dot-skip" "web/bad.test.ts" "it.skip('x', () => {})"
assert_blocks "dot-only" "backend/bad.test.ts" "describe.only('x', () => {})"
assert_blocks "xit" "backend/bad.test.ts" "xit('x', () => {})"
assert_blocks "xdescribe" "backend/bad.test.ts" "xdescribe('x', () => {})"
assert_blocks "xtest" "web/bad.test.ts" "xtest('x', () => {})"
assert_blocks "pytest-skip" "ml/bad_test.py" "@pytest.mark.skip"
assert_blocks "NotImplementedError" "ai-service/bad.py" "raise NotImplementedError"
assert_blocks "Not-implemented" "backend/bad.ts" "throw new Error('Not implemented')"
assert_blocks "empty-catch" "backend/bad.ts" "try { a(); } catch (err) { }"
assert_blocks "tracked-env" "backend/.env" "SECRET=123"
assert_blocks "google-key" "backend/key.ts" "const k = '$(printf 'AIza%035d' 0 | tr '0' 'A')';"

echo "ALL_FLOOR_GUARD_TESTS_OK"
