# Cloudflare Worker probe, 2026-11-29

Run by a separate agent: read-only, GET, HEAD and OPTIONS only. No secret set, no deploy, no env file read. Results below are the agent's report; the orchestrator did not re-run them, except the live-site finding in [release-run.md](release-run.md).

## Verdict

- **Chat on:** the Worker cannot serve the app as it stands. It is reachable and CORS is right for `https://off-the-pace.web.app`, but it has no secrets, the CDN has no assistant files and the deployed version is older than the working tree.
- **Chat off (the launch plan):** the Worker is not needed. `scripts/build_app_prod.sh` forces the flag off and blanks the Worker URL and Turnstile key.

## Checked

Worker URL `https://otp-ai-proxy.justinclarke.workers.dev` (from the build log).

| Request | Result |
| --- | --- |
| `HEAD /`, `GET /` | 404 `{"error":"not_found"}`, `cache-control: no-store`, `vary: Origin` (there is no health route) |
| `GET /health`, `GET /v1/chat`, app origin | 404, allow-origin = app |
| `GET /v1/chat`, origin `https://example.com` | 404, no allow-origin |
| `OPTIONS /v1/chat`, app origin | 204; allow-origin = app; methods `POST, GET, OPTIONS`; headers cover what the app sends |
| `OPTIONS`, origins `example.com`, `localhost:5173`, `off-the-pace.firebaseapp.com` | 204 without CORS headers, so a browser blocks them |

- `wrangler secret list`: `[]`.
- 100% of traffic on version `7c68c23a`, created 2026-11-28. Variables match `wrangler.jsonc`: `AI_PAUSED=false`, `ALLOWED_ORIGINS=https://off-the-pace.web.app`, `DAILY_NEURON_CAP=10000`, `TURNSTILE_ENABLED=true`, `VISITOR_DAILY_LIMIT=3`.
- CDN prod and staging: `data/assistant/catalogue.json`, `index.json` and the card files are 404. The local export has them (catalogue `8d2412984b64`, matching `worker/src/generated/tools.ts`).
- Live CSP is report-only and names neither the Worker nor Turnstile.
- Turnstile loaded under the same COOP and COEP headers with Cloudflare's public test key in headless Chromium. Not tested: a real key, an interactive challenge, Safari or Firefox.

## Needed before chat can be on (each needs owner approval)

1. Set `TICKET_SECRET`, `TURNSTILE_SECRET`, `ADMIN_TOKEN`. From the code, without them a valid chat request gets 500 or 403 and `/admin/pause` always returns 403, so that rollback route does not work.
2. Create the Turnstile widget and build with `VITE_TURNSTILE_SITE_KEY` (no evidence one exists).
3. Publish the assistant data.
4. Run `gen-tools:check`, then redeploy the Worker. Whether the deployed catalogue version matches is inferred.
5. Build with chat on (`build_app_prod.sh` cannot): CDN data base, flag true, Worker URL `.../v1/chat`, site key.
6. Replace `WORKER_HOST_PLACEHOLDER` in `firebase.json`.
7. Decide origins: `firebaseapp.com`, staging and preview channels are blocked.
8. Decide whether `otp-ai-proxy` is production (`wrangler.jsonc` calls it preview).
9. Decide capacity. Inferred, not measured: 10,000 neurons is about 27 questions a day for all visitors at 20,000 tokens each.
10. Clear or waive `AXW1`, then run the live end-to-end test and evaluation (both spend the allowance).

Also: `wrangler.jsonc` has no `observability` block; check whether Worker logs are kept.
