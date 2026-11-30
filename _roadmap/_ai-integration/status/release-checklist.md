# Release checklist (updated 2026-11-30, released with chat off)

## Status

- **Released.** Data version `9d63465963018ec5` (exported 2026-11-08) is live and the app is deployed to `https://off-the-pace.web.app`, Hosting version `8b73c3c07d117c4e` (second deploy, 2026-11-30 08:18 UTC). Full record, commands and rollback: [release-run-2026-11-30.md](../_evidence/release-2026-11-29/release-run-2026-11-30.md).
- **Backup:** `gs://off-the-pace-cdn/backup-20261129T200723Z/` (verified). Previous Hosting version: `41730f745efb5d90` (the first release deploy, loads the same data).
- **Source is uncommitted.** The live app was built from HEAD `73171a1` plus the working tree.
- Chat off, Blind Test on hold (HD45), models unchanged, data marked "not current" on every page.
- **Credentials:** an earlier session printed the F1 account username and password from `.env`. Treat the password as exposed. The owner is changing it.

## Owner rulings (2026-11-29)

| # | Ruling | Record |
| --- | --- | --- |
| D1 | Chat **off** for launch | HD44 |
| D2 | Publish the **existing export** and say it is not current. Waives `AXW14` for this launch only. No Blind Test accuracy claim | HD41 |
| D4 | **Keep the published models.** Upload no local model files | HD42 |
| D7 | Engineer view: **counts instead of the survival curve** | HD43 |
| Blind Test | **Stays on hold** until its wording and the model mismatch are resolved. No accuracy claim | HD45 |
| D3, D5 | Not needed for this launch (no rebuild, chat off) | |

The user also authorised publishing the existing data and deploying the app for this release, after the safeguards: verify destination and files, back up the live data and verify it, use staging, check the live site. No push to `main`, no rebuild, no model upload, no Worker secret or deploy.

## What changed in the app for these rulings

- Engineer tyre page shows four counts; the curve, its Kaplan-Meier code and chart are removed; its copy and docs page are updated.
- Every page shows "This data is not current", with the export date read from the manifest it loads.
- **Blind Test is on hold** (confirmed by the owner, HD45): the route shows a short notice with no predictions or scores. To restore, export `./page` again in `features/blind-test-scoreboard/index.ts` and restore `season` in `routeParams.ts`. `page.tsx` and its neighbours still hold the old "2026 is the blind test" wording: fix it first.
- Wording removed or corrected: Blind Test descriptions in nav and search, "races it never saw", "2026 is the blind test ... as races are added" on Model Metrics, the 2024 fold year (published card: 2025), "this season", "as they come in", "may be mid-update".

The release scripts were changed on 2026-11-29 (uncommitted) and first ran against the real bucket on 2026-11-30 (backup, publish to staging, promote; rollback not run). Evidence: [`_evidence/release-2026-11-29/`](../_evidence/release-2026-11-29/). The decision notes below describe the state before the release.

## Decision background (ruled above)

| # | Decision | Recommendation |
| --- | --- | --- |
| D1 | Chat at launch: off, beta or on | **Off.** Revisit after a live test |
| D2 | Which data to publish: the existing local export, or a rebuild | **Existing export** (needs the `AXW14` waiver). A rebuild cannot be published yet |
| D3 | Frozen label baseline (needed for a rebuild only) | Re-freeze **after** 2020 round 1 and 2026 are fixed |
| D4 | Which models to publish | **Keep the published set.** Upload no model files |
| D5 | Assistant evaluation bar (only if chat is not off) | Amend the question hash, then run it on the live model |
| D6 | Fix the publish and promote scripts (step 1) | **Done in the working tree.** Review and commit it |
| D7 | Tyre survival curve in Engineer view | **Hide the curve and show counts**, as Fan view does |

### D1: chat

