#!/usr/bin/env bash
# =====================================================================
#  issue-cert.sh — obtain the Let's Encrypt SSL certificate for
#  accounts.etisalcom.net, then switch nginx from the HTTP-only
#  bootstrap config to the full hardened HTTPS config.
#
#  Run AFTER the DNS A record points at this server:
#      sudo bash /opt/etisalcom-accounts/deploy/issue-cert.sh
#
#  Flow:
#    1. Verify DNS resolves to this server.
#    2. certbot certonly --webroot (does NOT modify nginx config).
#    3. Install the full HTTPS nginx config (security headers, TLS,
#       rate limiting, static caching) over the HTTP bootstrap config.
#    4. nginx -t + reload.
#    5. Schedule auto-renewal.
# =====================================================================
set -euo pipefail

DOMAIN=accounts.etisalcom.net
EMAIL="${1:-admin@etisalcom.com}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NGINX_AVAILABLE=/etc/nginx/sites-available/etisalcom-accounts.conf

c_ok()   { echo -e "\033[1;32m[OK]\033[0m $*"; }
c_warn() { echo -e "\033[1;33m[!!]\033[0m $*"; }

[[ $EUID -eq 0 ]] || { echo "Run with sudo"; exit 1; }

SERVER_IP=$(curl -s4 ifconfig.me || echo "")
DOMAIN_IP=$(dig +short "$DOMAIN" A 2>/dev/null | head -1 || echo "")

if [[ -z "$DOMAIN_IP" ]]; then
  c_warn "DNS for $DOMAIN not found. Create an A record pointing to $SERVER_IP first."
  exit 1
fi
if [[ "$SERVER_IP" != "$DOMAIN_IP" ]]; then
  c_warn "DNS for $DOMAIN ($DOMAIN_IP) does not match this server ($SERVER_IP)."
  c_warn "Wait for DNS propagation and rerun this script."
  exit 1
fi

# ---------------------------------------------------------------------
# 1. Issue the certificate (webroot — nginx config untouched by certbot)
# ---------------------------------------------------------------------
CERT_FILE="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
if [[ -f "$CERT_FILE" ]]; then
  c_ok "Certificate already exists — skipping issuance (renewals handled by certbot timer)."
else
  c_ok "DNS OK ($DOMAIN -> $DOMAIN_IP). Requesting certificate…"
  mkdir -p /var/www/letsencrypt
  certbot certonly --webroot -w /var/www/letsencrypt -d "$DOMAIN" \
    --non-interactive --agree-tos -m "$EMAIL"
  [[ -f "$CERT_FILE" ]] || { c_warn "Certificate was not created."; exit 1; }
fi

# ---------------------------------------------------------------------
# 2. Switch nginx to the full HTTPS config
# ---------------------------------------------------------------------
c_ok "Installing full HTTPS nginx config…"
cp "$SCRIPT_DIR/nginx/etisalcom-accounts.conf" "$NGINX_AVAILABLE"
ln -sf "$NGINX_AVAILABLE" /etc/nginx/sites-enabled/etisalcom-accounts.conf
nginx -t
systemctl reload nginx
c_ok "Nginx reloaded with HTTPS configuration."

# ---------------------------------------------------------------------
# 3. Auto-renewal (certbot systemd timer + belt-and-braces cron with a
#    reload hook so renewed certs are picked up by nginx)
# ---------------------------------------------------------------------
( crontab -l 2>/dev/null | grep -v 'certbot renew'; echo "0 3 * * * certbot renew --quiet --deploy-hook 'systemctl reload nginx'" ) | crontab -

c_ok "SSL certificate installed. Auto-renewal scheduled."
echo ""
echo "  Site is now live at https://$DOMAIN"
echo "  HTTP requests are redirected to HTTPS."
