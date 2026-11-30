#!/usr/bin/env bash
# `make app-dev-ai`: the whole app with the AI assistant, locally, no Cloudflare.
#   1. Ollama (reused if already running) with the model pulled if missing
#   2. Worker prompt/tools regenerated from the app catalogue (so the two cannot disagree)
#   3. Local Worker stand-in (worker/scripts/dev-ollama.mjs) on WORKER_PORT, backed by Ollama
#   4. Vite on local app/public/data with the assistant on and pointed at that Worker
# Ctrl+C stops what this script started (an Ollama that was already running is left alone).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODEL="${OLLAMA_MODEL:-gpt-oss:20b}"
WORKER_PORT="${WORKER_PORT:-8788}"
LOG_DIR="${TMPDIR:-/tmp}/otp-dev-ai"
mkdir -p "$LOG_DIR"
PIDS=()

cleanup() {
  trap - INT TERM EXIT
  echo
  echo "Stopping: ${PIDS[*]:-nothing}"
  for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done
}
trap cleanup INT TERM EXIT

say() { printf '\033[1;36m▶ %s\033[0m\n' "$*"; }

command -v ollama >/dev/null || { echo "ollama not found: brew install ollama"; exit 1; }

# 1. Ollama
if curl -sf localhost:11434/api/version >/dev/null; then
  say "Ollama already running"
else
  say "Starting Ollama (log: $LOG_DIR/ollama.log)"
  ollama serve >"$LOG_DIR/ollama.log" 2>&1 &
  PIDS+=($!)
  for _ in $(seq 1 40); do curl -sf localhost:11434/api/version >/dev/null && break; sleep 0.25; done
  curl -sf localhost:11434/api/version >/dev/null || { echo "Ollama did not start; see $LOG_DIR/ollama.log"; exit 1; }
fi
if ! ollama list | awk 'NR>1 {print $1}' | grep -qx "$MODEL"; then
  say "Pulling $MODEL (first run only, ~13 GB for gpt-oss:20b)"
  ollama pull "$MODEL"
fi

# 2. Worker prompt + tools in sync with the app catalogue
say "Syncing Worker prompt and tools"
(cd "$ROOT/worker" && npm run -s gen-tools >/dev/null && npm run -s gen-tools:check)

# 3. Local Worker
if lsof -ti tcp:"$WORKER_PORT" >/dev/null 2>&1; then
  echo "Port $WORKER_PORT is busy (an old Worker?). Stop it: lsof -ti tcp:$WORKER_PORT | xargs kill"; exit 1
fi
say "Starting local Worker on :$WORKER_PORT -> $MODEL (log: $LOG_DIR/worker.log)"
node --no-warnings "$ROOT/worker/scripts/dev-ollama.mjs" "$WORKER_PORT" "$MODEL" >"$LOG_DIR/worker.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 40); do grep -q "local worker on" "$LOG_DIR/worker.log" 2>/dev/null && break; sleep 0.25; done
grep -q "local worker on" "$LOG_DIR/worker.log" || { cat "$LOG_DIR/worker.log"; exit 1; }

# Warm the model so the first question is not a cold load.
curl -s localhost:11434/api/generate -d "{\"model\":\"$MODEL\",\"keep_alive\":\"30m\"}" >/dev/null &

# 4. App (process env beats app/.env.local)
say "Starting the app. Watch model rounds with: tail -f $LOG_DIR/worker.log"
cd "$ROOT/app"
VITE_DATA_BASE="" \
VITE_ASSISTANT_ENABLED=true \
VITE_ASSISTANT_WORKER_URL="http://localhost:$WORKER_PORT/v1/chat" \
VITE_TURNSTILE_SITE_KEY="" \
  pnpm dev
