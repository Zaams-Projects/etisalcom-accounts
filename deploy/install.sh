#!/usr/bin/env bash
# =====================================================================
#  Etisalcom Accounts — one-time installer for Ubuntu 22.04 / 24.04 LTS
#  Installs: Node 20, MySQL 8, Nginx, Certbot (Let's Encrypt), the app
#  service, daily backup cron, and provisions the database.
#
#  Run as root (or with sudo) on the target server:
#      sudo bash install.sh
#
#  After install:
#    - Edit /opt/etisalcom-accounts/backend/.env  (DB password, JWT secret…)
#    - Point accounts.etisalcom.net DNS A record at this server
#    - Run:  sudo bash deploy/issue-cert.sh   (gets the SSL certificate)
#    - Re-import DB seed:  sudo bash deploy/seed-db.sh
# =====================================================================
set -euo pipefail

APP_DIR=/opt/etisalcom-accounts
APP_USER=etisalcom
DB_NAME=etisalcom_accounts
DB_USER=etisalcom
DOMAIN=accounts.etisalcom.net

c_ok()   { echo -e "\033[1;32m[OK]\033[0m $*"; }
c_info() { echo -e "\033[1;34m[..]\033[0m $*"; }
c_warn() { echo -e "\033[1;33m[!!]\033[0m $*"; }
c_err()  { echo -e "\033[1;31m[ERR]\033[0m $*" >&2; }

[[ $EUID -eq 0 ]] || { c_err "Run with sudo: sudo bash install.sh"; exit 1; }

c_info "Updating apt and installing prerequisites…"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg2 lsb-release \
                   nginx mysql-server certbot python3-certbot-nginx \
                   build-essential git ufw unzip

c_info "Installing Node.js 20 LTS (NodeSource)…"
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
c_ok "Node $(node -v), npm $(npm -v)"

c_info "Creating system user '$APP_USER'…"
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  # --create-home ensures /home/etisalcom exists so npm can write its
  # cache/logs there. Without it, npm install fails with EACCES trying to
  # mkdir /home/etisalcom/.npm/_logs.
  useradd --system --create-home --home-dir /home/etisalcom --shell /usr/sbin/nologin "$APP_USER"
fi
# Ensure the home directory exists and is owned by the app user even if
# the user was created by an older version of this script with --no-create-home.
mkdir -p /home/etisalcom
chown "$APP_USER":"$APP_USER" /home/etisalcom

c_info "Creating app directory $APP_DIR…"
mkdir -p "$APP_DIR"
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"

c_info "Creating data and log directories…"
mkdir -p /var/lib/etisalcom-accounts/uploads
mkdir -p /var/log/etisalcom-accounts
mkdir -p /var/backups/etisalcom-accounts
mkdir -p /var/www/letsencrypt
chown -R "$APP_USER":"$APP_USER" /var/lib/etisalcom-accounts /var/log/etisalcom-accounts
chown -R "$APP_USER":"$APP_USER" /var/backups/etisalcom-accounts

# ---------------------------------------------------------------------
# MySQL: create database + user (interactive for password)
# ---------------------------------------------------------------------
c_info "Configuring MySQL…"
# generate a strong random DB password
DB_PASS=$(openssl rand -base64 24 | tr -d '/+=' | head -c 24)

MYSQL_ROOT_SQL=""
# Try socket auth (Ubuntu default); fall back to no password then ask.
if mysql -u root -e "SELECT 1" >/dev/null 2>&1; then
  MYSQL="mysql -u root"
else
  c_warn "Cannot connect to MySQL as root via socket. Trying sudo…"
  MYSQL="sudo mysql"
fi

$MYSQL <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS';
-- Always sync the password to DB_PASS so re-runs don't leave a stale password
-- that doesn't match the .env file.
ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost';
FLUSH PRIVILEGES;
SQL
c_ok "Database $DB_NAME + user $DB_USER created"

# ---------------------------------------------------------------------
# Deploy app code (assumes this repo is already cloned to $APP_DIR or
# this script lives inside the repo at deploy/install.sh)
# ---------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
if [[ "$REPO_ROOT" != "$APP_DIR" && -f "$REPO_ROOT/backend/package.json" ]]; then
  c_info "Copying app from $REPO_ROOT to $APP_DIR…"
  rsync -a --delete --exclude node_modules --exclude .git --exclude backend/.env "$REPO_ROOT"/ "$APP_DIR"/
fi
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"

c_info "Installing backend npm dependencies…"
# Set HOME explicitly so npm can write its cache/logs even if the user's
# home directory is missing or not writable.
sudo -u "$APP_USER" env HOME=/home/etisalcom bash -c "cd $APP_DIR/backend && npm install --omit=dev"

# ---------------------------------------------------------------------
# Write .env (idempotent: only create if missing)
# ---------------------------------------------------------------------
ENV_FILE="$APP_DIR/backend/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
  cat > "$ENV_FILE" <<ENV
