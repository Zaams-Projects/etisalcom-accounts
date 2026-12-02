# GitHub Upload & Ubuntu Deployment Guide

This guide takes you from the v1.1.0 release package to a live site at
`https://accounts.etisalcom.net`, covering: creating the GitHub repository,
uploading the code with your GitHub token, and deploying to an Ubuntu server.

---

## Part A — Upload the application to GitHub

### A.1 Create the repository on GitHub

1. Sign in to GitHub at `https://github.com` with your account.
2. Click **+ → New repository**.
3. **Repository name:** `etisalcom-accounts`
4. **Description:** `Etisalcom Accounts — Product P&L & Budget Management`
5. Set **Private** (this contains business logic — keep it private).
6. **Do not** initialise with README / .gitignore / license (the package already
   has them).
7. Click **Create repository**.

Note the repo URL — it will be:
```
https://github.com/<your-username>/etisalcom-accounts
```

### A.2 Create a Personal Access Token (classic)

GitHub no longer accepts password auth for git push; you need a token.

1. In GitHub, click your avatar → **Settings → Developer settings → Personal access tokens → Tokens (classic)**.
2. **Generate new token (classic)**.
3. **Note:** `etisalcom-accounts deploy`
4. **Expiration:** 90 days (or per your policy).
5. **Scopes:** tick `repo` (full repo control). That is enough.
6. **Generate token** → **copy the token immediately** (shown once). Store it in
   a password manager.

### A.3 Push the code from your machine

The release package already contains a git repository with a clean history.
From the directory that holds the unpacked release:

```bash
cd etisalcom-accounts-release

# Point the existing repo at your new GitHub remote
git remote remove origin 2>/dev/null
git remote add origin https://github.com/<your-username>/etisalcom-accounts.git

# Push the main branch + the v1.0.0 and v1.1.0 tags
git push -u origin main
git push origin --tags
```

The first push will prompt for credentials. Use:
- **Username:** your GitHub username
- **Password:** paste the Personal Access Token from A.2 (NOT your GitHub password)

To avoid typing it every time, cache it (15-min memory) or store it:
```bash
# Option 1: cache for 1 hour
git config --global credential.helper 'cache --timeout=3600'

# Option 2: store in plaintext ~/.git-credentials (less secure, convenient)
git config --global credential.helper store
```

> **Tip:** If you prefer not to be prompted at all, embed the token in the remote
> URL (the token then lives in `.git/config`, so keep that file private):
> ```bash
> git remote set-url origin https://<your-username>:<TOKEN>@github.com/<your-username>/etisalcom-accounts.git
> ```

### A.4 Verify

Refresh the GitHub repo page. You should see all files, the `main` branch, and
two tags (`v1.0.0`, `v1.1.0`) under **Releases / Tags**.

---

## Part B — Deploy to an Ubuntu 22.04 / 24.04 LTS server

### B.1 Server prerequisites

