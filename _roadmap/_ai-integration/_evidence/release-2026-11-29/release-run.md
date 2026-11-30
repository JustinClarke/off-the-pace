# Release run, 2026-11-29 (late): app prepared, data publish blocked

Nothing was published, deployed, committed or pushed. No secret was set and the Worker was not changed.

## Checks on the final tree

| Check | Result |
| --- | --- |
| `pnpm typecheck`, `tsc -b` | exit 0 |
| `pnpm lint` | 0 errors, 18 warnings |
| app `vitest run` | 166 files passed, 9 skipped; 2206 tests passed, 1 expected fail, 131 skipped. `ui/layout` tests re-run after the last file split: 31 passed |
| worker `npm test`, `gen-tools:check` | 34 passed; up to date |
| `make app-cards-check` | 9 files reproduce their manifest sha256 |
| `check_cdn_files.py --local app/public` | version `9d63465963018ec5`: 648 files named, 0 missing |
| `smoke_cdn.sh` prod and staging (read-only) | version `b9fbd7092b43b6dc`: 439 named, 1 missing on each (`data/ml/mart_degradation_predictions/2025.parquet`) |
| `make app-build-prod` | passed the bundle checks (CDN referenced, no local Worker, no source maps) |
| Browser suite, `app/dist` on published data | 12 passed, 6 skipped |
| Route sweep, `app/dist` on published data | 60 routes x 2 views: 1 error screen (`/aero/field-pace`, Fan) |
| Browser suite, scratch build on the local export | 11 passed, 1 failed (ONNX: no local `.onnx` files), 6 skipped |
| Route sweep, local export | 60 routes x 2 views: 0 error screens |
| docs-drift | 40 OK, 8 FAIL, 9 NEEDS REVIEW |
| `board.py --check` / `--ship` | OK / exit 1 (AXW1) |

`/deep-dives` has no `h1` in either sweep; it was not flagged as an error. The sweeps detect error screens, not wrong or missing values.

## Data artifact set (not uploaded)

Source `app/public/data`, manifest version `9d63465963018ec5`, exported 2026-11-08, manifest sha256 `345c0a36a803c36e4d5168504430076ce5f3f4a81a3777ee0f7f0af8c3a2f535`, label v16, seasons 2018 to 2025, built from a dirty tree (`git_dirty: true`). 647 parquet files and 3 JSON, no dotfiles: dimensions 6 (48K), facts 191 (111M), intermediates 234 (108M), marts 15 (684K), ml 9 (8.3M), assistant 194 (8.1M). Destination `gs://off-the-pace-cdn` (from the scripts; access not checked). Models are not to be uploaded (`SKIP_MODELS=1`).

## Destinations

- Google Cloud: **blocked.** `gcloud` and `gsutil` are not installed, there is no `~/.config/gcloud` and `GOOGLE_APPLICATION_CREDENTIALS` is unset. No backup was made.
- Firebase: signed in; project `off-the-pace`, site `off-the-pace`, live channel last released 2026-11-02.

## The live site loads no data (verified)

`https://off-the-pace.web.app/data/_manifest.json` returns 200 `text/html` (the 2300-byte app page). Of 85 live JS chunks none names `off-the-pace-cdn`; the code fetches `/data/_manifest.json` from the same origin, which Hosting does not upload. The probe agent saw "Query failed" on data pages in a headless browser (not re-run by the orchestrator). This replaces the earlier line that the live app would survive new data: it does not read the CDN, so only an app deploy fixes it.
