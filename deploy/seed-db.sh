#!/usr/bin/env bash
# =====================================================================
#  seed-db.sh — (re)load schema + views + seed data.
#  WARNING: truncates business data. Use only on a fresh install or to
#  reset to demo state.
#      sudo bash /opt/etisalcom-accounts/deploy/seed-db.sh
# =====================================================================
set -euo pipefail

ENV_FILE=/opt/etisalcom-accounts/backend/.env
SQL_DIR=/opt/etisalcom-accounts/backend/sql

set -a; source "$ENV_FILE"; set +a
DB_NAME="${DB_NAME:-etisalcom_accounts}"
DB_USER="${DB_USER:-etisalcom}"
DB_PASS="${DB_PASSWORD:-}"
DB_HOST="${DB_HOST:-127.0.0.1}"

echo "[$(date -Iseconds)] Loading schema…"
mysql --host="$DB_HOST" --user="$DB_USER" --password="$DB_PASS" --default-character-set=utf8mb4 "$DB_NAME" < "$SQL_DIR/01-schema.sql"
echo "[$(date -Iseconds)] Loading views…"
mysql --host="$DB_HOST" --user="$DB_USER" --password="$DB_PASS" --default-character-set=utf8mb4 "$DB_NAME" < "$SQL_DIR/02-views.sql"
echo "[$(date -Iseconds)] Loading seed data…"
mysql --host="$DB_HOST" --user="$DB_USER" --password="$DB_PASS" --default-character-set=utf8mb4 "$DB_NAME" < "$SQL_DIR/03-seed.sql"
echo "[$(date -Iseconds)] Done. Default login: admin@etisalcom.com / Admin@2025"
