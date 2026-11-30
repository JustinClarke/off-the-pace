#!/usr/bin/env bash
#
# Publish the exported app data + model artefacts to the GCS CDN bucket that the
# live React app reads from (see app/src/data/manifest.ts → DATA_CDN_BASE).
#
# The app fetches EVERYTHING manifest, parquet, ONNX from this bucket, even
# in local dev. `make app-data` only writes to app/public/data/ on disk; nothing
# reaches the running app until those files are synced here.
#
# Staging vs prod:
#   --env prod     (default) publishes to the bucket root: <bucket>/data, <bucket>/models
#   --env staging            publishes under a staging/ prefix: <bucket>/staging/data, …
# Preview builds point VITE_DATA_BASE at the staging prefix, so a bad export can be smoke-
# tested in staging and never reaches prod until promote_cdn.sh copies it across.
#
# Safety properties:
#   • No deletes. We sync without --delete-unmatched-destination-objects so objects the
#     local export does not hold (data/manifest-archive/, older files) are preserved.
#   • Refuses before uploading anything if the local export lacks a file its manifest
#     names, or if models/ does not match models/manifest.json (every listed .onnx
#     present with the listed sha256). --skip-models leaves published models alone.
#   • A prod publish first archives the live manifest to data/manifest-archive/, so
#     rollback_cdn.sh --previous returns to the version being replaced. Data files are
#     overwritten in place: run backup_cdn.sh first if their bytes must be recoverable.
#   • Manifest goes last, with no-cache, and only after every file it names answers over
#     HTTP at the destination.
#   • Data parquet gets a short max-age (default 300s) so a schema change can't
#     be masked by hour-long edge caching (the failure mode we hit on 2026-06-11).
#
# Usage:
#   scripts/publish_cdn.sh                       # prod; export must have run (make app-data)
#   scripts/publish_cdn.sh --env staging         # publish to the staging prefix
#   scripts/publish_cdn.sh --dry-run             # show what would change, upload nothing
#   scripts/publish_cdn.sh --skip-models         # data only (or SKIP_MODELS=1)
#   CDN_BUCKET=gs://other-bucket scripts/publish_cdn.sh
#
# Overrides: CDN_BASE (public URL of the bucket), APP_PUBLIC_DIR (default app/public).
# Requires: gcloud CLI authenticated with write access to the bucket.

set -euo pipefail

CDN_BUCKET="${CDN_BUCKET:-gs://off-the-pace-cdn}"
DATA_CACHE_CONTROL="${DATA_CACHE_CONTROL:-public, max-age=300}"
MANIFEST_CACHE_CONTROL="${MANIFEST_CACHE_CONTROL:-no-cache, max-age=0}"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/cdn_common.sh
source "$ROOT/scripts/cdn_common.sh"
PY="${PYTHON:-python3.14}"
CDN_BASE="${CDN_BASE:-https://storage.googleapis.com/${CDN_BUCKET#gs://}}"

# ── Args ─────────────────────────────────────────────────────────────────────────
ENV="prod"
DRY_RUN=""
SKIP_MODELS="${SKIP_MODELS:-}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --env) ENV="${2:?--env needs prod|staging}"; shift 2 ;;
    --dry-run) DRY_RUN="--dry-run"; shift ;;
    --skip-models) SKIP_MODELS=1; shift ;;
    *) echo "❌  unknown arg: $1" >&2; exit 2 ;;
  esac
done

case "$ENV" in
  prod)    PREFIX="" ;;
  staging) PREFIX="staging/" ;;
  *) echo "❌  --env must be prod or staging (got '$ENV')" >&2; exit 2 ;;
esac

[[ -n "$DRY_RUN" ]] && echo "── DRY RUN: no objects will be written ──"

PUBLIC_DIR="${APP_PUBLIC_DIR:-$ROOT/app/public}"
DATA_DIR="$PUBLIC_DIR/data"
MODELS_DIR="$PUBLIC_DIR/models"
DATA_DEST="$CDN_BUCKET/${PREFIX}data"
MODELS_DEST="$CDN_BUCKET/${PREFIX}models"

# ── Preflight ──────────────────────────────────────────────────────────────────
if ! command -v gcloud >/dev/null 2>&1; then
  echo "❌  gcloud CLI not found. Install: https://cloud.google.com/sdk/docs/install" >&2
  exit 1
fi

if [[ ! -f "$DATA_DIR/_manifest.json" ]]; then
  echo "❌  $DATA_DIR/_manifest.json not found. Run 'make app-data' first." >&2
  exit 1
fi

echo "── checking the local export is complete ──"
if ! "$PY" "$ROOT/scripts/check_cdn_files.py" --local "$PUBLIC_DIR"; then
  echo "❌  the local export is missing files its manifest names. Nothing uploaded." >&2
  exit 1
fi

