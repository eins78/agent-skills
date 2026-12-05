#!/usr/bin/env bash
# Smoke test for skills/dossier/scripts/archive-source.sh and
# .claude-plugin/hooks/sources-index-consistency.sh against a loopback stub.
# Touches no network beyond 127.0.0.1. Needs python3 (skips with exit 0 if absent).
# Run: bash skills/dossier/tests/test-archive-source.sh
#
# What it pins down:
#   - a refused fetch (origin 403, or a proxy refusing the CONNECT tunnel) is
#     recorded as `refused` with the HTTP status — not as `capped`, and the
#     error page is not stored as if it were the source
#   - a genuinely over-cap response is still `capped`
#   - an empty or header-only sources/index.md is consistent (exit 0); an empty
#     index beside captured files is rejected WITH a message naming the file
# pass/flunk never fail, so `A && pass || flunk` is a true if/else here; cleanup
# runs from the EXIT trap.
# shellcheck disable=SC2015,SC2329
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
archive="${ARCHIVE_SOURCE:-$here/../scripts/archive-source.sh}"
gate="${SOURCES_INDEX_GATE:-$here/../../../.claude-plugin/hooks/sources-index-consistency.sh}"

if ! command -v python3 >/dev/null 2>&1; then
  echo "skip — python3 not found"
  exit 0
fi

tmp="$(mktemp -d)"
server_pid=""
cleanup() {
  [[ -z "$server_pid" ]] || kill "$server_pid" 2>/dev/null || true
  rm -rf "$tmp"
}
trap cleanup EXIT

fail=0
pass() { echo "  ok   — $1"; }
flunk() { echo "  FAIL — $1"; fail=1; }

python3 -I "$here/stub-http.py" "$tmp/port" &
server_pid=$!
for _ in $(seq 1 50); do
  [[ -s "$tmp/port" ]] && break
  sleep 0.1
done
port="$(cat "$tmp/port")"
stub="http://127.0.0.1:$port"

# run_archive <id> <dir> <url> [env assignments…] — runs the script; sets $status,
# $out. Loopback is exempted from any ambient proxy so only the proxy case uses one.
run_archive() {
  local id="$1" dir="$2" url="$3"
  shift 3
  set +e
  env NO_PROXY=127.0.0.1 no_proxy=127.0.0.1 "$@" bash "$archive" "$url" "$id" "$dir" --no-wayback >/dev/null 2>&1
  status=$?
  set -e
}

row() { grep "^| $2 " "$1/index.md" || true; } # row <dir> <id>

echo "1. Origin refuses with 403"
run_archive S1 "$tmp/a" "$stub/forbidden"
[[ "$status" -eq 0 ]] && pass "exit 0 (never fails a dossier)" || flunk "expected exit 0, got $status"
r="$(row "$tmp/a" S1)"
[[ "$r" == *"| refused"* ]] && pass "recorded as refused" || flunk "row is not 'refused': $r"
[[ "$r" == *"403"* ]] && pass "row carries the HTTP status" || flunk "row lacks 403: $r"
[[ "$r" != *capped* ]] && pass "not mislabelled as capped" || flunk "row says capped: $r"
if ls "$tmp/a"/S1-* >/dev/null 2>&1; then flunk "the 403 error page was stored as a capture"; else pass "no capture file stored"; fi

echo "2. Proxy refuses the https tunnel (CONNECT 403)"
run_archive S2 "$tmp/b" "https://example.invalid/page" https_proxy="$stub" HTTPS_PROXY="$stub" NO_PROXY= no_proxy=
r="$(row "$tmp/b" S2)"
[[ "$status" -eq 0 ]] && pass "exit 0" || flunk "expected exit 0, got $status"
[[ "$r" == *"| refused"* ]] && pass "recorded as refused" || flunk "row is not 'refused': $r"
[[ "$r" == *"403"* ]] && pass "row carries the proxy's status" || flunk "row lacks 403: $r"
[[ "$r" != *capped* ]] && pass "not mislabelled as capped" || flunk "row says capped: $r"

echo "3. A genuinely over-cap body is still capped"
run_archive S3 "$tmp/c" "$stub/big"
r="$(row "$tmp/c" S3)"
[[ "$r" == *"| capped"* ]] && pass "recorded as capped" || flunk "row is not 'capped': $r"
if ls "$tmp/c"/S3-* >/dev/null 2>&1; then flunk "truncated body left on disk"; else pass "no partial left on disk"; fi

echo "4. A normal page is still captured"
run_archive S4 "$tmp/d" "$stub/ok"
r="$(row "$tmp/d" S4)"
[[ "$r" == *"| ok "* ]] && pass "recorded as ok" || flunk "row is not 'ok': $r"
[[ -f "$tmp/d/S4-127.0.0.1-$port-ok.html" ]] && pass "capture stored" || flunk "capture file missing"

# run_gate <dir> — runs the consistency hook on a dossier beside <dir>/sources.
run_gate() {
  set +e
  stderr=$(bash "$gate" "$1/DOSSIER-Test.md" 2>&1 >/dev/null)
  status=$?
  set -e
}

echo "5. sources/index.md that holds no rows"
mkdir -p "$tmp/e/sources"
: > "$tmp/e/sources/index.md"
run_gate "$tmp/e"
[[ "$status" -eq 0 ]] && pass "zero-byte index is consistent (exit 0)" || flunk "zero-byte index: exit $status, stderr: '$stderr'"
printf '| ID | URL | Accessed | File | Tool | SHA-256 | Bytes | Status | Wayback |\n|---|---|---|---|---|---|---|---|---|\n' > "$tmp/e/sources/index.md"
run_gate "$tmp/e"
[[ "$status" -eq 0 ]] && pass "header-only index is consistent (exit 0)" || flunk "header-only index: exit $status, stderr: '$stderr'"

echo "6. Empty index beside a captured file is rejected, with a reason"
: > "$tmp/e/sources/index.md"
echo "<html></html>" > "$tmp/e/sources/S9-orphan.html"
run_gate "$tmp/e"
[[ "$status" -eq 1 ]] && pass "orphan file is rejected (exit 1)" || flunk "expected exit 1, got $status"
[[ "$stderr" == *"S9-orphan.html"* ]] && pass "message names the orphan" || flunk "stderr lacks the file name: '$stderr'"

echo
if [[ "$fail" -eq 0 ]]; then echo "all passed"; else echo "FAILURES"; fi
exit "$fail"
