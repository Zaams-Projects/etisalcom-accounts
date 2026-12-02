# Security Policy

## Threat model

Etisalcom Accounts is a single-tenant financial application deployed on one
server. The primary assets are: the MySQL database (company financials, user
credentials), JWT signing secret, and SMTP/WhatsApp API credentials in `.env`.

### Threats considered

| Threat | Mitigation |
| --- | --- |
| Credential brute-force | `/api/auth/*` rate-limited to 30 req / 15 min / IP; bcrypt password hashing (cost 10) |
| Privilege escalation | Granular `requirePerm` on every mutating route; admins bypass but role is DB-backed, not client-claimed |
| Company data leakage | Managers are scoped to a `company_id`; SQL `WHERE` clauses enforce it server-side |
| SQL injection | 100% parameterised queries via mysql2 prepared statements; no string concatenation |
| XSS | All user input is HTML-escaped on render (`escapeHTML`); no `innerHTML` with raw user data |
| CSRF | JWT in `Authorization` header (not cookies); no cookie-based auth |
| Session theft | JWT 12h expiry; HTTPS-only (HSTS preload); `Secure` not needed (bearer token) |
| Secret exposure | `.env` is chmod 600, owned by `etisalcom`, git-ignored; secrets generated at install |
| Process compromise | systemd hardening: `NoNewPrivileges`, `ProtectSystem=full`, `ProtectHome`, `ProtectKernelTunables`, `ProtectKernelModules`, `ProtectControlGroups`, `RestrictSUIDSGID` |
| Data loss | Daily mysqldump (30-day retention); pre-restore safety snapshots |
| Audit tampering | `audit_log` is append-only; no `UPDATE`/`DELETE` routes touch it |

## Hardening checklist (already applied by `install.sh`)

- [x] HTTPS-only with HSTS preload (2-year, includeSubDomains)
- [x] TLS 1.2 / 1.3 only, modern cipher suites, OCSP stapling
- [x] Security headers: `X-Frame-Options SAMEORIGIN`, `X-Content-Type-Options nosniff`, `Referrer-Policy`, `X-XSS-Protection`
- [x] Nginx rate limiting (`limit_req` 20 r/s, burst 40)
- [x] UFW firewall: OpenSSH + Nginx Full only
- [x] Hardened systemd service (no new privs, protected system/home/kernel)
- [x] Dedicated `etisalcom` system user (no login shell, no home)
- [x] `.env` chmod 600, owned by service user
- [x] Daily automated backups with retention
- [x] bcrypt password hashing
- [x] JWT auth with 12h expiry
- [x] Parameterised SQL everywhere
- [x] Append-only audit log

## Post-install hardening (recommended)

After a fresh install, take these additional steps for production:

1. **Change the admin password** immediately (Configuration → Users, or log in
   and use the profile menu).
2. **Rotate the seed users** — delete `manager.ict@etisalcom.com` and
   `viewer@etisalcom.com` if not needed, or change their passwords.
3. **Restrict SSH** — disable password auth (`PasswordAuthentication no` in
   `/etc/ssh/sshd_config`), use key-only auth, consider changing the SSH port.
4. **Enable MySQL binary logging** for point-in-time recovery if your backup
   interval is insufficient.
5. **Set up log rotation** — the app logs to journald (already rotated); review
   `/var/log/etisalcom-accounts/` and add logrotate if you write custom logs.
6. **Configure fail2ban** for SSH and Nginx to auto-ban repeat offenders.
7. **Review CORS** — `CORS_ORIGINS` should list only your production domain.

## Emergency admin reset

If the admin password is lost and you have shell access:

```bash
# Generate a new bcrypt hash for "NewPassword123"
cd /opt/etisalcom-accounts/backend
node -e "const b=require('bcryptjs');console.log(b.hashSync('NewPassword123',10))"

# Apply it
mysql -u etisalcom -p etisalcom_accounts -e \
  "UPDATE users SET password_hash='<hash-from-above>' WHERE email='admin@etisalcom.com';"
```

Then log in and change it again through the UI.

## Responsible disclosure

Found a security vulnerability? Please report it **privately** — do not open a
public GitHub issue.

- Email: **security@etisalcom.com**
- Include: description, reproduction steps, affected versions, suggested fix.
- We acknowledge within 48 hours and aim for a fix within 30 days.

Please do not test against the production instance. Use the local `preview.html`
build or a staging deployment.

## Dependency security

- Backend dependencies are pinned in `backend/package.json`.
- Run `npm audit` regularly: `cd backend && npm audit`.
- The frontend has **no dependencies** (vanilla JS), eliminating an entire class
  of supply-chain risk.
- Node 20 LTS is required (`engines` field in `package.json`).