- It can still show wrong sentences (history entry 2026-11-29, agent-reported). It has never run against Workers AI.
- The Worker has no secrets (`wrangler secret list` returned `[]`). The published data has no assistant files (`data/assistant/catalogue.json` is 404).
- Ship-blocker `AXW1` is open: it clears only when `AX-20` (the launch run) lands. `board.py --ship` exits 1.
- A build with the flag off has no launcher, dialog or assistant request (browser test passed on a published-data build).

### D2: data

- Published now: version `b9fbd7092b43b6dc`, generated 2026-10-03. One of its 439 files is missing: `data/ml/mart_degradation_predictions/2025.parquet`.
- Local export: version `9d63465963018ec5`, exported 2026-11-08. All 60 routes load on it in both views with no error screen.
- Against the local export, the published data lacks columns in `int_field_pace_curve`, `fct_stint_features`, `dim_circuits`, `dim_constructors` and `mart_corner_skill_driver`.
- The live app does not read the CDN at all (see Status), so publishing data cannot affect or fix it.
- Against the local export: watch `AXW14` says not to publish from it as if current. It was built on the pre-2026-11-14 Bronze and predates the tyre-adjusted teammate gap and TX-34. Publishing it needs an explicit waiver.
- For a rebuild: a trial on 2026-11-29 shows `make dbt-dev-full` fails, so `make app-data` would refuse to export. See below and [rebuild-trial.md](../_evidence/release-2026-11-29/rebuild-trial.md).
- The existing export loads all 60 routes in both views with the app changes of 2026-11-29. Publishing it also replaces the published prediction table, which is **v11**, with a v14 one.

**What blocks a rebuild** (agent trial, not re-run): a missing `data/fits/degradation_isotonic.parquet` that the build needs before it can create it; 2026 in Bronze but not in the seeds (15 tests); corrupt 2020 round 1 Bronze; two fixture-only tests and one 2018 lap failing; the frozen labels; and an export that silently drops Blind Test unless `make ml-predict` and `scripts/driver_network_rating.py` run first. A passing build takes about 46 minutes and used about 24 GB of memory.

### D3: frozen label baseline

Compared on scratch copies: the 2026-11-14 archive warehouse (matches the seed on all 2018 to 2024 rows) against a 2026-11-28 scratch build (same season figures as the 2026-11-24 build). All seven seasons exceed the 0.001 s tolerance.

| Season | Labelled laps, seed → now | Mean (s), seed → now | Mean from the drift filter alone |
| --- | --- | --- | --- |
| 2018 | 11,282 → 11,261 | 0.0441 → 0.0992 | +0.046 |
| 2019 | 14,561 → 14,561 | -0.1799 → -0.1716 | +0.002 |
| 2020 | 9,383 → 9,129 | -0.0825 → -0.0723 | +0.003 |
| 2021 | 14,260 → 14,260 | 0.0028 → -0.0330 | -0.028 |
| 2022 | 10,941 → 10,941 | -0.0435 → -0.0614 | -0.015 |
| 2023 | 12,654 → 12,682 | -0.2941 → -0.3162 | -0.018 |
| 2024 | 15,069 → 15,038 | -0.1878 → -0.1581 | +0.001 |

- **Drift filter.** `int_lap_residual_stint_detrend` now fits on clean laps only (comment dated 2026-11-19, committed `e45ed0c` on 2026-11-21). Applied to the old data alone it produces the last column: most of the 2018 and 2021 to 2023 moves.
- **2019, 2020 and 2024** move mainly because inputs changed on the new build. By component, 2019 is mostly base track pace; 2020 and 2024 are mostly the per-stint drift slope, with base track pace and compound. Not traced to commits.
- **Laps lost:** 2018 round 14 (641, absent from the new Bronze, gap accepted under HD15/HD24); 2020 round 1 (all 301: 216 now have no base-pace cell, 85 laps are absent; the trial found **corrupt Bronze**, lap times shifted about 347 s against the other streams; re-ingest it or record a gap); 2024 round 2 (31) and 2025 round 12 (12), thin base-pace cell.
- HD24 (2026-11-18) accepted the Bronze label shift. It predates the filter, and the seed was never re-taken.
- If accepted: bump the label version, re-take `transform/seeds/label_stability_baseline.csv` from the final full build, and note it in `transform/seeds/schema.yml` (the test header requires this).

