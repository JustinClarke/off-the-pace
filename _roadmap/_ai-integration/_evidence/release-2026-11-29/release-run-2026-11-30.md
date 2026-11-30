# Release run, 2026-11-30: data published and app deployed

Times are UTC unless marked. Local time is UTC+4, so the run spans 2026-11-29 evening UTC to 2026-11-30 local. Nothing was committed, staged or pushed. No model was uploaded, no Worker secret set and the Worker was not changed. `.env` was not read. Saved outputs: [`release-2026-11-30/`](release-2026-11-30/).

## Result

| Step | State |
| --- | --- |
| Backup of live data and models | done, verified |
| Publish to the test area | done, verified |
| Promote to live | done 21:37, verified |
| Deploy app to Firebase | done 21:52:45, verified |

## Identifiers

| Thing | Value |
| --- | --- |
| Bucket | `gs://off-the-pace-cdn` (US, versioning off, 7-day soft delete) |
| Backup | `gs://off-the-pace-cdn/backup-20261129T200723Z/` (`data/`, `models/`, `staging/`) |
| Data now live and in the test area | version `9d63465963018ec5`, exported 2026-11-08, manifest sha256 `345c0a36…`, label v16 |
| Data replaced | version `b9fbd7092b43b6dc`, 2026-10-03, manifest sha256 `2529e0f0…` |
| Archived old manifest | `data/manifest-archive/_manifest.20261129T213731Z.b9fbd7092b43b6dc.json` |
| Models | unchanged published v14 set |
| Hosting site | `off-the-pace`, `https://off-the-pace.web.app` |
| New Hosting version | `41730f745efb5d90` (release `1795989165329000`), 93 files |
| Previous Hosting version | `6a5b02fd0d6948c7` (2026-11-02; loads no data) |
| Build | `hosted-files.sha256` has sha256 prefix `1c7bfd8e576f455b`; entry `assets/index-DP7I8G_f.js` |
| Source | HEAD `73171a1` plus the uncommitted tree; `deployed-source.sha256` lists 714 files, prefix `b7768d77beaf0404` |

## Commands, in order

```bash
brew install --cask gcloud-cli                      # Google Cloud SDK 594.0.1
gcloud auth login                                   # owner signed in, in the browser
make app-backup DRY_RUN=1
make app-backup                                     # data 654, models 23 objects
gcloud storage rsync -r gs://off-the-pace-cdn/staging gs://off-the-pace-cdn/backup-20261129T200723Z/staging
scripts/publish_cdn.sh --env staging --skip-models --dry-run
SKIP_MODELS=1 make app-publish-staging              # run with CLOUDSDK_STORAGE_PROCESS_COUNT=1,
                                                    # THREAD_COUNT=6, PARALLEL_COMPOSITE_UPLOAD_ENABLED=False
make app-smoke ENV=staging
scripts/promote_cdn.sh --skip-models --dry-run
SKIP_MODELS=1 make app-promote
make verify-published ENV=prod
make app-build-prod
firebase deploy --only hosting:app --project off-the-pace
scripts/smoke_cdn.sh --env prod --site https://off-the-pace.web.app
```

## Verification

| Check | Result |
| --- | --- |
| Backup copy against the pre-backup listing | 1,144 of 1,144 objects equal in size and crc32c |
| Backup readability | all 677 live data and model objects downloaded; md5 677 of 677. The `staging/` part was checked by checksum only, not downloaded |
| Backup after promotion | 1,144 of 1,144 intact |
| Test area against local export | 650 of 650 identical by md5; nothing deleted; no model object touched; live area unchanged |
| Promotion preview | 648 copies, all under `data/`; 16 extra test-area files were identical to live ones |
| Live data against local export | 650 of 650 identical by md5; nothing deleted; nothing changed outside `data/` |
| `verify-published` prod | passed: 648 named files served, stats match, 5 ONNX reachable. Its inference step skipped itself (no feature count); the browser suite ran inference |
| Restore preview after promotion | 436 copies (the objects whose content changed), 0 deletes |
| Final tree | typecheck and `tsc -b` clean; lint 0 errors, 18 warnings; vitest 2206 passed, 1 expected fail, 131 skipped |
| Browser suite: staged data, `app/dist` on live data, live site | 12 passed, 6 skipped, each time |
| Page sweep: same three | 60 routes x 2 views: 0 flagged; notice with "8 November 2026" 120 of 120; no data request outside the intended base; no assistant request |
| Served files against the tested build | 93 of 93 identical |
| WebKit, live site, 9 pages | no error screen or failed request |
| Firefox | **not tested**: the browser did not launch on this machine |

A review agent and a check agent ran before any write. Their findings are in "Open risks" and the first-run test flake: one DuckDB test hook timed out under machine load, passed alone, and the later full run passed.

## What went wrong during the run

