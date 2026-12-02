#!/usr/bin/env bash
# =====================================================================
#  deploy.sh — pull latest code from GitHub and restart the service.
#  Run on the server after pushing to the main branch:
#      sudo bash /opt/etisalcom-accounts/deploy/deploy.sh
# =====================================================================
set -euo pipefail

APP_DIR=/opt/etisalcom-accounts
APP_USER=etisalcom
BRANCH="${1:-main}"

c_ok()   { echo -e "\033[1;32m[OK]\033[0m $*"; }
c_info() { echo -e "\033[1;34m[..]\033[0m $*"; }
c_err()  { echo -e "\033[1;31m[ERR]\033[0m $*" >&2; }

[[ $EUID -eq 0 ]] || { c_err "Run with sudo: sudo bash deploy.sh"; exit 1; }

c_info "Pulling latest code ($BRANCH)…"
cd "$APP_DIR"
sudo -u "$APP_USER" git fetch --all --prune
sudo -u "$APP_USER" git reset --hard "origin/$BRANCH"

c_info "Installing backend dependencies…"
sudo -u "$APP_USER" bash -c "cd $APP_DIR/backend && npm install --omit=dev"

c_info "Reloading database views (non-destructive)…"
if [[ -f "$APP_DIR/backend/sql/02-views.sql" ]]; then
  set +e
  source <(grep -E '^DB_(USER|PASSWORD|NAME|HOST|PORT)=' "$APP_DIR/backend/.env" 2>/dev/null)
  mysql -u "${DB_USER:-etisalcom}" -p"${DB_PASSWORD:-}" "${DB_NAME:-etisalcom_accounts}" \
        < "$APP_DIR/backend/sql/02-views.sql" && c_ok "Views reloaded" || c_warn "View reload skipped"
  set -e
fi

c_info "Restarting backend service…"
systemctl restart etisalcom-accounts
sleep 2
systemctl is-active --quiet etisalcom-accounts && c_ok "Backend running" || { c_err "Backend failed"; journalctl -u etisalcom-accounts -n 30; exit 1; }

c_info "Reloading Nginx…"
nginx -t && systemctl reload nginx

c_ok "Deploy complete: https://accounts.etisalcom.net"
