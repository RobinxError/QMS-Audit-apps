# Total QMS Audit Management — Cloudflare Web Hosting গাইড (বাংলা)

এই গাইড অনুসরণ করে আপনি **GitHub + Cloudflare Workers + Cloudflare D1 + Cloudflare Pages + EmailJS** দিয়ে আপনার **Total QMS Audit Management** ওয়েবসাইটটি সম্পূর্ণ লাইভ হোস্টিং করতে পারবেন।

> **নিরাপত্তা নোট:** কোনো API key, `EMAILJS_PUBLIC_KEY`, `OTP_HMAC_SECRET` বা `SESSION_SECRET` কখনোই GitHub-এ বা সোর্স কোডে লিখবেন না। সব সিক্রেট Cloudflare Worker Secrets / GitHub Secrets-এ সেট করুন।

---

## ১. আর্কিটেকচার এক নজরে

```text
User Browser
   ↓ HTTPS
Cloudflare Pages (React + Vite Frontend Hosting)
   ↓ HTTPS API (VITE_API_BASE_URL)
Cloudflare Workers (Authentication, OTP, RBAC, Session API)
   ├── Cloudflare D1 Database (total-qms-auth-db)
   └── EmailJS REST API (Registration OTP, Reset Code, Optional Login Alert)
```

---

## ২. প্রোজেক্টে আগে থেকেই যা কনফিগার করা আছে
- **D1 Database Name:** `total-qms-auth-db`
- **D1 Database ID:** `7a328aae-2d99-4aab-b994-cf68b596d40c` (`cloudflare-worker/wrangler.toml`-এ যুক্ত আছে)
- **EmailJS Service ID:** `service_q1hdq8o`
- **EmailJS Template ID:** `template_6hxuh7o`
- **OTP Expiry:** `15` মিনিট (রিজিস্ট্রেশন ও পাসওয়ার্ড রিসেটে)
- **Login Policy:** সরাসরি **Username/Email + Password** (`Remember me` সহ) — **কোনো লগইন OTP বা Authenticator অ্যাপ লাগবে না**

---

## ৩. ধাপ ১ — EmailJS সেটআপ
1. **EmailJS Dashboard** লগইন করুন।
2. **Account → Security**-এ যান এবং **"Allow EmailJS API for non-browser applications"** অপশনটি **ON** করুন।
3. **Email Services**-এ নিশ্চিত করুন `service_q1hdq8o` কানেক্টেড আছে।
4. **Email Templates → `template_6hxuh7o`**-এ নিশ্চিত করুন নিচের ভেরিয়েবলগুলো আছে:
   - `to_email` *(To Email ফিল্ডে `{{to_email}}` দিন)*
   - `to_name`
   - `otp_code` *(বা `passcode`)*
   - `expiry_minutes`
   - `from_name` *(Total QMS Audit Management)*
   - `subject`
   - `message`

---

## ৪. ধাপ ২ — Cloudflare Worker ও D1 Database লাইভ করুন
আপনার কম্পিউটারের টার্মিনালে (Node.js 20+ ইনস্টল থাকতে হবে):

```bash
# ১) Worker ফোল্ডারে যান ও প্যাকেজ ইনস্টল করুন
cd cloudflare-worker
npm install

# ২) Cloudflare অ্যাকাউন্টে লগইন করুন
npx wrangler login

# ৩) D1 ডাটাবেসে নিরাপদ মাইগ্রেশন চালান (ডেটা মুছবে না)
npx wrangler d1 migrations apply total-qms-auth-db --remote
```

*(ঐচ্ছিক)* যদি AI Studio-র পুরনো ইউজার অ্যাকাউন্টগুলো D1-এ ইমপোর্ট করতে চান:
```bash
node scripts/export-users-sql.mjs
npx wrangler d1 execute total-qms-auth-db --remote --file=migrations/seed-users.local.sql
rm -f migrations/seed-users.local.sql
```

