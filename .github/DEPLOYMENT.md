# Deployment & Release Runbook

How _Off The Pace_ ships. Implements Phase 2 (Release engineering & CD) of
`SYSTEM_DESIGN_AUDIT.md`: turn the laptop `make app-deploy` into a keyless, staged,
rollback-able pipeline.

## Architecture in one paragraph

The app bundle (`app/dist`) is **pure code** it reads all data/models from the GCS CDN
(`gs://off-the-pace-cdn`) at runtime, keyed by a build-time `VITE_DATA_BASE`. So a **code
deploy runs entirely in CI**. The **data export needs the 6 GB warehouse**, which is not in
CI, so producing + publishing data is an operator/orchestration step (Phase 4) that runs
*before* a release. CI then validates that data in **staging**, promotes it to **prod**, and
deploys the code.

```
 operator / Phase-4 pipeline                 CI (deploy.yml, on release)
 ───────────────────────────                 ───────────────────────────
 make app-data app-models                    smoke staging  ─┐
 make app-publish-staging   ──► gs://…/staging/data           ├─ promote staging→prod (atomic manifest flip)
                                                              ├─ firebase deploy (code)
                                              ◄── prod ───────┘  smoke prod
```

## One-time setup (cloud an admin does this once)

CI authenticates to GCP with **Workload Identity Federation** no long-lived JSON key.

1. **Provision WIF** (creates the pool/provider locked to this repo, a least-privilege deploy
   service account, and the impersonation binding):
   ```bash
   bash scripts/setup_wif.sh
   ```
   It prints two values. Store them as **repository Actions _variables_** (Settings → Secrets
   and variables → Actions → **Variables**, not Secrets they are not sensitive):

   | Variable | Value |
   |---|---|
   | `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/<num>/locations/global/workloadIdentityPools/github-pool/providers/github-provider` |
   | `GCP_DEPLOY_SERVICE_ACCOUNT` | `gh-deploy@off-the-pace.iam.gserviceaccount.com` |
   | `FIREBASE_PROJECT` | `off-the-pace` (optional; defaults to this) |
   | `PROD_SITE_URL` | e.g. `https://off-the-pace.web.app` (optional; enables the prod site smoke) |

   Until `GCP_WORKLOAD_IDENTITY_PROVIDER` is set, `deploy.yml` and `preview.yml` **skip**
   (their job `if:` guards on it), so releases won't show a red deploy before setup.

2. **Enable GCS object versioning** on the bucket (makes data rollback restore real bytes,
   not just the pointer see Rollback):
   ```bash
   gcloud storage buckets update gs://off-the-pace-cdn --versioning
   ```
   This is codified in Phase 6 (Terraform); the command above is the interim.

## Cutting a release

