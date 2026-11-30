#!/bin/bash
# CI-equivalent run: bundle reads the live CDN, assistant off. Writes only into scratch.
set -u
S="${1:?usage: run-e2e-cdn.sh <output dir outside the repo>}"
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)/app"
export VITE_DATA_BASE=https://storage.googleapis.com/off-the-pace-cdn VITE_ASSISTANT_ENABLED=false VITE_ASSISTANT_WORKER_URL=
pnpm exec vite build --outDir "$S/dist-cdn" > "$S/build-cdn.log" 2>&1; echo "build exit=$?"
pnpm exec vite preview --outDir "$S/dist-cdn" --port 4173 --strictPort > "$S/preview-cdn.log" 2>&1 & P=$!
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:4173 && break; /bin/sleep 1; done
E2E_BASE_URL=http://localhost:4173 AX14_E2E=off pnpm exec playwright test --output "$S/pw-cdn" > "$S/e2e-cdn.log" 2>&1; echo "playwright exit=$?"
kill $P; pkill -f "vite preview --outDir $S/dist-cdn" ; true
