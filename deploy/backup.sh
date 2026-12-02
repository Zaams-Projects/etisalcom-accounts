#!/usr/bin/env bash
# =====================================================================
#  backup.sh — gzipped mysqldump of the Etisalcom Accounts database.
#  Runs daily via cron (installed by install.sh) and on demand from the UI.
#      sudo bash /usr/local/bin/etisalcom-backup.sh
# =====================================================================
set -euo pipefail

ENV_FILE=/opt/etisalcom-accounts/backend/.env
BACKUP_DIR=/var/backups/etisalcom-accounts
RETENTION_DAYS=30

# load DB credentials from .env
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

DB_NAME="${DB_NAME:-etisalcom_accounts}"
DB_USER="${DB_USER:-etisalcom}"
DB_PASS="${DB_PASSWORD:-}"
DB_HOST="${DB_HOST:-127.0.0.1}"

mkdir -p "$BACKUP_DIR"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
FILE="$BACKUP_DIR/${DB_NAME}-${STAMP}.sql.gz"

echo "[$(date -Iseconds)] Backing up $DB_NAME -> $FILE"

mysqldump --host="$DB_HOST" --user="$DB_USER" --password="$DB_PASS" \
          --single-transaction --routines --triggers --events \
          --default-character-set=utf8mb4 "$DB_NAME" | gzip > "$FILE"

SIZE_MB=$(du -m "$FILE" | cut -f1)
echo "[$(date -Iseconds)] OK: $FILE (${SIZE_MB} MB)"

# record in DB (best-effort)
mysql --host="$DB_HOST" --user="$DB_USER" --password="$DB_PASS" "$DB_NAME" \
  -e "INSERT INTO backup_history (file_name, file_size_mb, status, created_by) VALUES ('$(basename "$FILE")', $SIZE_MB, 'success', 'system');" 2>/dev/null || true

# prune old backups
find "$BACKUP_DIR" -name "${DB_NAME}-*.sql.gz" -mtime +${RETENTION_DAYS} -delete
echo "[$(date -Iseconds)] Pruned backups older than ${RETENTION_DAYS} days"