Versioning is automated by **release-please** (`release-please.yml`), driven by
[Conventional Commits](https://www.conventionalcommits.org/) on `main`.

1. Land work on `main` with conventional commit subjects (`feat:`, `fix:`, `perf:`, …).
2. release-please keeps an open **"chore: release X.Y.Z"** PR with the computed version and a
   generated `CHANGELOG.md`. Review it.
3. **Publish the data first** (operator, from a machine with the warehouse):
   ```bash
   make app-data app-models      # export warehouse → app/public/data, copy ONNX
   make app-publish-staging      # → gs://…/staging/data  (SKIP_MODELS=1 for data only)
   make app-smoke ENV=staging    # request every file the staging manifest names
   make app-backup               # copy prod data + models to backup-<stamp>/ before promoting
   ```
4. **Merge the release PR.** That tags the release and publishes a GitHub Release, which
   triggers `deploy.yml`: it smokes staging → builds the app → **promotes staging→prod** →
   `firebase deploy` → smokes prod.

`make app-deploy` (the all-in-one laptop path) publishes straight to production with no
staging step prefer the pipeline.

## What the release scripts refuse to do

| Step | Stops when |
|---|---|
| `publish_cdn.sh` | The local export lacks a file its manifest names; `models/` does not match `models/manifest.json` (a listed `.onnx` is missing or its sha256 differs); the old prod manifest cannot be archived; a file the new manifest names is not served after upload (the manifest is then left unchanged). |
| `promote_cdn.sh` | Staging fails the smoke; `staging/models` does not match its manifest; a file the new manifest names is not served from prod (the manifest is then left unchanged). |
| `smoke_cdn.sh` | Any file the published manifest names is missing (`scripts/check_cdn_files.py`). |

Publish and promote copy `data/{dimensions,facts,intermediates,marts,ml,assistant}`. The check
before the manifest flip tests that files exist, not what they contain, and a stopped run leaves
the files it already copied in place.

**Keeping the published models:** `SKIP_MODELS=1 make app-publish-staging` and
`SKIP_MODELS=1 make app-promote` (or `--skip-models`) upload and copy nothing under `models/`,
including `flag_chance_lookup.json` and `model_card.json`.

## Production build

Do not deploy the output of `pnpm build` / `make app-build` from a laptop: `app/.env.local`
applies to it and can point the app at local data and a local Worker.

```bash
make app-build-prod                      # → app/dist, the folder firebase.json deploys
make app-build-prod PROD_OUT=/some/dir   # build elsewhere
scripts/build_app_prod.sh --check-only   # re-check app/dist without building
```

It sets `VITE_DATA_BASE` to the CDN, `VITE_ASSISTANT_ENABLED=false` and an empty Worker URL and
Turnstile key. It deletes the build and fails if the bundle mentions `localhost:8788`, does not
name the CDN, or holds source maps under `assets/`. `make app-deploy` uses it. Set
`VITE_SENTRY_DSN` in the environment if error tracking is wanted.

## Preview deploys

Every app PR (`preview.yml`) builds against the **staging** data prefix and deploys to a
Firebase preview channel `pr-<n>`, posting the shareable URL as a PR comment (expires 7 days).
Fork PRs are skipped (no WIF access).

## Rollback

Prod's data version pointer is the `version` field in `_manifest.json`. A prod publish and a
promotion both archive the prod manifest they replace to `gs://…/data/manifest-archive/`
(re-publishing the live version adds no archive).

```bash
make app-rollback                       # restore the immediately previous manifest
make app-rollback TO=_manifest.<stamp>.<ver>.json   # restore a specific archived manifest
scripts/rollback_cdn.sh --list          # list archived manifests
```

**What rollback restores:** the version pointer (which tables + which `?v=` cache-bust keys
the app loads). Because publish overwrites parquet objects **in place**, the parquet *bytes*
are only recoverable from a **backup** (below) or, with **object versioning on** (step 2 above),
from the prior generations:
```bash
# inspect generations, then restore the pre-incident one:
gcloud storage ls --all-versions gs://off-the-pace-cdn/data/marts/<table>.parquet
gcloud storage cp gs://…/<table>.parquet#<generation> gs://…/<table>.parquet
```

### Backup and restore

Run before any publish or promote. It writes only under a new `backup-<UTC stamp>/` prefix,
outside `data/`, and fails unless every source object is listed in the copy.

```bash
make app-backup DRY_RUN=1    # preview
make app-backup              # note the printed gs://off-the-pace-cdn/backup-<stamp>
```

To restore, copy the data files first and the manifest last:

```bash
B=gs://off-the-pace-cdn; S=backup-<stamp>
gcloud storage rsync -r --checksums-only --exclude='^_manifest\.json$' $B/$S/data $B/data
gcloud storage rsync -r --checksums-only $B/$S/models $B/models   # only if models were replaced
gcloud storage cp $B/$S/data/_manifest.json $B/data/_manifest.json \
  --cache-control="no-cache, max-age=0"
make app-smoke
```

Nothing is deleted, so files added after the backup stay in the bucket, unreferenced. Backups are
public like the rest of the bucket, are not expired by `infra/gcs_lifecycle.json`, and are removed
by hand.

### Code rollback

A **code** rollback re-releases an earlier Hosting version (Firebase keeps them): either
Firebase console → Hosting → release history → Rollback, or
`firebase hosting:clone off-the-pace@<versionId> off-the-pace:live --project off-the-pace`
(version ids: `firebase hosting:channel:list --site off-the-pace --json`; the clone command has not
been run for this site). Re-deploying a prior tag also works. The CLI has no `hosting:rollback`.

## Workflows at a glance

| Workflow | Trigger | Does |
|---|---|---|
| `release-please.yml` | push to `main` | Maintain release PR + CHANGELOG; tag on merge |
| `deploy.yml` | release published / manual | Smoke staging → promote → firebase deploy → smoke prod |
| `preview.yml` | app PR | Build vs staging data → preview channel + PR comment |

## Local equivalents

```bash
make app-publish-staging   # publish_cdn.sh --env staging
make app-smoke ENV=staging # smoke_cdn.sh --env staging
make app-backup            # backup_cdn.sh  (prod → backup-<stamp>/)
make app-promote           # promote_cdn.sh  (staging → prod, atomic)
make app-rollback          # rollback_cdn.sh --previous
make app-build-prod        # build_app_prod.sh  (deployable app/dist)
```
