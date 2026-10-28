#!/usr/bin/env bash
# Nightly Postgres backup to S3-compatible object storage (run by supercronic, see deploy/crontab).
#
#   pg_dump -Fc (custom format, already compressed) -> <bucket>/<prefix>/tapped-<UTC timestamp>.dump
#   then delete the dumps older than BACKUP_RETENTION_DAYS (default 14).
#
# rclone is used as the S3 client: one static binary, works with any S3-compatible provider
# (Backblaze B2, Cloudflare R2, Hetzner, Wasabi, MinIO...) from env vars alone, and has a built-in
# "delete files older than N days" filter. No config file is written.
#
# Required env: DATABASE_URL, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY
# Optional env: S3_REGION (default "auto"), S3_PREFIX (default "tapped"),
#               BACKUP_RETENTION_DAYS (default 14), BACKUP_HEALTHCHECK_URL (pinged on success, "/fail" on failure)
# Any failure exits non-zero with a message on stderr (supercronic logs it; the healthcheck, if set, goes red).
set -Eeuo pipefail

log() { printf '%s [backup] %s\n' "$(date -u +%FT%TZ)" "$*"; }

ping_healthcheck() { # $1 = suffix ("" or "/fail")
  [[ -n "${BACKUP_HEALTHCHECK_URL:-}" ]] || return 0
  curl -fsS -m 10 --retry 3 -o /dev/null "${BACKUP_HEALTHCHECK_URL}$1" || log "WARNING: healthcheck ping failed"
}

tmp=""
cleanup() { if [[ -n "$tmp" ]]; then rm -f "$tmp"; fi; }
on_error() {
  local code=$? line=$1
  log "FAILED (exit $code, line $line)" >&2
  ping_healthcheck /fail
  exit "$code"
}
trap cleanup EXIT
trap 'on_error $LINENO' ERR

for var in DATABASE_URL S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY; do
  if [[ -z "${!var:-}" ]]; then
    log "FAILED: $var is not set" >&2
    ping_healthcheck /fail
    exit 1
  fi
done

retention_days="${BACKUP_RETENTION_DAYS:-14}"
prefix="${S3_PREFIX:-tapped}"
remote="tapped:${S3_BUCKET}/${prefix}"

# No config file: the remote is defined by the RCLONE_CONFIG_TAPPED_* variables below.
export RCLONE_CONFIG=/dev/null
export RCLONE_CONFIG_TAPPED_TYPE=s3
export RCLONE_CONFIG_TAPPED_PROVIDER=Other
export RCLONE_CONFIG_TAPPED_ENDPOINT="$S3_ENDPOINT"
export RCLONE_CONFIG_TAPPED_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID"
export RCLONE_CONFIG_TAPPED_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_TAPPED_REGION="${S3_REGION:-auto}"
# The bucket already exists: don't try to create it (keys scoped to one bucket can't).
export RCLONE_CONFIG_TAPPED_NO_CHECK_BUCKET=true
# Skip the HEAD rclone sends after an upload: on R2 it carries `?versionId=`, which answers 501 Not
# Implemented and makes every first attempt fail (the object was already there). The `lsf` below checks it.
export RCLONE_CONFIG_TAPPED_NO_HEAD=true

name="tapped-$(date -u +%Y%m%dT%H%M%SZ).dump"
tmp="$(mktemp "${TMPDIR:-/tmp}/${name}.XXXXXX")"

log "dumping the database to $name"
# The optimizer's offers (millions of rows) are rebuilt by the price job every night: no need to keep them.
pg_dump --format=custom --no-owner --no-privileges --exclude-table-data=cardtrader_offers \
	--dbname="$DATABASE_URL" --file="$tmp"
# A dump that pg_restore can't read is worth nothing: fail now rather than at restore time.
pg_restore --list "$tmp" > /dev/null
size="$(du -h "$tmp" | cut -f1)"

log "uploading $name ($size) to ${S3_BUCKET}/${prefix}"
rclone copyto "$tmp" "${remote}/${name}"
rclone lsf "${remote}" --include "$name" | grep -qx "$name" # confirm it landed

log "deleting backups older than ${retention_days} days"
rclone delete "${remote}" --min-age "${retention_days}d" --include 'tapped-*.dump'

log "done"
ping_healthcheck ""
