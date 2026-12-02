# Deployment Guide

This is the complete, step-by-step guide to deploy Etisalcom Accounts on a fresh
Ubuntu 22.04 / 24.04 LTS server. For a printable version, see
`Etisalcom_Accounts_Deployment_Guide.pdf`.

## Prerequisites

- A clean **Ubuntu 22.04 or 24.04 LTS** server (VPS or dedicated).
- **2 GB RAM minimum** (4 GB recommended for the MySQL buffer pool).
- **20 GB disk** minimum.
- A **domain name** pointed at the server (e.g. `accounts.etisalcom.net`).
- Root or sudo access.
- Ports **22** (SSH), **80** (HTTP), **443** (HTTPS) open in the cloud firewall.

## 1. Clone the repository

```bash
sudo mkdir -p /opt && sudo chown $USER /opt
git clone https://github.com/etisalcom/accounts.git /opt/etisalcom-accounts
cd /opt/etisalcom-accounts
```

## 2. Point DNS

Create an **A record** at your DNS provider:

```
accounts.etisalcom.net   A   <server public IP>
```

Wait for propagation (verify with `dig +short accounts.etisalcom.net`).

## 3. Run the installer

```bash
sudo bash deploy/install.sh
```

The installer does **everything**:

1. Installs Node.js 20 LTS, MySQL 8, Nginx, Certbot, UFW, build tools.
2. Creates a hardened `etisalcom` system user.
3. Creates data/log/backup directories with correct ownership.
4. Generates a strong random **DB password** and **JWT secret**.
5. Provisions the MySQL database + user.
6. Copies the app to `/opt/etisalcom-accounts`, runs `npm install --omit=dev`.
7. Writes `backend/.env` (chmod 600, owned by `etisalcom`).
8. Loads schema (`01-schema.sql`), views (`02-views.sql`), seed (`03-seed.sql`).
9. Installs the Nginx site (HTTP→HTTPS redirect, security headers, rate limit).
10. Installs the systemd service and starts it.
11. Configures UFW (OpenSSH + Nginx Full).
12. Installs the daily backup cron (02:00, 30-day retention).
13. Attempts Let's Encrypt cert issuance (if DNS is already live).

## 4. Issue the SSL certificate

If DNS wasn't pointing at the server during install, run:

```bash
sudo bash deploy/issue-cert.sh
```

This obtains the Let's Encrypt cert and configures Nginx for HTTPS.

## 5. Verify

```bash
# Service healthy?
sudo systemctl status etisalcom-accounts

# Nginx healthy?
sudo nginx -t && sudo systemctl reload nginx

# Site responds?
curl -I https://accounts.etisalcom.net/health
# → HTTP/2 200
```

Visit `https://accounts.etisalcom.net` and log in with
`admin@etisalcom.com` / `Admin@2025`. **Change the password immediately.**

## Configuration reference

All runtime config lives in `/opt/etisalcom-accounts/backend/.env`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `production` | Express env |
| `PORT` | `4000` | Backend listen port |
| `CORS_ORIGINS` | `https://accounts.etisalcom.net` | Allowed origins |
| `JWT_SECRET` | (random) | Token signing secret |
| `JWT_EXPIRES_IN` | `12h` | Token lifetime |
| `DB_HOST` | `127.0.0.1` | MySQL host |
| `DB_PORT` | `3306` | MySQL port |
| `DB_USER` | `etisalcom` | MySQL user |
| `DB_PASSWORD` | (random) | MySQL password |
| `DB_NAME` | `etisalcom_accounts` | Database name |
| `UPLOAD_DIR` | `/var/lib/etisalcom-accounts/uploads` | TB upload path |
| `APP_URL` | `https://accounts.etisalcom.net` | For email links |
| `ERROR_ALERT_EMAIL` | `admin@etisalcom.com` | 500 error alerts |
| `BACKUP_DIR` | `/var/backups/etisalcom-accounts` | Backup path |

After editing `.env`, restart: `sudo systemctl restart etisalcom-accounts`.

## CI/CD with GitHub Actions

1. Set the repository secrets (Settings → Secrets and variables → Actions):
   - `DEPLOY_SSH_HOST` — server IP/hostname
   - `DEPLOY_SSH_USER` — sudo-capable user
   - `DEPLOY_SSH_KEY` — private SSH key (PEM)
   - `DEPLOY_SSH_PORT` — (optional) SSH port, default 22
2. Push to `main`. The workflow SSHes in and runs `deploy/deploy.sh`.
3. `deploy.sh` does `git reset --hard origin/main`, `npm install --omit=dev`,
   reloads DB views (non-destructive), and restarts the service.

**Note**: `deploy.sh` does **not** run schema migrations. For schema changes,
SSH in and run `sudo bash deploy/seed-db.sh` (warning: this reloads the seed —
back up first).

## Backup & restore

### Automatic
A cron job runs `deploy/backup.sh` daily at 02:00, producing a gzipped
`mysqldump` in `/var/backups/etisalcom-accounts/`. Backups older than 30 days
are pruned automatically.

### Manual
```bash
sudo bash deploy/backup.sh
# → /var/backups/etisalcom-accounts/etisalcom_accounts-20260101T020000Z.sql.gz
```

### Restore
```bash
sudo bash deploy/restore.sh etisalcom_accounts-20260101T020000Z.sql.gz
```
A **pre-restore safety snapshot** is always taken first, so you can roll back.
After restore, restart the backend: `sudo systemctl restart etisalcom-accounts`.

## Troubleshooting

### Backend won't start
```bash
sudo journalctl -u etisalcom-accounts -n 50 --no-pager
```
Common causes: `.env` missing or DB password mismatch (re-run the DB password
section of `install.sh`), port 4000 already in use.

### Nginx 502 Bad Gateway
The backend is down or not listening on 4000. Check
`systemctl status etisalcom-accounts`.

### Cert renewal fails
```bash
sudo certbot renew --dry-run
```
Ensure DNS still points at the server and port 80 is open (Let's Encrypt
validates via HTTP).

### Can't log in
- Confirm the seed loaded: `mysql -u etisalcom -p etisalcom_accounts -e "SELECT email FROM users;"`
- Reset admin password: see `docs/SECURITY.md` → "Emergency admin reset".

### Database locked / migration needed
The schema is versioned only by file. To apply schema changes:
1. Back up: `sudo bash deploy/backup.sh`
2. Apply the new `01-schema.sql` (it uses `CREATE TABLE IF NOT EXISTS` — additive safe)
3. Reload views: `mysql ... < backend/sql/02-views.sql`

## Runbook: common operations

| Task | Command |
| --- | --- |
| Tail logs | `sudo journalctl -u etisalcom-accounts -f` |
| Restart backend | `sudo systemctl restart etisalcom-accounts` |
| Reload Nginx | `sudo nginx -t && sudo systemctl reload nginx` |
| Run backup now | `sudo bash /usr/local/bin/etisalcom-backup.sh` |
| List backups | `ls -lt /var/backups/etisalcom-accounts/` |
| Restore | `sudo bash deploy/restore.sh <file>` |
| Check cert expiry | `sudo certbot certificates` |
| Update code | `git push origin main` (CI auto-deploys) |
| Reload seed | `sudo bash deploy/seed-db.sh` |
