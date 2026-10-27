#!/usr/bin/env bash
# Restores a backup made by deploy/backup.sh (see docs/deploy.md, "Restoring from a backup").
#
#   docker compose -f deploy/docker-compose.prod.yml stop app
#   docker compose -f deploy/docker-compose.prod.yml exec worker /app/deploy/restore.sh            # newest backup
#   docker compose -f deploy/docker-compose.prod.yml exec worker /app/deploy/restore.sh grimorio-20261027T033000Z.dump
#   docker compose -f deploy/docker-compose.prod.yml up -d app
#
# Env: the same S3_* and DATABASE_URL as backup.sh; RESTORE_DATABASE_URL overrides the target
# (restore into a scratch database to check a backup without touching the live one).
# `pg_restore --clean --if-exists` drops and recreates the objects found in the dump.
set -Eeuo pipefail

for var in DATABASE_URL S3_ENDPOINT S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY; do
  [[ -n "${!var:-}" ]] || { echo "restore: $var is not set" >&2; exit 1; }
done

export RCLONE_CONFIG=/dev/null
export RCLONE_CONFIG_GRIMORIO_TYPE=s3
export RCLONE_CONFIG_GRIMORIO_PROVIDER=Other
export RCLONE_CONFIG_GRIMORIO_ENDPOINT="$S3_ENDPOINT"
export RCLONE_CONFIG_GRIMORIO_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID"
export RCLONE_CONFIG_GRIMORIO_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_GRIMORIO_REGION="${S3_REGION:-auto}"
export RCLONE_CONFIG_GRIMORIO_NO_CHECK_BUCKET=true

remote="grimorio:${S3_BUCKET}/${S3_PREFIX:-grimorio}"
name="${1:-}"
if [[ -z "$name" ]]; then
  name="$(rclone lsf "$remote" --include 'grimorio-*.dump' | sort | tail -n 1)"
  [[ -n "$name" ]] || { echo "restore: no backups found in $remote" >&2; exit 1; }
fi

target="${RESTORE_DATABASE_URL:-$DATABASE_URL}"
tmp="$(mktemp "${TMPDIR:-/tmp}/restore.XXXXXX")"
trap 'rm -f "$tmp"' EXIT

echo "restore: downloading $name"
rclone copyto "$remote/$name" "$tmp"
echo "restore: restoring into the target database"
pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error --dbname="$target" "$tmp"
echo "restore: done. Start the app again (it loads the search index at startup)."