- The backup download through `gcloud` stalled twice. It was replaced with a resumable download over the public URL (`fetch_backup.py`).
- The first live-site check failed on a bug in the check script (a zsh variable named `path`). It was fixed and re-run.

## Rollback

Not run against production. Only the data restore was previewed.

**Data** (restores the bytes; `make app-rollback` alone restores only the manifest and is not enough here):

```bash
B=gs://off-the-pace-cdn; S=backup-20261129T200723Z
gcloud storage rsync -r --checksums-only --exclude='^_manifest\.json$' --dry-run $B/$S/data $B/data   # previewed: 436 copies
gcloud storage rsync -r --checksums-only --exclude='^_manifest\.json$' $B/$S/data $B/data
gcloud storage cp $B/$S/data/_manifest.json $B/data/_manifest.json --cache-control="no-cache, max-age=0"
make app-smoke    # exits 1 on the old data: its 2025 prediction file was already missing
```

Files added by this release stay in the bucket, unreferenced. Data files are cached for up to 300 s. The new app on the old data showed one error screen (Field Pace, Fan) and missing driver names.

**Test area** (not previewed): `gcloud storage rsync -r --checksums-only $B/$S/staging/data $B/staging/data`

**Models:** not changed; nothing to restore.

**App:** Firebase console, Hosting, release history, Rollback; or

```bash
firebase hosting:clone off-the-pace@6a5b02fd0d6948c7 off-the-pace:live --project off-the-pace
```

That version loads no data, so it restores a broken site. Prefer a fixed re-deploy.

## Second deploy: wording changes (2026-11-30 08:18 UTC)

The owner approved a redeploy after ruling that visitor-facing text should not mention internal work (HD46). Data and models were not touched, and nothing was committed. Saved outputs: [`redeploy-2026-11-30/`](redeploy-2026-11-30/).

| Thing | Value |
| --- | --- |
| Hosting version now live | `8b73c3c07d117c4e` (release `1796026680168000`), 93 files |
| Previous version | `41730f745efb5d90` |
| Build | `hosted-files.sha256` has sha256 prefix `f25900070ede2666`; entry `assets/index-Bx-cC6Mn.js` |
| Source | HEAD `73171a1` plus the uncommitted tree; 29 of 714 listed files changed; list prefix `6e9f0cc5cf6f10e0` |

Changed: internal wording removed from the model scores, Edge Cases, Roadmap, How it works, Blind Test and simulator pages and from the assistant's held sentences and rules; the simulator model-match figure corrected to `4.0e-5`.

Verified: typecheck and `tsc -b` clean; lint 0 errors, 18 warnings; vitest 2208 passed, 1 expected fail, 131 skipped (a first run had one DuckDB hook timeout under load); built app and live site 12 browser tests passed, 6 skipped; 60 routes x 2 views, 0 flagged on both; 93 of 93 served files identical; production smoke passed. **Not run:** WebKit, Firefox, rollback, the assistant against a model.

Undo this deploy (not run):

```bash
firebase hosting:clone off-the-pace@41730f745efb5d90 off-the-pace:live --project off-the-pace
```

## Open risks

1. Blind Test and the models still disagree; the page stays on hold. The published prediction table is now v14 (predicted 2026-09-22).
2. Prediction files under `data/ml/` stay publicly downloadable, and Query Lab lists `mart_degradation_predictions`.
3. Old Blind Test wording ships unrendered inside the main script (AI page summaries). Public docs still describe a blind test; the public docs site was not checked.
4. Model claims remain live: "ML models beat baseline" on both home pages and the model scores page. The wrong simulator figure (`7.6e-6`) was corrected to `4.0e-5` in the second deploy.
5. `/how-it-works` describes the AI assistant while Chat is off, and its example's data version matches neither the old nor the new data.
6. The live app exists only in the uncommitted tree. A deploy workflow run from `main` would overwrite it with older code (it skips today: no repository variables).
7. Every page logs a console error for `WORKER_HOST_PLACEHOLDER` in the report-only security policy. The policy also omits `extensions.duckdb.org`, analytics and fonts; enforcing it would break the site. Data pages depend on `extensions.duckdb.org`.
8. No error tracking (no Sentry address in the build).
9. `/deep-dives` renders an empty page; several routes say "Feature coming soon".
10. docs-drift last ran at 40 OK, 8 FAIL, 9 NEEDS REVIEW.
11. Backups are public like the rest of the bucket, never expire and are removed by hand.
12. Not tested: Firefox, real mobile devices, the chat tests (6 browser tests skipped), and whether values on pages are correct (the sweeps detect errors, not wrong numbers). `flag_chance_lookup.json` is unpublished, so the flag-chance line stays hidden.
13. The exposed F1 password still needs changing by the owner. `gcloud` remains signed in on this machine.
14. `AXW1` and `AXW14` stay open (`board.py --ship` exits 1).
