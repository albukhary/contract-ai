#!/usr/bin/env bash
# Back up the database and uploaded files.
# Usage: scripts/backup.sh [backup_dir]      (default: ./backups, keeps the last 14 backups)
# Cron example (daily 02:30):  30 2 * * * cd /srv/contract-reviewer && scripts/backup.sh >> backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."

DIR="${1:-backups}"
KEEP="${KEEP:-14}"
TS="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DIR"

env_get() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- | tr -d '"'"'" || true; }
DB="$(env_get POSTGRES_DB)"; DB="${DB:-contract_ai}"
USER="$(env_get POSTGRES_USER)"; USER="${USER:-contract}"

echo "[$(date "+%Y-%m-%d %H:%M:%S")] Backing up database '$DB'…"
docker compose exec -T db pg_dump -U "$USER" -d "$DB" --format=custom --no-owner > "$DIR/db-$TS.dump"

echo "[$(date "+%Y-%m-%d %H:%M:%S")] Backing up uploaded files…"
docker compose exec -T backend tar czf - -C /data uploads > "$DIR/uploads-$TS.tar.gz"

# Rotate: keep the newest $KEEP of each kind
ls -1t "$DIR"/db-*.dump 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f
ls -1t "$DIR"/uploads-*.tar.gz 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -f

echo "[$(date "+%Y-%m-%d %H:%M:%S")] Done: $DIR/db-$TS.dump, $DIR/uploads-$TS.tar.gz"
