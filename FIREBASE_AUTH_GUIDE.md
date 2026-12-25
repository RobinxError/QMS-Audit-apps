# Total QMS Audit Management — Firebase Authentication Setup Guide

This application uses **Firebase Authentication**, **Cloud Firestore**, and **Firebase Cloud Functions** directly from the frontend, making it completely independent of your hosting provider (Cloudflare Pages, Firebase Hosting, Vercel, Netlify, GitHub Pages, or AI Studio).

No custom authentication server, no `VITE_API_BASE_URL`, and no EmailJS configuration are required.

---

## 1. Enable Email/Password Authentication (Required)

1. Open the [Firebase Console](https://console.firebase.google.com/) and select your project (`encoded-list-ck4jk` or your own Firebase project).
2. Go to **Build → Authentication → Sign-in method**.
3. Click **Email/Password**, toggle **Enable**, and click **Save**.
4. *(Optional)* Customize the **Verification** and **Password reset** email sender name and templates under **Authentication → Templates** (set sender name to `Total QMS Audit Management`).

## 2. Add Authorized Domains (Required for Every Host)

Go to **Authentication → Settings → Authorized domains** and add **every** domain where you host the frontend (hostname only, no `https://`):

- `localhost` (development)
- `qms-audit-apps.pages.dev` (Cloudflare Pages)
- Your custom domain (e.g., `qms.yourdomain.com`)
- `*.vercel.app` / `*.netlify.app` / `*.web.app` / `*.firebaseapp.com` (whichever host you use)

If you forget to add a domain, Firebase returns `auth/unauthorized-domain`.

## 3. Firestore Database & Security Rules

- Database ID: `ai-studio-sweaterfactoryau-b7ee53c1-1166-4ab4-9c48-40e0b85f6754` (configured in `firebase-applet-config.json` and `firebase.json`).
- Deploy rules anytime with:
  ```bash
  firebase deploy --only firestore:rules
  ```
- Key collections:
  - `users/{uid}` — Profile fields (`uid`, `fullName`, `username`, `factoryName`, `department`, `designation`, `email`, `role`, `status`, `approvalStatus`, `isPrimarySuperAdmin`, `emailVerified`, `createdAt`, `updatedAt`, `lastLoginAt`). No passwords are ever stored in Firestore.
  - `usernames/{username}` — Atomic lowercase uniqueness lock containing only `{ uid, username, createdAt }` (no email or PII, no list queries).
  - `roles/{roleId}`, `factoryProfiles/{uid}`, `audits/{auditId}`, `qmsJobs/{jobId}`, `securityLogs/{logId}`, `systemConfig/{docId}`.
  - `admins/{uid}` — Read-only admin marker directory writable only in Firebase Console or via Admin SDK.
  - `loginRateLimits/{key}` — Server-side rate limit counters managed strictly by Cloud Functions.

## 4. Deploy Cloud Functions (Required for Username Login)

Email + Password login works immediately without Cloud Functions. To enable **Username + Password** login and live pre-submit username availability checks without exposing any private user data:

```bash
cd functions
npm install
npm run build
cd ..
firebase deploy --only functions
```

*(Note: Deploying Cloud Functions requires the Firebase **Blaze** pay-as-you-go plan. Until deployed, users can sign in with their email address and password, and username uniqueness is still strictly enforced atomically inside Firestore.)*

Set `FIRESTORE_DATABASE_ID` in Functions environment only if you migrate to a different database ID.

## 5. Environment Variables (Optional Hosting Override)

By default, the app reads `firebase-applet-config.json`. To connect a different Firebase project or override values on Cloudflare Pages / Vercel / Netlify / GitHub Actions, set:

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_DATABASE_ID=ai-studio-sweaterfactoryau-b7ee53c1-1166-4ab4-9c48-40e0b85f6754
VITE_FIREBASE_FUNCTIONS_REGION=us-central1
# Optional: omit or leave blank to skip Google Analytics
VITE_FIREBASE_MEASUREMENT_ID=
```

## 6. Deploy Anywhere

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Cloudflare Pages / Netlify:** `public/_redirects` is already included (`/* /index.html 200`).
- **Vercel:** `vercel.json` is already included.
- **Firebase Hosting:** Run `firebase deploy --only hosting`.

## 7. Security & Testing Checklist

- [ ] Register a new user with all 8 fields -> confirm verification email arrives from Firebase.
- [ ] Attempt to sign in before clicking verification link -> verify blocked by the **Verify Your Email Address** gate.
- [ ] Click the verification link -> click **I Have Verified — Check Status** -> verify account moves to **Pending Administrator Approval**.
- [ ] Confirm a newly registered user cannot assign themselves `Super Admin` or set `status: 'Active'` / `approvalStatus: 'Approved'`.
- [ ] Sign in as verified Primary Super Admin (`robin.hossain.ok@gmail.com`) -> approve the new user inside **Super Admin Control Panel**.
- [ ] Confirm the approved user can now access the workspace and refresh the page while staying signed in (**Remember me** checked).
- [ ] Test **Forgot password?** -> verify reset email arrives and updates the password cleanly.
- [ ] Test **Username + Password** login after deploying Cloud Functions.
- [ ] Deploy the same `dist/` build to a second host, add its domain to **Authorized domains**, and confirm login & registration work identically.
