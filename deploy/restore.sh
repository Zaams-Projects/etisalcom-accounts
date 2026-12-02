#!/usr/bin/env bash
# =====================================================================
#  restore.sh — restore the database from a gzipped backup file.
#  Takes a safety snapshot first, then overwrites the DB.
#      sudo bash /opt/etisalcom-accounts/deploy/restore.sh <file.sql.gz>
# =====================================================================
set -euo pipefail

ENV_FILE=/opt/etisalcom-accounts/backend/.env
BACKUP_DIR=/var/backups/etisalcom-accounts

if [[ $# -lt 1 ]]; then
  echo "Usage: sudo bash restore.sh <backup-file.sql.gz>"
  echo "Available backups in $BACKUP_DIR :"
  ls -1t "$BACKUP_DIR"/*.sql.gz 2>/dev/null | head -10 || echo "  (none)"
  exit 1
fi

FILE="$1"
if [[ ! -f "$FILE" ]]; then
  # treat as basename in BACKUP_DIR
  if [[ -f "$BACKUP_DIR/$FILE" ]]; then FILE="$BACKUP_DIR/$FILE"; else echo "File not found: $1"; exit 1; fi
fi

set -a; source "$ENV_FILE"; set +a
DB_NAME="${DB_NAME:-etisalcom_accounts}"
DB_USER="${DB_USER:-etisalcom}"
DB_PASS="${DB_PASSWORD:-}"
DB_HOST="${DB_HOST:-127.0.0.1}"

echo "[$(date -Iseconds)] Taking pre-restore safety snapshot…"
PRE="$BACKUP_DIR/pre-restore-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
mysqldump --host="$DB_HOST" --user="$DB_USER" --password="$DB_PASS" \
          --single-transaction --routines --triggers --events \
          --default-character-set=utf8mb4 "$DB_NAME" | gzip > "$PRE"
echo "  -> $PRE"

echo "[$(date -Iseconds)] Restoring from $FILE …"
gunzip -c "$FILE" | mysql --host="$DB_HOST" --user="$DB_USER" --password="$DB_PASS" \
                          --default-character-set=utf8mb4 "$DB_NAME"

echo "[$(date -Iseconds)] Restore complete. Pre-restore snapshot kept at: $PRE"
echo "Restart backend to clear in-memory caches:  sudo systemctl restart etisalcom-accounts"
