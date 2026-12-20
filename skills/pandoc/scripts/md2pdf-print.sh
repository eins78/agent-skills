#!/usr/bin/env bash
# Render markdown to a compact print PDF via pandoc + headless Chrome.
# A4 at 9 pt by default; --phone makes A5 pages with large type.
# Usage: md2pdf-print.sh [--phone] [--keep-html FILE] INPUT.md [OUTPUT.pdf]
set -euo pipefail

USAGE="usage: md2pdf-print.sh [--phone] [--keep-html FILE] INPUT.md [OUTPUT.pdf]"
PHONE=0
KEEP_HTML=""
POSITIONAL=()
while (( $# )); do
  case "$1" in
    --phone) PHONE=1; shift ;;
    --keep-html) KEEP_HTML="${2:?$USAGE}"; shift 2 ;;
    -h|--help) echo "$USAGE"; exit 0 ;;
    --) shift; POSITIONAL+=("$@"); break ;;
    -*) echo "md2pdf-print: unknown option $1" >&2; echo "$USAGE" >&2; exit 2 ;;
    *) POSITIONAL+=("$1"); shift ;;
  esac
done
set -- "${POSITIONAL[@]+"${POSITIONAL[@]}"}"

SRC="${1:?$USAGE}"
OUT="${2:-${SRC%.md}.pdf}"
SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CSS=(--css="$SKILL_DIR/themes/marked-print.css")
(( PHONE )) && CSS+=(--css="$SKILL_DIR/themes/phone-a5.css")
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

# Single tempdir holds the intermediate HTML and Chrome's stderr log so the
# trap actually cleans up everything (mktemp -t .html appended to a string
# leaks the original mktemp file).
WORKDIR="$(mktemp -d -t md2pdf)"
TMP_HTML="$WORKDIR/input.html"
CHROME_LOG="$WORKDIR/chrome.log"
trap 'rm -rf "$WORKDIR"' EXIT

# --columns=10000: without it pandoc writes fixed <col style="width: …%"> for a
# pipe table with a source line over 72 characters, which gives number columns
# as much width as the text column. With it the browser sizes columns itself.
pandoc "$SRC" -s --embed-resources --columns=10000 "${CSS[@]}" -o "$TMP_HTML"
[[ -z "$KEEP_HTML" ]] || cp "$TMP_HTML" "$KEEP_HTML"

# Capture Chrome's stderr instead of dumping it to /dev/null — silent failures
# (Chrome non-zero exit, or success-with-empty-PDF) are otherwise undebuggable.
if ! "$CHROME" --headless=new --disable-gpu --no-pdf-header-footer \
    --print-to-pdf="$OUT" --virtual-time-budget=5000 \
    "file://$TMP_HTML" 2>"$CHROME_LOG"; then
  echo "md2pdf-print: chrome failed (exit nonzero):" >&2
  cat "$CHROME_LOG" >&2
  exit 1
fi

if [[ ! -s "$OUT" ]]; then
  echo "md2pdf-print: chrome exited 0 but produced empty PDF:" >&2
  cat "$CHROME_LOG" >&2
  exit 1
fi

echo "wrote $OUT"
