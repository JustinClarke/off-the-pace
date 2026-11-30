# shellcheck shell=bash
#
# Shared by publish_cdn.sh, promote_cdn.sh and backup_cdn.sh. Source it; do not run it.
# One list of data folders and one archive step, so publish and promote cannot drift apart.

# Folders under data/ that the export writes and the app reads. _manifest.json is handled separately.
# shellcheck disable=SC2034  # read by the scripts that source this file
CDN_DATA_SUBDIRS="dimensions facts intermediates marts ml assistant"

# Print the "version" field of the manifest on stdin.
manifest_version() {
  "${PYTHON:-python3.14}" -c 'import sys,json; print(json.load(sys.stdin)["version"])'
}

# True for 1/true/yes, false for empty/0/false/no, exit 2 on anything else.
flag_on() {
  case "$2" in
    1|true|TRUE|yes|YES) return 0 ;;
    ""|0|false|FALSE|no|NO) return 1 ;;
    *) echo "❌  $1 must be 1 or 0 (got '$2')" >&2; exit 2 ;;
  esac
}

# archive_prod_manifest <prod data url> <incoming version> <dry-run flag or empty>
# Copy the live prod manifest into manifest-archive/ before it is replaced, so that
# rollback_cdn.sh --previous returns to it. A failed copy stops the caller.
archive_prod_manifest() {
  local prod_data="$1" incoming="$2" dry_run="$3" previous archive
  if ! gcloud storage ls "$prod_data/_manifest.json" >/dev/null 2>&1; then
    echo "── no prod manifest at $prod_data/_manifest.json; nothing to archive ──"
    return 0
  fi
  previous="$(gcloud storage cat "$prod_data/_manifest.json" | manifest_version 2>/dev/null || echo unknown)"
  # Re-publishing the live version must not become the newest archive, or --previous would
  # "roll back" to the version that is already live.
  if [[ "$previous" == "$incoming" ]]; then
    echo "── prod manifest is already version $incoming; not archiving it again ──"
    return 0
  fi
  archive="$prod_data/manifest-archive/_manifest.$(date -u +%Y%m%dT%H%M%SZ).${previous}.json"
  if [[ -n "$dry_run" ]]; then
    echo "  (dry-run) would archive prod manifest ($previous) → $archive"
    return 0
  fi
  echo "── archiving current prod manifest ($previous) → $archive ──"
  gcloud storage cp "$prod_data/_manifest.json" "$archive" --quiet
}
