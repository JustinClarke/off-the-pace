#!/usr/bin/env bash
#
# Promote the staging CDN revision to prod.
# Run this only AFTER scripts/smoke_cdn.sh --env staging passes, so a bad export can never
# reach prod un-smoked.
#
# Sequence (mirrors publish_cdn.sh's safety order):
#   1. Smoke staging (unless --skip-smoke) refuse to promote a broken staging revision.
#   2. Unless --skip-models, check staging/models against its manifest.json (every listed
#      .onnx present with the listed sha256) before anything in prod is touched.
#   3. Archive the current prod manifest → data/manifest-archive/ so rollback_cdn.sh can
#      restore the prior version pointer in one command.
#   4. Copy staging/data → data and staging/models → models (parquet/ONNX first).
#   5. Check that every file the staging manifest names is served from prod.
#   6. Flip the prod manifest LAST (no-cache) the atomic cutover.
#
# Note on durable rollback: parquet objects are overwritten in place, so the manifest-archive
# restores the *pointer* but not prior parquet *bytes*. Run backup_cdn.sh first, or enable GCS
# object versioning on the bucket (see .github/DEPLOYMENT.md → Rollback), for content rollback.
#
# Usage:  scripts/promote_cdn.sh [--skip-smoke] [--skip-models] [--dry-run]
#         SKIP_MODELS=1 is the same as --skip-models (published prod models stay as they are).

set -euo pipefail

CDN_BUCKET="${CDN_BUCKET:-gs://off-the-pace-cdn}"
DATA_CACHE_CONTROL="${DATA_CACHE_CONTROL:-public, max-age=300}"
MANIFEST_CACHE_CONTROL="${MANIFEST_CACHE_CONTROL:-no-cache, max-age=0}"
CDN_BASE="${CDN_BASE:-https://storage.googleapis.com/${CDN_BUCKET#gs://}}"

SKIP_SMOKE=""
SKIP_MODELS="${SKIP_MODELS:-}"
DRY_RUN=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-smoke) SKIP_SMOKE=1; shift ;;
    --dry-run) DRY_RUN="--dry-run"; shift ;;
    --skip-models) SKIP_MODELS=1; shift ;;
    *) echo "❌  unknown arg: $1" >&2; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/cdn_common.sh
source "$ROOT/scripts/cdn_common.sh"
PY="${PYTHON:-python3.14}"
STAGING_DATA="$CDN_BUCKET/staging/data"
STAGING_MODELS="$CDN_BUCKET/staging/models"
PROD_DATA="$CDN_BUCKET/data"
PROD_MODELS="$CDN_BUCKET/models"

command -v gcloud >/dev/null 2>&1 || { echo "❌  gcloud not found" >&2; exit 1; }
gcloud storage ls "$STAGING_DATA/_manifest.json" >/dev/null 2>&1 || {
  echo "❌  no staging manifest at $STAGING_DATA/_manifest.json publish staging first." >&2; exit 1; }

# 1. Smoke staging
if [[ -z "$SKIP_SMOKE" ]]; then
  echo "── smoke staging before promote ──"
  CDN_BASE="$CDN_BASE" "$ROOT/scripts/smoke_cdn.sh" --env staging
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# One copy of the staging manifest: the one checked below is the one that goes live.
gcloud storage cat "$STAGING_DATA/_manifest.json" > "$WORK/_manifest.json"
STAGING_VERSION="$(manifest_version < "$WORK/_manifest.json")"
echo "  promoting staging version: $STAGING_VERSION"

# 2. Check staging models before anything in prod is touched
PROMOTE_MODELS=""
if flag_on SKIP_MODELS "$SKIP_MODELS"; then
  echo "── models: skipped on request; the published prod models stay as they are ──"
elif gcloud storage ls "$STAGING_MODELS" >/dev/null 2>&1; then
  echo "── checking staging/models against its manifest.json ──"
  mkdir "$WORK/models"
  gcloud storage cp "$STAGING_MODELS/manifest.json" "$WORK/models/manifest.json" --quiet || true
  while IFS= read -r onnx; do
    [[ -n "$onnx" ]] || continue
    gcloud storage cp "$STAGING_MODELS/$onnx" "$WORK/models/$onnx" --quiet </dev/null || true
  done < <("$PY" "$ROOT/scripts/check_models.py" "$WORK/models" --list 2>/dev/null)
  if ! "$PY" "$ROOT/scripts/check_models.py" "$WORK/models"; then
    echo "❌  refusing to promote: $STAGING_MODELS is not consistent. Prod is unchanged." >&2
    echo "    Re-publish staging models, or promote data only: --skip-models (SKIP_MODELS=1 with make)." >&2
    exit 1
  fi
  if gcloud storage cat "$PROD_MODELS/manifest.json" > "$WORK/prod-models-manifest.json" 2>/dev/null \
     && cmp -s "$WORK/models/manifest.json" "$WORK/prod-models-manifest.json"; then
    echo "  staging and prod model manifests are identical"
  else
    echo "  ⚠ staging model manifest differs from prod: this promote REPLACES the prod models"
  fi
  PROMOTE_MODELS=1
else
  echo "── models: nothing at $STAGING_MODELS ──"
fi

# 3. Archive the current prod manifest (if any)
archive_prod_manifest "$PROD_DATA" "$STAGING_VERSION" "$DRY_RUN"

# 4. Copy staging data + models → prod (no delete; parquet/ONNX before the manifest flip)
CACHE_TARGETS=()
for sub in $CDN_DATA_SUBDIRS; do
  if gcloud storage ls "$STAGING_DATA/$sub" >/dev/null 2>&1; then
    echo "── promote data/$sub ──"
    gcloud storage rsync -r $DRY_RUN "$STAGING_DATA/$sub" "$PROD_DATA/$sub"
    CACHE_TARGETS+=("$PROD_DATA/$sub/**")
  fi
done
if [[ -n "$PROMOTE_MODELS" ]]; then
  echo "── promote models/ ──"
  gcloud storage rsync -r $DRY_RUN "$STAGING_MODELS" "$PROD_MODELS"
fi

if [[ -z "$DRY_RUN" && ${#CACHE_TARGETS[@]} -gt 0 ]]; then
  echo "── setting cache-control on data files → '$DATA_CACHE_CONTROL' ──"
  gcloud storage objects update "${CACHE_TARGETS[@]}" \
    --cache-control="$DATA_CACHE_CONTROL" --quiet >/dev/null
fi

# 5. Every file the new manifest names must be served from prod before it goes live
if [[ -z "$DRY_RUN" ]]; then
  echo "── checking every file the new manifest names at $CDN_BASE ──"
  if ! "$PY" "$ROOT/scripts/check_cdn_files.py" "$CDN_BASE" --manifest "$WORK/_manifest.json"; then
    echo "❌  prod manifest NOT updated: files it names are not being served." >&2
    echo "    Data files already copied stay in place. Fix staging and promote again, or restore" >&2
    echo "    from a backup (.github/DEPLOYMENT.md → Rollback)." >&2
    exit 1
  fi
fi

# 6. Flip the prod manifest LAST
echo "── flipping prod manifest → $STAGING_VERSION (last, no-cache) ──"
if [[ -z "$DRY_RUN" ]]; then
  gcloud storage cp "$WORK/_manifest.json" "$PROD_DATA/_manifest.json" \
    --cache-control="$MANIFEST_CACHE_CONTROL" --quiet
  echo "  ✅  Promoted. Prod manifest version: $STAGING_VERSION"
else
  echo "  (dry-run) would flip prod manifest to $STAGING_VERSION"
fi