- A fresh Ubuntu 22.04 or 24.04 LTS VPS with **root / sudo** access.
- At least **2 GB RAM, 20 GB disk**.
- The domain `accounts.etisalcom.net` **DNS A record** pointing at the server's
  public IP (do this first — Let's Encrypt needs it to issue the cert).
- Ports **80** and **443** open in the cloud firewall / security group.

### B.2 Get the code onto the server

The cleanest path is to clone the private repo you just pushed. On the server:

```bash
# Install git
sudo apt-get update && sudo apt-get install -y git

# Clone the private repo using your token (no interactive prompt)
cd /tmp
git clone https://<your-username>:<TOKEN>@github.com/<your-username>/etisalcom-accounts.git etisalcom-accounts-src
```

> If you prefer not to put the token on the server's command line, use an SSH
> deploy key instead (GitHub → Settings → Deploy keys → add the server's
> `~/.ssh/id_ed25519.pub`, then clone over SSH).

### B.3 Run the installer

The `install.sh` script provisions everything: Node 20, MySQL 8, Nginx,
Certbot, the systemd service, the DB, the `.env`, and the daily backup cron.

```bash
cd /tmp/etisalcom-accounts-src
sudo bash deploy/install.sh
```

During the run it will prompt you for:
- a **MySQL root password** (set a strong one and record it),
- the **app DB password** for user `etisalcom`.

When it finishes you'll have:
- App at `/opt/etisalcom-accounts/`
- systemd service `etisalcom-accounts` (running)
- MySQL database `etisalcom_accounts`
- Nginx config serving the frontend + proxying `/api` to `:4000`
- `/etc/cron.d/etisalcom-backup` (daily 02:00 mysqldump)

### B.4 Edit the `.env` and set the JWT secret

```bash
sudo nano /opt/etisalcom-accounts/backend/.env
```

Set at minimum:
```ini
JWT_SECRET=<a-long-random-string-at-least-32-chars>   # e.g. openssl rand -hex 32
DB_PASSWORD=<the-app-db-password-you-chose>
CORS_ORIGINS=https://accounts.etisalcom.net
APP_URL=https://accounts.etisalcom.net
```

Generate a strong secret on the server:
```bash
openssl rand -hex 32
```

Restart the backend to pick up the new secret:
```bash
sudo systemctl restart etisalcom-accounts
```

### B.5 Issue the SSL certificate (Let's Encrypt)

The DNS A record must already point at this server.

```bash
sudo bash /opt/etisalcom-accounts/deploy/issue-cert.sh
```

Certbot obtains the cert and auto-configures Nginx for HTTPS. It also installs a
systemd timer that renews the cert automatically before expiry.

### B.6 Seed the database

```bash
sudo bash /opt/etisalcom-accounts/deploy/seed-db.sh
```

This loads the schema, views, and sample seed data (3 companies, 18 products,
5 agents, 3 financial years, sample revenue/expense/budget). After it runs you
can sign in at `https://accounts.etisalcom.net` with:
- **admin@etisalcom.com / Admin@2025**

> **Change this password immediately** after first login (Sign out → login →
> the password can be changed from Configuration → Users, or via the
> change-password API).

### B.7 Verify

```bash
# Service healthy?
sudo systemctl status etisalcom-accounts
curl http://localhost:4000/health      # → {"ok":true,...}

# Nginx + TLS?
curl -I https://accounts.etisalcom.net  # → HTTP/2 200
```

Open `https://accounts.etisalcom.net` in a browser and log in.

---

## Part C — Ongoing updates (push → deploy)

Once the server is set up, every future update is a two-step loop:

**On your machine** (after editing):
```bash
git add -A
git commit -m "feat: <what changed>"
git push origin main
git tag v1.1.1 && git push origin v1.1.1   # optional, for releases
```

**On the server** (to apply the update):
```bash
sudo bash /opt/etisalcom-accounts/deploy/deploy.sh
```

`deploy.sh` does: `git pull` → `npm install --omit=dev` → reload SQL views →
restart the service → reload Nginx. It is non-destructive (it never drops data).
For a schema change, run the migration SQL manually first, then `deploy.sh`.

### Optional: automatic deploy on push (GitHub Actions)

A `.github/workflows/deploy.yml` can SSH into the server and run `deploy.sh`
on every push to `main`. For a private finance app we recommend **manual
deploy** (above) so a human approves each release — but the workflow is
straightforward if you want it later.

---

## Part D — Backup & restore (already set up)

- **Daily backup:** `0 2 * * *` runs `deploy/backup.sh` → gzipped SQL dump in
  `/var/backups/etisalcom-accounts/`, retained 30 days.
- **Manual backup now:** `sudo bash /opt/etisalcom-accounts/deploy/backup.sh`
- **Restore:** `sudo bash /opt/etisalcom-accounts/deploy/restore.sh <file.sql.gz>`
  — it takes a pre-restore safety snapshot first.

Move backups off-server periodically (e.g. rsync to object storage) for
disaster recovery.

---

## Part E — Quick troubleshooting

| Symptom | Check |
| --- | --- |
| Site shows Nginx 502 | `sudo systemctl status etisalcom-accounts`; `journalctl -u etisalcom-accounts -n 50` |
| Login "Invalid credentials" | Confirm DB seeded: `mysql -u etisalcom -p etisalcom_accounts -e "SELECT email FROM users;"` |
| 401 on every API call | JWT_SECRET changed? Tokens are invalidated — log in again. |
| Charts empty | No revenue/expense for the selected FY. Import CSVs or check the selected financial year. |
| Cert renewal fails | `sudo certbot renew --dry-run`; ensure port 80 is reachable. |
| `deploy.sh` view-reload warns | Harmless — views reloaded on next deploy. |

---

## Summary checklist

- [ ] GitHub repo created (private)
- [ ] Personal access token generated (`repo` scope)
- [ ] Code pushed: `git push -u origin main` + tags
- [ ] DNS A record for `accounts.etisalcom.net` → server IP
- [ ] Server: `sudo bash deploy/install.sh`
- [ ] `.env` JWT_SECRET + DB_PASSWORD set
- [ ] `sudo bash deploy/issue-cert.sh` (SSL)
- [ ] `sudo bash deploy/seed-db.sh` (sample data)
- [ ] Logged in at `https://accounts.etisalcom.net`, changed admin password
- [ ] Off-server backup configured
