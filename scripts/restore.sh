#!/usr/bin/env bash
# Restore a backup made by scripts/backup.sh. This REPLACES the current database and uploads.
# Usage: scripts/restore.sh backups/db-YYYYmmdd-HHMMSS.dump [backups/uploads-YYYYmmdd-HHMMSS.tar.gz]
set -euo pipefail
cd "$(dirname "$0")/.."

DUMP="${1:?Path to db-*.dump required}"
UPLOADS="${2:-}"

env_get() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- | tr -d '"'"'" || true; }
DB="$(env_get POSTGRES_DB)"; DB="${DB:-contract_ai}"
USER="$(env_get POSTGRES_USER)"; USER="${USER:-contract}"

read -r -p "This will overwrite database '$DB'${UPLOADS:+ and all uploaded files}. Type 'restore' to continue: " ok
[ "$ok" = "restore" ] || { echo "Aborted."; exit 1; }

docker compose stop backend frontend
docker compose exec -T db pg_restore -U "$USER" -d "$DB" --clean --if-exists --no-owner < "$DUMP"

if [ -n "$UPLOADS" ]; then
  docker compose run --rm -T --no-deps --entrypoint sh backend -c \
    'rm -rf /data/uploads/* && tar xzf - -C /data' < "$UPLOADS"
fi

docker compose up -d
echo "Restore complete."
