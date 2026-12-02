#!/usr/bin/env bash
# =====================================================================
#  issue-cert.sh — obtain/renew the Let's Encrypt SSL certificate for
#  accounts.etisalcom.net. Run AFTER DNS A record points at this server.
#      sudo bash /opt/etisalcom-accounts/deploy/issue-cert.sh
# =====================================================================
set -euo pipefail

DOMAIN=accounts.etisalcom.net
EMAIL="${1:-admin@etisalcom.com}"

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

c_ok "DNS OK ($DOMAIN -> $DOMAIN_IP). Requesting certificate…"
certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect

# Add auto-renew hook (certbot installs a systemd timer already; this is belt-and-braces)
( crontab -l 2>/dev/null | grep -v 'certbot renew'; echo "0 3 * * * certbot renew --quiet --deploy-hook 'systemctl reload nginx'" ) | crontab -

c_ok "SSL certificate installed. Auto-renewal scheduled."
echo "  Site is now live at https://$DOMAIN"