এবার **Worker Secrets** সেট করুন (প্রতিটি কমান্ড রান করলে ভ্যালু পেস্ট করতে বলবে):
```bash
npx wrangler secret put EMAILJS_PUBLIC_KEY
npx wrangler secret put OTP_HMAC_SECRET
npx wrangler secret put SESSION_SECRET

# প্রয়োজনে নিচেরগুলোও দিতে পারেন:
npx wrangler secret put EMAILJS_PRIVATE_KEY
npx wrangler secret put BOOTSTRAP_SETUP_TOKEN
npx wrangler secret put FIREBASE_WEB_API_KEY
```
- `OTP_HMAC_SECRET` ও `SESSION_SECRET`-এর জন্য কমপক্ষে ৩২ অক্ষরের আলাদা র‍্যান্ডম টেক্সট ব্যবহার করুন।
- *(ঐচ্ছিক)* সফল লগইনের পর নোটিফিকেশন ইমেইল (লগইন OTP নয়) পাঠাতে চাইলে `cloudflare-worker/wrangler.toml`-এ `SEND_LOGIN_NOTIFICATION = "true"` করুন।

এবার **Cloudflare Worker ডিপ্লয় করুন**:
```bash
npx wrangler deploy
```
ডিপ্লয় শেষে আপনি একটি লাইভ Worker URL পাবেন, যেমন:
`https://total-qms-auth-worker.<your-subdomain>.workers.dev`

এই URL-টি কপি করে রাখুন এবং যাচাই করুন:
`https://total-qms-auth-worker.<your-subdomain>.workers.dev/api/health` → `{"success":true,...}` দেখাতে হবে।

---

## ৫. ধাপ ৩ — Cloudflare Pages-এ ওয়েবসাইট হোস্টিং

আপনি **দুইভাবে** Cloudflare Pages হোস্ট করতে পারেন:

### পদ্ধতি A: Cloudflare Dashboard দিয়ে (সবচেয়ে সহজ)
1. **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**।
2. আপনার GitHub রিপোজিটরি (**`RobinxError/QMS-Audit-apps`**) সিলেক্ট করুন।
3. **Build Settings** নিচের মতো দিন:
   - **Production branch:** `main`
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. **Environment variables (Production)**-এ যোগ করুন:
   - **Variable name:** `VITE_API_BASE_URL`
   - **Value:** ধাপ ২-এ পাওয়া Worker HTTPS URL *(শেষে `/` দেবেন না)*
5. **Save and Deploy** ক্লিক করুন।
6. ডিপ্লয় শেষে আপনার লাইভ সাইট URL পাবেন (যেমন: `https://qms-audit-apps.pages.dev`)।

### পদ্ধতি B: GitHub Actions অটো-ডিপ্লয় (Push করলেই লাইভ হবে)
GitHub Repository → **Settings → Secrets and variables → Actions → New repository secret**-এ নিচের ৩টি Secret যোগ করুন:
1. `CLOUDFLARE_API_TOKEN` *(Cloudflare → My Profile → API Tokens → Workers & Pages + D1 Edit permission)*
2. `CLOUDFLARE_ACCOUNT_ID` *(Cloudflare Dashboard ডান পাশের Sidebar থেকে কপি করুন)*
3. `VITE_API_BASE_URL` *(ধাপ ২-এর Worker HTTPS URL, শেষে `/` ছাড়া)*

এরপর `main` ব্রাঞ্চে Push করলেই `.github/workflows/cloudflare-deploy.yml` স্বয়ংক্রিয়ভাবে:
1. Worker typecheck করবে
2. D1 migration নিরাপদে চালাবে
3. Worker deploy করবে
4. Frontend lint ও build করবে
5. Cloudflare Pages-এ deploy করবে

### পদ্ধতি C: টার্মিনাল থেকে ম্যানুয়াল Pages Deploy
```bash
cd ..
npm install
VITE_API_BASE_URL="https://total-qms-auth-worker.<your-subdomain>.workers.dev" npm run build
npx wrangler pages deploy dist --project-name=qms-audit-apps
```

---

