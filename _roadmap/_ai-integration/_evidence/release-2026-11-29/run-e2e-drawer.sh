#!/bin/bash
# Chat drawer suite: flag-on build, mocked Worker, local data. Writes only into scratch.
set -u
S="${1:?usage: run-e2e-drawer.sh <output dir outside the repo>}"
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)/app"
export VITE_DATA_BASE= VITE_ASSISTANT_ENABLED=true VITE_ASSISTANT_WORKER_URL=/mock-worker/v1/chat
pnpm exec vite build --outDir "$S/dist-on" > "$S/build-on.log" 2>&1; echo "build exit=$?"
pnpm exec vite preview --outDir "$S/dist-on" --port 4181 --strictPort > "$S/preview-on.log" 2>&1 & P=$!
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:4181 && break; /bin/sleep 1; done
AX14_E2E=on E2E_BASE_URL=http://localhost:4181 pnpm exec playwright test e2e/assistant-drawer.e2e.ts --output "$S/pw-on" > "$S/e2e-drawer.log" 2>&1; echo "playwright exit=$?"
kill $P; pkill -f "vite preview --outDir $S/dist-on"; true
