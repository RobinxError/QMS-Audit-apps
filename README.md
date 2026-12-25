# Total QMS Audit Management

Enterprise Quality Management & Compliance System with role-based access control, Factory Profiles, 19 QMS Audit Sections, CAPA tracking, ISO 9001:2015 Guidelines, Excel & PDF exports, Google Sheets integration, QMS Jobs, and Cloudflare-ready authentication.

## Architecture

```text
GitHub → GitHub Actions → Cloudflare Worker (API) + Cloudflare D1 (SQLite) + EmailJS
                       ↘ Cloudflare Pages (React + TypeScript + Vite)
```

### Authentication Policy
- **Login**: Username or Email + Password (`Remember me` optional) — **no login OTP, no Google Authenticator, no login 2FA**.
- **Registration**: Requires 6-digit Email OTP verification via EmailJS (15-minute expiry, HMAC-SHA256 hashed in D1, 60s resend cooldown, max 5 attempts). Verified accounts remain **Pending Super Admin Approval**.
- **Password Recovery**: Forgot Password → EmailJS 6-digit reset code stored hashed in `password_reset_tokens` → New Password + Confirm New Password → invalidates all prior sessions.
- **Roles**: `Super Admin`, `Manager`, `Executive / Officer`, `Top Management` (public registration never assigns `Super Admin`).
- **Optional Login Notification**: Set `SEND_LOGIN_NOTIFICATION = "true"` in `cloudflare-worker/wrangler.toml` to send a non-blocking sign-in notification email (not an OTP).

## Existing Cloudflare D1 Configuration
- Database name: `total-qms-auth-db`
- Database ID: `7a328aae-2d99-4aab-b994-cf68b596d40c`
- Migrations:
  - `cloudflare-worker/migrations/0001_init.sql` (`users`, `otp_records`, `otp_rate_limits`, `pre_auth_tokens`, `sessions`, `login_history`, `security_alerts`, `security_logs`, `app_state`)
  - `cloudflare-worker/migrations/0002_password_reset_tokens.sql` (`password_reset_tokens`)

## Cloudflare Worker API Endpoints
- `GET /api/health`
- `GET /api/auth/status`
- `POST /api/auth/register`
- `POST /api/auth/verify-email` (alias: `/api/auth/verify-email-otp`)
- `POST /api/auth/resend-otp` (alias: `/api/auth/resend-email-otp`)
- `POST /api/auth/login` (supports `rememberMe`)
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password` (alias: `/api/auth/reset-password-otp`)
- `GET /api/super-admin/overview`, `GET /api/super-admin/users`, `POST .../approve`, `POST .../reject`, `PUT .../role`, `PUT .../status`

## Environment Variables & Secrets

### GitHub Repository Secrets
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `VITE_API_BASE_URL` (HTTPS URL of your deployed Cloudflare Worker)

### Cloudflare Worker Secrets (`npx wrangler secret put <NAME>`)
Never commit real secret values to GitHub or `wrangler.toml`.
- `EMAILJS_PUBLIC_KEY`
- `EMAILJS_PRIVATE_KEY` (optional, if EmailJS private-key mode is enabled)
- `OTP_HMAC_SECRET` (32+ random characters)
- `SESSION_SECRET` (32+ random characters)
- `FIREBASE_WEB_API_KEY` (optional, used only if EmailJS is unavailable)
- `BOOTSTRAP_SETUP_TOKEN` (optional one-time initial Super Admin token)

### Cloudflare Worker `[vars]` (`cloudflare-worker/wrangler.toml`)
- `APP_NAME = "Total QMS Audit Management"`
- `ALLOWED_ORIGINS` (exact HTTPS production domain of your Cloudflare Pages app)
- `EMAILJS_SERVICE_ID = "service_q1hdq8o"`
- `EMAILJS_TEMPLATE_ID = "template_6hxuh7o"`
- `OTP_EXPIRY_MINUTES = "15"`
- `SEND_LOGIN_NOTIFICATION = "false"`

### Cloudflare Pages Environment Variables
- `VITE_API_BASE_URL` = your deployed HTTPS Worker URL (no trailing slash)

## Deployment Commands

```bash
# 1. Install Worker dependencies & apply D1 migrations
cd cloudflare-worker
npm install
npx wrangler d1 migrations apply total-qms-auth-db --remote

# 2. Export & import existing users (if migrating from AI Studio JSON)
node scripts/export-users-sql.mjs
npx wrangler d1 execute total-qms-auth-db --remote --file=migrations/seed-users.local.sql
rm -f migrations/seed-users.local.sql

# 3. Set Cloudflare Worker secrets
npx wrangler secret put EMAILJS_PUBLIC_KEY
npx wrangler secret put OTP_HMAC_SECRET
npx wrangler secret put SESSION_SECRET

# 4. Deploy Worker
npx wrangler deploy

# 5. Build & deploy Cloudflare Pages frontend
cd ..
VITE_API_BASE_URL="https://total-qms-auth-worker.<your-subdomain>.workers.dev" npm run build
npx wrangler pages deploy dist --project-name=qms-audit-apps
```

## EmailJS Dashboard Checklist
1. Service ID: `service_q1hdq8o`, Template ID: `template_6hxuh7o`.
2. Enable **Allow EmailJS API for non-browser applications** in **EmailJS Dashboard → Account → Security**.
3. Ensure your template supports: `to_email`, `to_name`, `otp_code` (or `passcode`), `expiry_minutes`, `from_name`, `subject`, `message`.

## Troubleshooting
- **HTML/404 response on `/api/auth/*`**: `VITE_API_BASE_URL` is missing or points to Pages instead of your Worker.
- **CORS blocked error**: Add the exact HTTPS Pages origin (no trailing slash) to `ALLOWED_ORIGINS` in `cloudflare-worker/wrangler.toml` and redeploy the Worker.
- **EmailJS HTTP 403**: Enable non-browser API access in EmailJS Security settings or configure `EMAILJS_PRIVATE_KEY`.
- **Bengali Guide**: See `CLOUDFLARE_DEPLOY_BN.md` for step-by-step instructions in Bengali.