### D4: models

| | Published | Local `ml/models` |
| --- | --- | --- |
| Version label | v14 | v14 |
| Manifest generated | 2026-09-22 | 2026-10-16 |
| Training / holdout seasons | 2018 to 2025 / 2026 | 2018 to 2025 / 2026 |
| Features and encoders | identical | identical |
| In-browser inference test | passed | not run (`app/public/models` has no `.onnx`) |

- They predict differently. On 22,760 laps of 2025: median absolute gap 1.01 s on the p50 degradation forecast; the top cliff class differs on 31.8% of laps.
- **The published prediction table is v11** (predicted 2026-09-05), so Blind Test on the live site and the simulator's v14 models already differ. The local export's table is v14 (predicted 2026-09-22).
- Neither choice makes the two pages agree exactly. On the old export's features the published ONNX matches its table's cliff class on 64% to 76% of laps; against a rebuilt table scored with local boosters the class differs on 36%. Scoring the table with the published ONNX would need a small new script. (Agent trial; its control reproduced the local boosters' table with local ONNX on 161,406 laps.)
- **Keep the published models by setting `SKIP_MODELS=1` on publish and promote.** `app/public/models` holds the local `manifest.json` and no `.onnx`, so publish refuses without it. The app does not check the hashes.
- `flag_chance_lookup.json` is local only (`models/flag_chance_lookup.json` is 404 on the CDN). Skipping models leaves it unpublished, and the app then hides the flag-chance line. It was not checked whether the local lookup suits the published models; both are labelled v14.
- HD24 already schedules a retrain on 2018 to 2024 after launch (ML-01).

### D5: evaluation bar

- `bar.json` records question hash `7466b286…` (79 questions, matches HEAD). The working tree has 83 questions, hash `781ebde5…`, so the runner refuses until `--amend "<reason>"`. Thresholds stay: grounded 100%, refusals 100%, right tool 95%, at most 18,000 tokens, human read of 10.
- `grade.ts` also changed in this tree. The evidence folder holds only a stub baseline, no real-model run.
- The `eval.node` failure predates this work: it fails the same way on a clean copy of HEAD. The test still lists `oc-wins-VER-2023` as unanswerable, although the 2026-11-08 amendment pointed it at `season.results`.

## Do not do these

- **Do not deploy an `app/dist` made by `pnpm build` or `make app-build`.** `app/.env.local` sets `VITE_DATA_BASE=""` and a localhost Worker, and Hosting ignores `data/**` and `models/**`, so that site would have no data. Use `make app-build-prod` (step 10).
- Do not run `make app-deploy` or `make app-publish`: both publish straight to production. Go through staging.
- The new `smoke_cdn.sh` checks every file the manifest names. Production passes it since 2026-11-30.
- Pushing to `main` runs release-please and CI, and Mintlify's bot deploys docs (environment "staging - docs"; whether that is the public site was not checked). `deploy.yml` and `pipeline.yml` skip today because the repository has no variables. Merging release PR #26 publishes a release. `deploy.yml` is set to run on that, although GitHub does not start workflows from a release made with the default workflow token.

## Release steps (chat off)

| Step | State on 2026-11-30 |
| --- | --- |
| 0. Review and commit | **Open (owner).** Commit new and changed app files together; leave out `app/tsconfig.app.tsbuildinfo`. CI on `main` was already failing before this work (`dbt-build`, `osv-scan` on `73171a1`) |
| 1. Fix publish and promote scripts | Done in the working tree |
| 2. Check the existing export (do not run `make app-data`) | Done |
| 3. Install and sign in to `gcloud` | Done |
| 4. `make app-backup` | Done: `backup-20261129T200723Z` |
| 5. Keep published models (`SKIP_MODELS=1`) | Done |
| 6. `SKIP_MODELS=1 make app-publish-staging` | Done |
| 7. Verify staging | Done: 650 of 650 identical |
| 8. Browser suite and page sweep on staging | Done: passed |
| 9. `SKIP_MODELS=1 make app-promote` | Done 2026-11-29 21:37 UTC |
| 10. `make app-build-prod` | Done |
| 11. `firebase deploy --only hosting:app --project off-the-pace` | Done 2026-11-29 21:52 UTC |
| 12. Check the live site | Done: passed in Chromium and WebKit; Firefox not tested |
| 13. Second deploy: internal wording removed, simulator model-match figure corrected | Done 2026-11-30 08:18 UTC; checked in Chromium |

### Rollback

App, to undo the second deploy: `firebase hosting:clone off-the-pace@41730f745efb5d90 off-the-pace:live --project off-the-pace` (not run).

Data: commands in [release-run-2026-11-30.md](../_evidence/release-2026-11-29/release-run-2026-11-30.md#rollback). Restore data files from the backup, then the manifest: `make app-rollback` restores only the manifest, and the files were overwritten in place. A data rollback under the new app brings back a Field Pace error and missing driver names.

## Extra steps if chat is on or beta

All **APPROVAL**. Do steps 1 to 9 first, since chat needs the published assistant files.

1. Resolve or explicitly waive `AXW1`.
2. In `worker/`: `npx wrangler secret put TICKET_SECRET`, `TURNSTILE_SECRET` and `ADMIN_TOKEN`.
3. Create the Turnstile site and secret keys. Confirm `ALLOWED_ORIGINS` in `worker/wrangler.jsonc` (only `https://off-the-pace.web.app` today) and the caps (10,000 neurons a day, 3 questions per visitor). The file calls this Worker the preview environment.
4. `npm run gen-tools:check`, then `npx wrangler deploy` (last deployed version `7c68c23a`, older than the current prompt and tools).
5. Replace `WORKER_HOST_PLACEHOLDER` in `firebase.json` (the policy is report-only, so it does not block).
6. Live test: `assistant-launch.e2e.ts` with `ASSISTANT_E2E_ENDPOINT`, then the evaluation (D5). Both spend the daily allowance.
7. `make app-build-prod` always builds with chat off. For chat on, run `cd app && pnpm build` with `VITE_DATA_BASE=https://storage.googleapis.com/off-the-pace-cdn`, `VITE_ASSISTANT_ENABLED=true`, `VITE_ASSISTANT_WORKER_URL=<worker>/v1/chat` and `VITE_TURNSTILE_SITE_KEY` set, and check that `grep -l localhost:8788 dist/assets/*.js` prints nothing.
8. Rollback: `POST /admin/pause`, or `npx wrangler rollback`, or redeploy the app with the flag off.

## Open risks after this run

The full list is in [release-run-2026-11-30.md](../_evidence/release-2026-11-29/release-run-2026-11-30.md#open-risks). Act on these first:

- Commit the released source.
- The published assistant card files still carry developer wording in `held_reason` (public downloads, not shown on pages); changing it needs a data re-export and publish.
- Blind Test and model mismatch unresolved; prediction files stay downloadable.
- Public docs still describe a blind test; "ML models beat baseline" claims remain.
- Change the exposed F1 password.

## Worker probe

[worker-probe.md](../_evidence/release-2026-11-29/worker-probe.md). Not needed with chat off; not ready for chat on.

## Known failures that do not block by themselves

- 1 chat drawer browser test: nothing produces a `race_lost.component` card, in HEAD's cards or this tree's.
- `docs-drift` before the app fixes: 43 OK, 6 FAIL (model and test counts, nav), 8 need review. `docs/app/` pages for tyre cliff survival, wet race specialist and driver workload no longer match the app.
- The ONNX browser test fails on a local-data build only, for lack of local `.onnx` files.