UPLOAD_MODELS=""
if flag_on SKIP_MODELS "$SKIP_MODELS"; then
  echo "── models: skipped on request; the published models stay as they are ──"
elif [[ -d "$MODELS_DIR" ]]; then
  echo "── checking models against models/manifest.json ──"
  if ! "$PY" "$ROOT/scripts/check_models.py" "$MODELS_DIR"; then
    echo "❌  refusing to upload $MODELS_DIR. Nothing uploaded." >&2
    echo "    Restore the matching files (make app-models), or publish data only:" >&2
    echo "    --skip-models (SKIP_MODELS=1 with make)." >&2
    exit 1
  fi
  UPLOAD_MODELS=1
else
  echo "── models: no $MODELS_DIR; nothing to upload ──"
fi

if ! gcloud storage ls "$CDN_BUCKET" >/dev/null 2>&1; then
  echo "❌  Cannot access $CDN_BUCKET. Check 'gcloud auth login' and bucket permissions." >&2
  exit 1
fi

ACCT="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null || echo '?')"
echo "  env:      $ENV"
echo "  bucket:   $CDN_BUCKET"
echo "  dest:     $DATA_DEST"
echo "  account:  $ACCT"
echo "  source:   $DATA_DIR"
echo

LOCAL_VERSION="$(manifest_version < "$DATA_DIR/_manifest.json")"

# ── 1. Archive the live manifest before anything is overwritten (prod only) ──────
if [[ "$ENV" == "prod" ]]; then
  archive_prod_manifest "$DATA_DEST" "$LOCAL_VERSION" "$DRY_RUN"
fi

# ── 2. Sync data subdirs (no delete; preserves dest-only objects) ────────────────
# Manifest is uploaded separately, last, so exclude it from the dir sync.
CACHE_TARGETS=()
for sub in $CDN_DATA_SUBDIRS; do
  if [[ -d "$DATA_DIR/$sub" ]]; then
    echo "── syncing data/$sub ──"
    gcloud storage rsync -r $DRY_RUN \
      "$DATA_DIR/$sub" "$DATA_DEST/$sub"
    CACHE_TARGETS+=("$DATA_DEST/$sub/**")
  fi
done

# ── 3. Sync ONNX model artefacts (checked above) ─────────────────────────────────
# The app loads models from ${DATA_CDN_BASE}/models (see app/src/ml/manifest.ts →
# MODELS_BASE), i.e. the <env> models/ prefix, NOT under data/.
if [[ -n "$UPLOAD_MODELS" ]]; then
  echo "── syncing models/ ──"
  gcloud storage rsync -r $DRY_RUN \
    "$MODELS_DIR" "$MODELS_DEST"
fi

# ── 4. Apply cache-control to data files (short max-age, no hour-long staleness) ──
if [[ -z "$DRY_RUN" && ${#CACHE_TARGETS[@]} -gt 0 ]]; then
  echo "── setting cache-control on data files → '$DATA_CACHE_CONTROL' ──"
  gcloud storage objects update "${CACHE_TARGETS[@]}" \
    --cache-control="$DATA_CACHE_CONTROL" --quiet >/dev/null
fi

# ── 5. Every file the new manifest names must be served before it goes live ───────
PUBLIC_BASE="$CDN_BASE${PREFIX:+/${PREFIX%/}}"
if [[ -z "$DRY_RUN" ]]; then
  echo "── checking every file the new manifest names at $PUBLIC_BASE ──"
  if ! "$PY" "$ROOT/scripts/check_cdn_files.py" "$PUBLIC_BASE" --manifest "$DATA_DIR/_manifest.json"; then
    echo "❌  $ENV manifest NOT updated: files it names are not being served." >&2
    echo "    Data files already uploaded stay in place. Re-run publish, or restore from a backup" >&2
    echo "    (.github/DEPLOYMENT.md → Rollback)." >&2
    exit 1
  fi
fi

# ── 6. Upload manifest LAST, no-cache (version pointer must never be stale) ──────
echo "── uploading _manifest.json (last, no-cache) ──"
if [[ -z "$DRY_RUN" ]]; then
  gcloud storage cp \
    "$DATA_DIR/_manifest.json" "$DATA_DEST/_manifest.json" \
    --cache-control="$MANIFEST_CACHE_CONTROL" --quiet
  VERSION="$(gcloud storage cat "$DATA_DEST/_manifest.json" | manifest_version)"
  echo
  echo "  ✅  Published to $ENV. Live manifest version: $VERSION"
  if [[ "$ENV" == "staging" ]]; then
    echo "      Smoke it:  scripts/smoke_cdn.sh --env staging"
    echo "      Promote:   scripts/promote_cdn.sh"
  else
    echo "      Hard-refresh the app (Cmd+Shift+R) to bypass any cached copy."
  fi
else
  echo "  (dry-run) would upload $DATA_DIR/_manifest.json → $DATA_DEST/_manifest.json"
fi
