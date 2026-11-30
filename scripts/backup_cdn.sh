#!/usr/bin/env bash
#
# Copy the live prod data (and models) to a dated backup prefix in the same bucket, outside
# data/. Publish and promote overwrite files in place, so run this before either one.
#
#   <bucket>/data    →  <bucket>/backup-<UTC stamp>/data
#   <bucket>/models  →  <bucket>/backup-<UTC stamp>/models
#
# Writes only under the new backup prefix; deletes nothing. Fails unless every object listed
# under the source is also listed under the backup. Restore: .github/DEPLOYMENT.md → Rollback.
#
# Usage:  scripts/backup_cdn.sh [--dry-run]
#         CDN_BUCKET=gs://other-bucket scripts/backup_cdn.sh
# Requires: gcloud CLI authenticated with write access to the bucket.

set -euo pipefail

CDN_BUCKET="${CDN_BUCKET:-gs://off-the-pace-cdn}"
DRY_RUN=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN="--dry-run"; shift ;;
    *) echo "❌  unknown arg: $1" >&2; exit 2 ;;
  esac
done

command -v gcloud >/dev/null 2>&1 || { echo "❌  gcloud not found" >&2; exit 1; }
gcloud storage ls "$CDN_BUCKET/data/_manifest.json" >/dev/null 2>&1 || {
  echo "❌  no prod manifest at $CDN_BUCKET/data/_manifest.json (check the bucket and 'gcloud auth login')" >&2
  exit 1
}

DEST="$CDN_BUCKET/backup-$(date -u +%Y%m%dT%H%M%SZ)"
if gcloud storage ls "$DEST/" >/dev/null 2>&1; then
  echo "❌  $DEST already exists; not writing into an earlier backup" >&2
  exit 1
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Object names under a prefix, relative to it, sorted.
object_names() {
  gcloud storage ls "$1/**" | awk -v p="$1/" 'index($0, p) == 1 { print substr($0, length(p) + 1) }' | LC_ALL=C sort
}

[[ -n "$DRY_RUN" ]] && echo "── DRY RUN: no objects will be written ──"
for tree in data models; do
  if ! gcloud storage ls "$CDN_BUCKET/$tree" >/dev/null 2>&1; then
    echo "── nothing at $CDN_BUCKET/$tree; skipped ──"
    continue
  fi
  echo "── backing up $tree → $DEST/$tree ──"
  gcloud storage rsync -r $DRY_RUN "$CDN_BUCKET/$tree" "$DEST/$tree"
  [[ -n "$DRY_RUN" ]] && continue
  object_names "$CDN_BUCKET/$tree" > "$WORK/source"
  object_names "$DEST/$tree" > "$WORK/backup"
  LC_ALL=C comm -23 "$WORK/source" "$WORK/backup" > "$WORK/missing"
  COUNT="$(awk 'END { print NR }' "$WORK/source")"
  if [[ "$COUNT" -eq 0 || -s "$WORK/missing" ]]; then
    echo "❌  backup of $tree is incomplete ($COUNT source objects). Missing:" >&2
    head -20 "$WORK/missing" >&2
    exit 1
  fi
  echo "  ✓ all $COUNT $tree objects are in the backup"
done

if [[ -n "$DRY_RUN" ]]; then
  echo "  (dry-run) would back up to $DEST"
else
  echo "  ✅  Backup written: $DEST"
  echo "      Record this name. Restore steps: .github/DEPLOYMENT.md → Rollback."
fi
