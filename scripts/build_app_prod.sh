#!/usr/bin/env bash
#
# Production build of the web app that cannot pick up local development settings.
#
# app/.env.local points a plain `pnpm build` at same-origin data and a local Worker, and
# Hosting does not upload data/ or models/, so such a build deploys a site with no data.
# Variables set in the environment override every .env file, so they are set here. The
# finished bundle is then checked, and a bundle that fails a check is deleted.
#
# Sets: VITE_DATA_BASE (the CDN), VITE_ASSISTANT_ENABLED=false, empty
# VITE_ASSISTANT_WORKER_URL and VITE_TURNSTILE_SITE_KEY. VITE_SENTRY_DSN and the other
# optional variables pass through.
#
# Usage:
#   scripts/build_app_prod.sh                          # build app/ → app/dist
#   scripts/build_app_prod.sh --out DIR                # build into DIR instead
#   scripts/build_app_prod.sh --app-dir DIR            # build another copy of app/
#   scripts/build_app_prod.sh --check-only [--out DIR] # check an existing build, change nothing

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CDN_DATA_BASE="https://storage.googleapis.com/off-the-pace-cdn"
LOCAL_WORKER="localhost:8788"

APP_DIR="$ROOT/app"
OUT=""
CHECK_ONLY=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --out) OUT="${2:?--out needs a directory}"; shift 2 ;;
    --app-dir) APP_DIR="${2:?--app-dir needs a directory}"; shift 2 ;;
    --check-only) CHECK_ONLY=1; shift ;;
    *) echo "❌  unknown arg: $1" >&2; exit 2 ;;
  esac
done

APP_DIR="$(cd "$APP_DIR" && pwd)"
[[ -n "$OUT" ]] || OUT="$APP_DIR/dist"
[[ "$OUT" == /* ]] || OUT="$PWD/$OUT"
OUT="${OUT%/}"

# Prints why the build in $OUT must not be deployed; returns 1 if there is any reason.
check_bundle() {
  local bad=0 hits
  if [[ ! -f "$OUT/index.html" || ! -d "$OUT/assets" ]]; then
    echo "❌  no build in $OUT (index.html and assets/ expected)" >&2
    return 1
  fi
  # data/ and models/ are copies of public/ that Hosting does not upload.
  hits="$(grep -rlF --exclude-dir=data --exclude-dir=models \
            -e "$LOCAL_WORKER" -e "127.0.0.1:8788" "$OUT" || true)"
  if [[ -n "$hits" ]]; then
    echo "❌  the bundle references the local Worker ($LOCAL_WORKER):" >&2
    echo "$hits" >&2
    bad=1
  fi
  if ! grep -rqF --include='*.js' -e "$CDN_DATA_BASE" "$OUT/assets"; then
    echo "❌  the bundle does not reference the CDN ($CDN_DATA_BASE)" >&2
    bad=1
  fi
  hits="$(find "$OUT/assets" -name '*.map')"
  if [[ -n "$hits" ]]; then
    echo "❌  the build contains source maps, which would be served publicly:" >&2
    echo "$hits" | head -5 >&2
    bad=1
  fi
  return "$bad"
}

if [[ -n "$CHECK_ONLY" ]]; then
  check_bundle || exit 1
  echo "  ✅  $OUT passes the production bundle checks"
  exit 0
fi

# The build empties $OUT, so only an absent, empty or earlier build directory is accepted.
if [[ -e "$OUT" ]]; then
  if [[ ! -d "$OUT" ]]; then
    echo "❌  $OUT is not a directory" >&2; exit 2
  fi
  if [[ -n "$(ls -A "$OUT")" ]] && { [[ ! -f "$OUT/index.html" || ! -d "$OUT/assets" ]] || [[ -e "$OUT/package.json" ]]; }; then
    echo "❌  $OUT is not empty and is not an earlier build; refusing to overwrite it" >&2
    exit 2
  fi
fi

export VITE_DATA_BASE="$CDN_DATA_BASE"
export VITE_ASSISTANT_ENABLED=false
export VITE_ASSISTANT_WORKER_URL=""
export VITE_TURNSTILE_SITE_KEY=""

echo "── production build: $APP_DIR → $OUT ──"
echo "   VITE_DATA_BASE=$VITE_DATA_BASE  VITE_ASSISTANT_ENABLED=$VITE_ASSISTANT_ENABLED"
(cd "$APP_DIR" && pnpm build --outDir "$OUT" --emptyOutDir)

echo "── checking the bundle ──"
if ! check_bundle; then
  rm -rf "$OUT"
  echo "❌  build rejected and removed: $OUT" >&2
  exit 1
fi
echo "  ✅  production build ready: $OUT"