NODE_ENV=production
PORT=4000
CORS_ORIGINS=https://$DOMAIN
JWT_SECRET=$JWT_SECRET
JWT_EXPIRES_IN=12h
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=$DB_USER
DB_PASSWORD=$DB_PASS
DB_NAME=$DB_NAME
DB_CONNECTION_LIMIT=10
UPLOAD_DIR=/var/lib/etisalcom-accounts/uploads
APP_URL=https://$DOMAIN
ERROR_ALERT_EMAIL=admin@etisalcom.com
BACKUP_DIR=/var/backups/etisalcom-accounts
ENV
  chmod 600 "$ENV_FILE"
  chown "$APP_USER":"$APP_USER" "$ENV_FILE"
  c_ok ".env created (DB password + JWT secret generated)"
else
  c_warn ".env already exists — leaving untouched. DB password in it must match MySQL."
fi

# ---------------------------------------------------------------------
# Load schema + seed
# ---------------------------------------------------------------------
c_info "Loading database schema + views + seed…"
$MYSQL -u "$DB_USER" -p"$DB_PASS" "$DB_NAME" < "$APP_DIR/backend/sql/01-schema.sql"
$MYSQL -u "$DB_USER" -p"$DB_PASS" "$DB_NAME" < "$APP_DIR/backend/sql/02-views.sql"
$MYSQL -u "$DB_USER" -p"$DB_PASS" "$DB_NAME" < "$APP_DIR/backend/sql/03-seed.sql"
c_ok "Database schema + seed loaded"

# ---------------------------------------------------------------------
# Nginx site — full HTTPS config if the certificate exists, otherwise
# an HTTP-only bootstrap config (the HTTPS config would fail nginx -t
# while the Let's Encrypt certificate is missing).
# ---------------------------------------------------------------------
CERT_FILE="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
c_info "Installing Nginx site…"
if [[ -f "$CERT_FILE" ]]; then
  c_info "SSL certificate found — installing full HTTPS config…"
  cp "$SCRIPT_DIR/nginx/etisalcom-accounts.conf" /etc/nginx/sites-available/etisalcom-accounts.conf
else
  c_warn "No SSL certificate yet — installing HTTP-only bootstrap config…"
  cp "$SCRIPT_DIR/nginx/etisalcom-accounts-http.conf" /etc/nginx/sites-available/etisalcom-accounts.conf
  c_warn "Site is reachable over HTTP only. Run deploy/issue-cert.sh after DNS is pointed at this server."
fi
ln -sf /etc/nginx/sites-available/etisalcom-accounts.conf /etc/nginx/sites-enabled/etisalcom-accounts.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx
c_ok "Nginx configured"

# ---------------------------------------------------------------------
# systemd service
# ---------------------------------------------------------------------
c_info "Installing systemd service…"
cp "$SCRIPT_DIR/systemd/etisalcom-accounts.service" /etc/systemd/system/etisalcom-accounts.service
systemctl daemon-reload
systemctl enable etisalcom-accounts
systemctl restart etisalcom-accounts
sleep 2
systemctl is-active --quiet etisalcom-accounts && c_ok "Backend service running" || c_err "Backend service failed — check: journalctl -u etisalcom-accounts -e"

# ---------------------------------------------------------------------
# Firewall
# ---------------------------------------------------------------------
c_info "Configuring UFW firewall…"
ufw allow OpenSSH || true
ufw allow 'Nginx Full' || true
ufw --force enable || true

# ---------------------------------------------------------------------
# Daily backup cron
# ---------------------------------------------------------------------
c_info "Installing daily backup cron (02:00)…"
cp "$SCRIPT_DIR/backup.sh" /usr/local/bin/etisalcom-backup.sh
chmod +x /usr/local/bin/etisalcom-backup.sh
( crontab -l 2>/dev/null | grep -v etisalcom-backup; echo "0 2 * * * /usr/local/bin/etisalcom-backup.sh >> /var/log/etisalcom-accounts/backup-cron.log 2>&1" ) | crontab -

# ---------------------------------------------------------------------
# Certbot — only issue if DNS already resolves here, otherwise defer.
# issue-cert.sh does the full flow: certonly (webroot) + swap in the
# full HTTPS nginx config + reload.
# ---------------------------------------------------------------------
c_info "Checking DNS for $DOMAIN…"
SERVER_IP=$(curl -s4 ifconfig.me || echo "")
DOMAIN_IP=$(dig +short "$DOMAIN" A 2>/dev/null | head -1 || echo "")
if [[ -n "$SERVER_IP" && "$SERVER_IP" == "$DOMAIN_IP" ]]; then
  c_ok "DNS resolves to this server ($DOMAIN_IP). Issuing SSL certificate…"
  bash "$SCRIPT_DIR/issue-cert.sh" || \
    c_warn "Could not issue the certificate. Run deploy/issue-cert.sh after DNS is correct."
else
  c_warn "DNS for $DOMAIN does not point here yet (server=$SERVER_IP, domain=$DOMAIN_IP)."
  c_warn "The HTTP bootstrap config stays active until the certificate is issued."
  c_warn "After updating DNS, run:  sudo bash $SCRIPT_DIR/issue-cert.sh"
fi

echo ""
c_ok "Install complete."
echo ""
echo "  Default login:  admin@etisalcom.com  /  Admin@2025"
echo "  App URL:        https://$DOMAIN"
echo "  Service:        systemctl status etisalcom-accounts"
echo "  Logs:           journalctl -u etisalcom-accounts -f"
echo "  Backup:         /usr/local/bin/etisalcom-backup.sh"
echo ""
c_warn "CHANGE THE ADMIN PASSWORD immediately after first login."
