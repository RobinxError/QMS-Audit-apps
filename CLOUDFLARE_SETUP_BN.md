# Total QMS Audit Management — Cloudflare Setup

## Already configured in this project
- Cloudflare D1 database binding `DB` points to `total-qms-auth-db`.
- D1 Database ID is configured in `cloudflare-worker/wrangler.toml`.
- EmailJS Service ID, Template ID, and Public Key are configured for the Worker.
- GitHub Actions applies `migrations/0001_init.sql` to the remote D1 database before deploying the Worker.
- The Worker login route accepts username/email + password and issues a session directly after email-verification and Super Admin approval checks. It does not issue a login OTP.
- Registration email verification remains enabled.

## Required Cloudflare/GitHub settings before automatic deployment
Add these GitHub repository Actions secrets (Settings → Secrets and variables → Actions):
1. `CLOUDFLARE_API_TOKEN` — create a Cloudflare API token with Workers Scripts: Edit, D1: Edit, and Cloudflare Pages: Edit permissions for this project.
2. `CLOUDFLARE_ACCOUNT_ID` — your Cloudflare account ID.
3. `VITE_API_BASE_URL` — the full Worker URL, for example `https://total-qms-auth-worker.<your-workers-subdomain>.workers.dev` (replace the subdomain with the one shown in your Cloudflare account).

Do not put API tokens, private keys, or secret values in source files.

## Required Worker secrets
From the `cloudflare-worker` directory, set these with Wrangler, or add them under Cloudflare Dashboard → Workers & Pages → total-qms-auth-worker → Settings → Variables and Secrets:
- `OTP_HMAC_SECRET` — a unique random secret, at least 32 bytes.
- `SESSION_SECRET` — a different unique random secret, at least 32 bytes.
- `FIREBASE_WEB_API_KEY` — only if the existing password-reset flow needs Firebase Identity Toolkit.
- `EMAILJS_PRIVATE_KEY` — optional; only if EmailJS account security requires it.
- `BOOTSTRAP_SETUP_TOKEN` — optional, only for first Super Admin bootstrap if enabled.

Example commands (run locally; never commit the values):
```bash
cd cloudflare-worker
npx wrangler secret put OTP_HMAC_SECRET
npx wrangler secret put SESSION_SECRET
npx wrangler secret put FIREBASE_WEB_API_KEY
```

## Deployment
1. Commit and push the project to the `main` branch.
2. GitHub Actions installs dependencies, typechecks the Worker, applies the D1 schema, deploys the Worker, then builds and deploys the Pages frontend.
3. Confirm the Worker URL used by `VITE_API_BASE_URL` is correct. If the Worker URL changes, update that GitHub Actions secret and redeploy.

## Important
The D1 database ID and EmailJS public key are identifiers/configuration values, not substitutes for Cloudflare API credentials or Worker cryptographic secrets. The project cannot be deployed from this workspace because it has no access to your Cloudflare or GitHub account.