## ৬. ধাপ ৪ — Custom Domain ও CORS আপডেট
1. **Cloudflare Pages → Custom domains → Set up a custom domain**-এ আপনার নিজস্ব ডোমেইন (যেমন `https://app.yourdomain.com`) যোগ করুন।
2. `cloudflare-worker/wrangler.toml`-এ `ALLOWED_ORIGINS` আপডেট করুন (একাধিক ডোমেইন হলে কমা দিয়ে লিখুন, শেষে `/` ছাড়া):
   ```toml
   ALLOWED_ORIGINS = "https://qms-audit-apps.pages.dev,https://app.yourdomain.com"
   ```
3. পরিবর্তনের পর Worker আবার ডিপ্লয় করুন:
   ```bash
   cd cloudflare-worker && npx wrangler deploy
   ```
4. Firebase ব্যবহার করলে **Firebase Console → Authentication → Settings → Authorized domains**-এও আপনার লাইভ Pages ও কাস্টম ডোমেইন যোগ করুন।

---

## ৭. ধাপ ৫ — লাইভ ওয়েবসাইট টেস্টিং চেকলিস্ট
1. **স্বাস্থ্য পরীক্ষা:** `<worker-url>/api/health` এবং `<worker-url>/api/auth/status` খুলুন → `emailConfigured: true` দেখাতে হবে।
2. **নতুন রেজিস্ট্রেশন:** লাইভ সাইটে Register করুন → ইমেইলে ৬-সংখ্যার OTP যাবে → কোড দিয়ে যাচাই করুন → স্ট্যাটাস **Pending Approval** দেখাবে।
3. **Super Admin অনুমোদন:** Super Admin অ্যাকাউন্টে লগইন করে নতুন ইউজারকে রোলসহ Approve করুন।
4. **সরাসরি লগইন:** Username অথবা Email + Password (চাইলে `Remember me` টিক দিয়ে) লগইন করুন → **কোনো লগইন OTP ছাড়াই** সরাসরি Dashboard খুলবে।
5. **Forgot Password:** Forgot password → ইমেইলে রিসেট কোড যাবে → নতুন পাসওয়ার্ড দিন → পুরনো সব সেশন লগআউট হবে।
6. **Logout:** Logout ক্লিক করলে সেশন শেষ হয়ে Login পেজে ফিরবে।

---

## ৮. সাধারণ সমস্যা ও সমাধান (Troubleshooting)

| সমস্যা | সম্ভাব্য কারণ | সমাধান |
| :--- | :--- | :--- |
| রেজিস্ট্রেশনে *"Email verification service is temporarily unavailable"* | `VITE_API_BASE_URL` সেট করা নেই অথবা Worker-এ `EMAILJS_PUBLIC_KEY` দেওয়া নেই | Pages ও GitHub-এ সঠিক HTTPS `VITE_API_BASE_URL` দিন এবং `npx wrangler secret put EMAILJS_PUBLIC_KEY` চালিয়ে পুনরায় deploy করুন |
| ব্রাউজার কনসোলে **CORS error** | Pages ডোমেইন `ALLOWED_ORIGINS`-এ নেই | `wrangler.toml`-এ সঠিক `https://...` ডোমেইন (শেষে `/` ছাড়া) যোগ করে `npx wrangler deploy` দিন |
| **EmailJS HTTP 403** | Non-browser API বন্ধ আছে | EmailJS Dashboard → **Account → Security** থেকে **Allow EmailJS API for non-browser applications** চালু করুন |
| API কলে **HTML / 404** আসে | Frontend Worker-এর বদলে Pages-এ request পাঠাচ্ছে | `VITE_API_BASE_URL` ঠিক করে নতুন করে `npm run build` / Pages redeploy করুন |
| **D1 error: no such table** | মাইগ্রেশন রান হয়নি | `cd cloudflare-worker && npx wrangler d1 migrations apply total-qms-auth-db --remote` চালান |
| **Invalid session / লগইন থাকছে না** | `http://` ব্যবহার বা ভুল Cookie origin | সর্বদা `https://` ডোমেইন ব্যবহার করুন এবং `ALLOWED_ORIGINS`-এ সঠিক origin নিশ্চিত করুন |
