import {
  generateSecureOtp6,
  hashPasswordPbkdf2,
  hmacSha256Hex,
  maskEmail,
  randomHex,
  sha256Hex,
  timingSafeEqualHex,
  verifyPasswordPbkdf2,
} from './crypto';
import { isEmailJsReady, sendLoginNotificationViaEmailJs, sendOtpViaEmailJs } from './emailjs';
import { sendFirebasePasswordResetViaRest, verifyFirebaseIdToken } from './firebase';
import {
  ALLOWED_ROLES,
  PUBLIC_REGISTRATION_ROLES,
  type ClientUser,
  type DbUserRow,
  type Env,
  type OtpPurpose,
} from './types';

const SESSION_COOKIE = 'sa_session';
const STANDARD_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const STANDARD_REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const ADMIN_REMEMBER_TTL_MS = 24 * 60 * 60 * 1000;
const PRE_AUTH_TTL_MS = 20 * 60 * 1000; // Covers 15-min OTP + buffer
const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const OTP_SEND_WINDOW_MS = 15 * 60 * 1000;

function getOtpExpiryMinutes(env: Env): number {
  const n = Number(env.OTP_EXPIRY_MINUTES || '15');
  return Number.isFinite(n) && n >= 5 && n <= 60 ? Math.floor(n) : 15;
}

function getCooldownSeconds(env: Env): number {
  const n = Number(env.OTP_RESEND_COOLDOWN_SECONDS || '60');
  return Number.isFinite(n) && n >= 15 && n <= 300 ? Math.floor(n) : 60;
}

function getMaxVerifyAttempts(env: Env): number {
  const n = Number(env.OTP_MAX_VERIFY_ATTEMPTS || '5');
  return Number.isFinite(n) && n >= 3 && n <= 10 ? Math.floor(n) : 5;
}

function getMaxSendsPerWindow(env: Env): number {
  const n = Number(env.OTP_MAX_SENDS_PER_WINDOW || '5');
  return Number.isFinite(n) && n >= 2 && n <= 20 ? Math.floor(n) : 5;
}

function getOtpSecret(env: Env): string | null {
  const s = (env.OTP_HMAC_SECRET || env.SESSION_SECRET || '').trim();
  return s.length >= 16 ? s : null;
}

function isSuperAdminRole(role: string): boolean {
  return (role || '').trim().toLowerCase() === 'super admin';
}

function isReservedAdminRole(role: string): boolean {
  return ['super admin', 'admin', 'super administrator', 'primary super admin'].includes(
    (role || '').trim().toLowerCase()
  );
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function sanitizeText(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function validatePassword(pw: string): string | null {
  if (typeof pw !== 'string' || pw.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (pw.length > 128) return 'Password cannot exceed 128 characters.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) {
    return 'Password must include both letters and numbers.';
  }
  return null;
}

function getClientIp(req: Request): string {
  return (
    req.headers.get('CF-Connecting-IP') ||
    req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.get('Cookie') || '';
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function buildSessionCookie(token: string, maxAgeSec: number, isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function buildClearCookie(isHttps: boolean): string {
  return buildSessionCookie('', 0, isHttps);
}

function getAllowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin')?.replace(/\/+$/, '') || '';
  const allowed = getAllowedOrigins(env);
  const headers: Record<string, string> = {
    Vary: 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
  if (origin && allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Access-Control-Allow-Methods'] = 'GET,POST,PUT,DELETE,OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type,Authorization';
  }
  return headers;
}

function isOriginPermitted(req: Request, env: Env): boolean {
  const origin = req.headers.get('Origin')?.replace(/\/+$/, '') || '';
  if (!origin) return true; // Non-browser server calls / same-origin
  const allowed = getAllowedOrigins(env);
  return allowed.includes(origin);
}

function jsonResponse(
  req: Request,
  env: Env,
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(req, env),
      ...extraHeaders,
    },
  });
}

function rowToClientUser(row: DbUserRow): ClientUser {
  let factoryIds: string[] = [];
  try {
    const parsed = JSON.parse(row.assigned_factory_ids_json || '[]');
    if (Array.isArray(parsed)) factoryIds = parsed.map(String);
  } catch {
    factoryIds = [];
  }
  return {
    id: row.id,
    registrationId: row.registration_id || row.id,
    firebaseUid: row.firebase_uid || undefined,
    username: row.username,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    requestedRole: row.requested_role || undefined,
    department: row.department,
    designation: row.designation || '',
    requestedFactoryName: row.requested_factory_name || '',
    assignedFactoryIds: factoryIds,
    status: row.status,
    emailVerified: Boolean(row.email_verified),
    emailVerifiedAt: row.email_verified_at || undefined,
    approvalStatus: row.approval_status,
    approvedBy: row.approved_by || undefined,
    approvedAt: row.approved_at || undefined,
    rejectedBy: row.rejected_by || undefined,
    rejectedAt: row.rejected_at || undefined,
    rejectionReason: row.rejection_reason || undefined,
    isPrimarySuperAdmin: Boolean(row.is_primary_super_admin),
    twoFactorEnabled: false,
    twoFactorMethod: 'none',
    createdAt: row.created_at,
    updatedAt: row.updated_at || undefined,
    lastLoginAt: row.last_login_at || undefined,
  };
}

async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

async function checkOtpSendLimit(
  env: Env,
  rateKey: string
): Promise<{ allowed: boolean; retryAfterSeconds?: number; error?: string }> {
  const now = Date.now();
  const cooldownMs = getCooldownSeconds(env) * 1000;
  const maxSends = getMaxSendsPerWindow(env);

  const row = await env.DB.prepare(
    'SELECT timestamps_json, last_sent_at FROM otp_rate_limits WHERE rate_key = ?'
  )
    .bind(rateKey)
    .first<{ timestamps_json: string; last_sent_at: number }>();

  let timestamps: number[] = [];
  if (row?.timestamps_json) {
    try {
      const parsed = JSON.parse(row.timestamps_json);
      if (Array.isArray(parsed)) {
        timestamps = parsed.filter((ts) => typeof ts === 'number' && now - ts < OTP_SEND_WINDOW_MS);
      }
    } catch {
      timestamps = [];
    }
  }

  if (row?.last_sent_at && now - row.last_sent_at < cooldownMs) {
    const retryAfterSeconds = Math.ceil((cooldownMs - (now - row.last_sent_at)) / 1000);
    return {
      allowed: false,
      retryAfterSeconds,
      error: `Please wait ${retryAfterSeconds}s before requesting a new verification code.`,
    };
  }

  if (timestamps.length >= maxSends) {
    const retryAfterSeconds = Math.ceil((OTP_SEND_WINDOW_MS - (now - timestamps[0])) / 1000);
    return {
      allowed: false,
      retryAfterSeconds,
      error: `Too many OTP requests. Please try again in ${Math.ceil(retryAfterSeconds / 60)} minutes.`,
    };
  }

  return { allowed: true };
}

async function recordOtpSend(env: Env, rateKey: string): Promise<void> {
  const now = Date.now();
  const row = await env.DB.prepare('SELECT timestamps_json FROM otp_rate_limits WHERE rate_key = ?')
    .bind(rateKey)
    .first<{ timestamps_json: string }>();

  let timestamps: number[] = [];
  if (row?.timestamps_json) {
    try {
      const parsed = JSON.parse(row.timestamps_json);
      if (Array.isArray(parsed)) {
        timestamps = parsed.filter((ts) => typeof ts === 'number' && now - ts < OTP_SEND_WINDOW_MS);
      }
    } catch {
      timestamps = [];
    }
  }
  timestamps.push(now);

  await env.DB.prepare(
    `INSERT INTO otp_rate_limits (rate_key, timestamps_json, last_sent_at)
     VALUES (?, ?, ?)
     ON CONFLICT(rate_key) DO UPDATE SET timestamps_json = excluded.timestamps_json, last_sent_at = excluded.last_sent_at`
  )
    .bind(rateKey, JSON.stringify(timestamps), now)
    .run();
}

async function createAndStoreOtp(
  env: Env,
  params: { email: string; purpose: OtpPurpose; userId?: string; ip: string }
): Promise<{ code: string; expiresInSeconds: number }> {
  const secret = getOtpSecret(env);
  if (!secret) {
    throw new Error('OTP_HMAC_SECRET_MISSING');
  }
  const cleanEmail = params.email.toLowerCase().trim();
  const expiryMinutes = getOtpExpiryMinutes(env);
  const expiryMs = expiryMinutes * 60 * 1000;
  const maxAttempts = getMaxVerifyAttempts(env);
  const now = Date.now();

  // Invalidate any previous unused OTPs for same email + purpose
  await env.DB.prepare(
    'UPDATE otp_records SET used = 1 WHERE email = ? AND purpose = ? AND used = 0'
  )
    .bind(cleanEmail, params.purpose)
    .run();

  const code = generateSecureOtp6();
  const salt = randomHex(16);
  const codeHash = await hmacSha256Hex(secret, `${salt}:${code}`);
  const id = `otp_${randomHex(8)}`;

  await env.DB.prepare(
    `INSERT INTO otp_records
      (id, user_id, email, purpose, code_hash, salt, expires_at, attempts, max_attempts, used, requested_by_ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?)`
  )
    .bind(id, params.userId || null, cleanEmail, params.purpose, codeHash, salt, now + expiryMs, maxAttempts, params.ip, now)
    .run();

  await recordOtpSend(env, `${cleanEmail}:${params.purpose}`);
  await recordOtpSend(env, `ip:${params.ip}:${params.purpose}`);

  return { code, expiresInSeconds: Math.floor(expiryMs / 1000) };
}

async function verifyStoredOtp(
  env: Env,
  params: { email: string; purpose: OtpPurpose; code: string }
): Promise<{ valid: boolean; expired?: boolean; maxAttemptsReached?: boolean; error?: string }> {
  const secret = getOtpSecret(env);
  if (!secret) {
    return { valid: false, error: 'Server OTP secret is not configured.' };
  }
  const cleanCode = (params.code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, error: 'Please enter a valid 6-digit verification code.' };
  }
  const cleanEmail = params.email.toLowerCase().trim();
  const record = await env.DB.prepare(
    `SELECT * FROM otp_records
     WHERE email = ? AND purpose = ? AND used = 0
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(cleanEmail, params.purpose)
    .first<{
      id: string;
      code_hash: string;
      salt: string;
      expires_at: number;
      attempts: number;
      max_attempts: number;
    }>();

  if (!record) {
    return {
      valid: false,
      expired: true,
      error: 'No active verification code found. Please request a new code.',
    };
  }

  if (Date.now() > record.expires_at) {
    await env.DB.prepare('UPDATE otp_records SET used = 1 WHERE id = ?').bind(record.id).run();
    return {
      valid: false,
      expired: true,
      error: 'Your verification code has expired. Please request a new code.',
    };
  }

  if (record.attempts >= record.max_attempts) {
    await env.DB.prepare('UPDATE otp_records SET used = 1 WHERE id = ?').bind(record.id).run();
    return {
      valid: false,
      maxAttemptsReached: true,
      error: 'Your verification code has expired. Please request a new code.',
    };
  }

  const computed = await hmacSha256Hex(secret, `${record.salt}:${cleanCode}`);
  if (!timingSafeEqualHex(computed, record.code_hash)) {
    const nextAttempts = record.attempts + 1;
    const remaining = Math.max(0, record.max_attempts - nextAttempts);
    await env.DB.prepare('UPDATE otp_records SET attempts = ?, used = ? WHERE id = ?')
      .bind(nextAttempts, remaining === 0 ? 1 : 0, record.id)
      .run();
    return {
      valid: false,
      maxAttemptsReached: remaining === 0,
      error:
        remaining === 0
          ? 'Your verification code has expired. Please request a new code.'
          : 'Invalid verification code. Please try again.',
    };
  }

  // Single-use atomic invalidation
  const update = await env.DB.prepare('UPDATE otp_records SET used = 1 WHERE id = ? AND used = 0')
    .bind(record.id)
    .run();
  if (!update.meta.changes) {
    return {
      valid: false,
      expired: true,
      error: 'This verification code has already been used. Please request a new one.',
    };
  }
  return { valid: true };
}

async function createPreAuth(
  env: Env,
  userId: string,
  purpose: string,
  ip: string
): Promise<string> {
  const raw = `pre_${randomHex(32)}`;
  const hash = await sha256Hex(raw);
  const now = Date.now();
  await env.DB.prepare(
    'INSERT INTO pre_auth_tokens (token_hash, user_id, purpose, ip, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(hash, userId, purpose, ip, now + PRE_AUTH_TTL_MS, now)
    .run();
  return raw;
}

async function lookupPreAuth(
  env: Env,
  rawToken: string,
  purpose: string
): Promise<{ tokenHash: string; userId: string } | null> {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const hash = await sha256Hex(rawToken);
  const row = await env.DB.prepare(
    'SELECT token_hash, user_id, expires_at FROM pre_auth_tokens WHERE token_hash = ? AND purpose = ?'
  )
    .bind(hash, purpose)
    .first<{ token_hash: string; user_id: string; expires_at: number }>();
  if (!row) return null;
  if (Date.now() > row.expires_at) {
    await env.DB.prepare('DELETE FROM pre_auth_tokens WHERE token_hash = ?').bind(hash).run();
    return null;
  }
  return { tokenHash: row.token_hash, userId: row.user_id };
}

async function consumePreAuth(env: Env, tokenHash: string): Promise<void> {
  await env.DB.prepare('DELETE FROM pre_auth_tokens WHERE token_hash = ?').bind(tokenHash).run();
}

async function issueSession(
  req: Request,
  env: Env,
  user: DbUserRow,
  rememberMe = false
): Promise<Response> {
  const rawToken = `ses_${randomHex(32)}`;
  const tokenHash = await sha256Hex(rawToken);
  const ttlMs = isSuperAdminRole(user.role)
    ? rememberMe
      ? ADMIN_REMEMBER_TTL_MS
      : ADMIN_SESSION_TTL_MS
    : rememberMe
    ? STANDARD_REMEMBER_TTL_MS
    : STANDARD_SESSION_TTL_MS;
  const now = Date.now();
  const expiresAt = now + ttlMs;
  const ip = getClientIp(req);

  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, user_id, ip, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(tokenHash, user.id, ip, expiresAt, now)
    .run();

  await env.DB.prepare(
    'UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?'
  )
    .bind(new Date(now).toISOString(), user.id)
    .run();

  const isHttps = new URL(req.url).protocol === 'https:';
  return jsonResponse(
    req,
    env,
    {
      success: true,
      user: rowToClientUser(user),
      expiresAt: new Date(expiresAt).toISOString(),
    },
    200,
    {
      'Set-Cookie': buildSessionCookie(rawToken, Math.floor(ttlMs / 1000), isHttps),
    }
  );
}

async function getSessionUser(req: Request, env: Env): Promise<{ user: DbUserRow; tokenHash: string } | null> {
  let rawToken = '';
  const authHeader = req.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  } else {
    rawToken = parseCookies(req)[SESSION_COOKIE] || '';
  }
  if (!rawToken) return null;
  const tokenHash = await sha256Hex(rawToken);
  const row = await env.DB.prepare(
    `SELECT s.expires_at, u.*
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  )
    .bind(tokenHash)
    .first<DbUserRow & { expires_at: number }>();
  if (!row) return null;
  if (Date.now() > row.expires_at) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  if (row.status !== 'Active' || !row.email_verified || row.approval_status !== 'Approved') {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    return null;
  }
  return { user: row, tokenHash };
}

async function logSecurityEvent(
  env: Env,
  actor: DbUserRow | null,
  action: string,
  details: string,
  ip: string,
  targetUserId?: string,
  targetUsername?: string
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO security_logs (id, actor_id, actor_username, actor_role, action, target_user_id, target_username, details, ip, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      `log_${randomHex(6)}`,
      actor?.id || null,
      actor?.username || 'system',
      actor?.role || null,
      action,
      targetUserId || null,
      targetUsername || null,
      details.slice(0, 300),
      ip,
      new Date().toISOString()
    )
    .run();
}

async function isBootstrapCompleted(env: Env): Promise<boolean> {
  const row = await env.DB.prepare("SELECT value_json FROM app_state WHERE key = 'bootstrap_completed'")
    .first<{ value_json: string }>();
  if (row?.value_json === 'true') return true;
  const superAdmin = await env.DB.prepare(
    'SELECT id FROM users WHERE is_primary_super_admin = 1 LIMIT 1'
  ).first<{ id: string }>();
  return Boolean(superAdmin);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method.toUpperCase();

    if (method === 'OPTIONS') {
      if (!isOriginPermitted(req, env)) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders(req, env) });
    }

    if (method !== 'GET' && method !== 'HEAD' && !isOriginPermitted(req, env)) {
      return jsonResponse(req, env, { success: false, error: 'Cross-origin request rejected.' }, 403);
    }

    const ip = getClientIp(req);
    const isHttps = url.protocol === 'https:';

    try {
      // ---------------------------------------------------------
      // HEALTH & AUTH STATUS
      // ---------------------------------------------------------
      if (pathname === '/api/health' && method === 'GET') {
        return jsonResponse(req, env, {
          success: true,
          service: 'total-qms-auth-worker',
          emailConfigured: isEmailJsReady(env),
          otpExpiryMinutes: getOtpExpiryMinutes(env),
        });
      }

      if (pathname === '/api/auth/status' && method === 'GET') {
        const bootstrapDone = await isBootstrapCompleted(env);
        const adminRow = await env.DB.prepare(
          "SELECT id FROM users WHERE LOWER(role) = 'super admin' AND status = 'Active' LIMIT 1"
        ).first<{ id: string }>();
        const emailConfigured = isEmailJsReady(env);

        return jsonResponse(req, env, {
          success: true,
          runtime: 'cloudflare-worker',
          emailConfigured,
          emailService: emailConfigured ? 'emailjs' : 'none',
          smtpConfigured: emailConfigured,
          otpExpiryMinutes: getOtpExpiryMinutes(env),
          requireEmailVerification: true,
          requireAdminApproval: true,
          enforceAdmin2FA: false,
          hasAnyAdmin: Boolean(adminRow),
          bootstrapCompleted: bootstrapDone,
          bootstrapRequired: !bootstrapDone,
          bootstrapRequiresToken: Boolean(env.BOOTSTRAP_SETUP_TOKEN?.trim()),
          publicRoles: PUBLIC_REGISTRATION_ROLES,
        });
      }

      // ---------------------------------------------------------
      // REGISTER (15-min hashed OTP via EmailJS -> Pending Approval)
      // ---------------------------------------------------------
      if (pathname === '/api/auth/register' && method === 'POST') {
        const body = await readJson(req);
        const fullName = sanitizeText(body.fullName, 80);
        const username = sanitizeText(body.username, 32).toLowerCase();
        const email = sanitizeText(body.email, 160).toLowerCase();
        const department = sanitizeText(body.department, 100) || 'Quality Operations';
        const designation = sanitizeText(body.designation, 100);
        const factoryName = sanitizeText(body.factoryName, 160);
        const rawRole = sanitizeText(body.requestedRole, 60);
        const password = typeof body.password === 'string' ? body.password : '';

        if (!fullName || !username || !email || !password) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'Please fill in full name, username, email, and password.' },
            400
          );
        }
        if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'Username must be 3-32 characters (letters, numbers, ".", "_", "-").' },
            400
          );
        }
        if (!isValidEmail(email)) {
          return jsonResponse(req, env, { success: false, error: 'Please provide a valid email address.' }, 400);
        }
        const pwError = validatePassword(password);
        if (pwError) {
          return jsonResponse(req, env, { success: false, error: pwError }, 400);
        }

        if (!getOtpSecret(env)) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'Server security secret is not configured. Please contact administration.' },
            503
          );
        }

        const existingUsername = await env.DB.prepare('SELECT id FROM users WHERE LOWER(username) = ?')
          .bind(username)
          .first<{ id: string }>();
        if (existingUsername) {
          return jsonResponse(req, env, { success: false, error: 'Username is already registered.' }, 409);
        }

        const existingEmail = await env.DB.prepare('SELECT id FROM users WHERE LOWER(email) = ?')
          .bind(email)
          .first<{ id: string }>();
        if (existingEmail) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'An account with this email is already registered.' },
            409
          );
        }

        const limit = await checkOtpSendLimit(env, `${email}:email_verify`);
        if (!limit.allowed) {
          return jsonResponse(
            req,
            env,
            { success: false, retryAfterSeconds: limit.retryAfterSeconds, error: limit.error },
            429
          );
        }

        // Never allow public registration to assign Super Admin / Admin privileges
        const safeRole =
          rawRole &&
          !isReservedAdminRole(rawRole) &&
          (PUBLIC_REGISTRATION_ROLES as readonly string[]).includes(rawRole)
            ? rawRole
            : 'Executive / Officer';

        const { hash, salt, algorithm } = await hashPasswordPbkdf2(password);
        const id = `usr-${randomHex(6)}`;
        const registrationId = `QMS-${new Date().getUTCFullYear()}-${randomHex(3).toUpperCase()}`;
        const nowIso = new Date().toISOString();

        await env.DB.prepare(
          `INSERT INTO users
            (id, registration_id, username, email, full_name, role, requested_role, department, designation, requested_factory_name,
             password_hash, salt, hash_algorithm, status, email_verified, approval_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 0, 'Pending', ?)`
        )
          .bind(
            id,
            registrationId,
            username,
            email,
            fullName,
            safeRole,
            safeRole,
            department,
            designation,
            factoryName,
            hash,
            salt,
            algorithm,
            nowIso
          )
          .run();

        const preAuthToken = await createPreAuth(env, id, 'email_verify', ip);
        const otp = await createAndStoreOtp(env, { email, purpose: 'email_verify', userId: id, ip });
        const mail = await sendOtpViaEmailJs(env, {
          toEmail: email,
          toName: fullName,
          code: otp.code,
          purpose: 'email_verify',
          expiryMinutes: getOtpExpiryMinutes(env),
        });

        await logSecurityEvent(
          env,
          null,
          'registration_started',
          `New registration ${registrationId} awaiting 15-min email OTP verification.`,
          ip,
          id,
          username
        );

        return jsonResponse(
          req,
          env,
          {
            success: true,
            registrationId,
            requiresEmailVerification: true,
            approvalRequired: true,
            preAuthToken,
            maskedEmail: maskEmail(email),
            expiresInSeconds: otp.expiresInSeconds,
            otpSent: mail.sent,
            emailConfigured: mail.configured,
            emailService: mail.configured ? 'emailjs' : 'none',
            smtpConfigured: mail.configured,
            message: mail.sent
              ? 'Verification code sent successfully. Please check your email.'
              : mail.error || 'Unable to send verification email. Please try again.',
          },
          201
        );
      }

      // ---------------------------------------------------------
      // VERIFY REGISTRATION EMAIL OTP -> PENDING SUPER ADMIN APPROVAL
      // ---------------------------------------------------------
      if ((pathname === '/api/auth/verify-email-otp' || pathname === '/api/auth/verify-email') && method === 'POST') {
        const body = await readJson(req);
        const preAuthToken = sanitizeText(body.preAuthToken, 200);
        const code = sanitizeText(body.code, 12);

        const pre = await lookupPreAuth(env, preAuthToken, 'email_verify');
        if (!pre) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'Verification session expired. Please sign in or request a new code.' },
            401
          );
        }

        const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
          .bind(pre.userId)
          .first<DbUserRow>();
        if (!user) {
          return jsonResponse(req, env, { success: false, error: 'Account not found.' }, 404);
        }

        const verify = await verifyStoredOtp(env, { email: user.email, purpose: 'email_verify', code });
        if (!verify.valid) {
          return jsonResponse(
            req,
            env,
            {
              success: false,
              expired: Boolean(verify.expired),
              maxAttemptsReached: Boolean(verify.maxAttemptsReached),
              error: verify.error,
            },
            400
          );
        }

        const nowIso = new Date().toISOString();
        await env.DB.prepare(
          'UPDATE users SET email_verified = 1, email_verified_at = ?, updated_at = ? WHERE id = ?'
        )
          .bind(nowIso, nowIso, user.id)
          .run();

        await consumePreAuth(env, pre.tokenHash);

        if (user.approval_status === 'Rejected' || user.status === 'Rejected') {
          return jsonResponse(
            req,
            env,
            {
              success: false,
              error: user.rejection_reason
                ? `Your registration request was rejected: ${user.rejection_reason}`
                : 'Your registration request was rejected by a Super Admin.',
            },
            403
          );
        }

        // Keep new self-registered accounts in Pending Approval until Super Admin approves
        if (user.approval_status !== 'Approved') {
          await env.DB.prepare(
            "UPDATE users SET approval_status = 'Pending', status = 'Pending' WHERE id = ?"
          )
            .bind(user.id)
            .run();

          await logSecurityEvent(
            env,
            user,
            'email_verified_pending_approval',
            'Email OTP verified; account is now Pending Super Admin Approval.',
            ip,
            user.id,
            user.username
          );

          return jsonResponse(req, env, {
            success: true,
            approvalPending: true,
            registrationId: user.registration_id || user.id,
            message:
              'Email verified successfully. Your registration has been submitted successfully and is awaiting Super Admin approval.',
          });
        }

        return issueSession(req, env, { ...user, email_verified: 1, status: 'Active' });
      }

      // ---------------------------------------------------------
      // RESEND REGISTRATION EMAIL OTP
      // ---------------------------------------------------------
      if ((pathname === '/api/auth/resend-email-otp' || pathname === '/api/auth/resend-otp') && method === 'POST') {
        const body = await readJson(req);
        const pre = await lookupPreAuth(env, sanitizeText(body.preAuthToken, 200), 'email_verify');
        if (!pre) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'Verification session expired. Please sign in again.' },
            401
          );
        }

        const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
          .bind(pre.userId)
          .first<DbUserRow>();
        if (!user) {
          return jsonResponse(req, env, { success: false, error: 'Account not found.' }, 404);
        }

        const limit = await checkOtpSendLimit(env, `${user.email.toLowerCase()}:email_verify`);
        if (!limit.allowed) {
          return jsonResponse(
            req,
            env,
            { success: false, retryAfterSeconds: limit.retryAfterSeconds, error: limit.error },
            429
          );
        }

        const otp = await createAndStoreOtp(env, {
          email: user.email,
          purpose: 'email_verify',
          userId: user.id,
          ip,
        });
        const mail = await sendOtpViaEmailJs(env, {
          toEmail: user.email,
          toName: user.full_name,
          code: otp.code,
          purpose: 'email_verify',
          expiryMinutes: getOtpExpiryMinutes(env),
        });
        if (!mail.sent) {
          return jsonResponse(
            req,
            env,
            { success: false, emailConfigured: mail.configured, error: mail.error },
            503
          );
        }

        return jsonResponse(req, env, {
          success: true,
          expiresInSeconds: otp.expiresInSeconds,
          maskedEmail: maskEmail(user.email),
          emailConfigured: true,
          emailService: 'emailjs',
          message: 'Verification code sent successfully. Please check your email.',
        });
      }

      // ---------------------------------------------------------
      // LOGIN (Username/Email + Password against D1 preserving existing hashes)
      // ---------------------------------------------------------
      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJson(req);
        const identifier = sanitizeText(body.usernameOrEmail, 160).toLowerCase();
        const password = typeof body.password === 'string' ? body.password : '';
        const rememberMe = Boolean(body.rememberMe);

        if (!identifier || !password) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'Please enter both username/email and password.' },
            400
          );
        }

        const user = await env.DB.prepare(
          'SELECT * FROM users WHERE LOWER(username) = ? OR LOWER(email) = ? LIMIT 1'
        )
          .bind(identifier, identifier)
          .first<DbUserRow>();

        if (!user) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'Invalid credentials. Please verify your username/email and password.' },
            401
          );
        }

        if (user.locked_until && user.locked_until > Date.now()) {
          const remaining = Math.ceil((user.locked_until - Date.now()) / 1000);
          return jsonResponse(
            req,
            env,
            {
              success: false,
              remainingSeconds: remaining,
              error: `Account temporarily locked due to repeated failed attempts. Try again in ${remaining} seconds.`,
            },
            429
          );
        }

        if (user.status === 'Suspended' || user.status === 'Inactive') {
          return jsonResponse(
            req,
            env,
            {
              success: false,
              error: `This account is currently ${user.status.toLowerCase()}. Please contact the Super Admin.`,
            },
            403
          );
        }

        const pwCheck = await verifyPasswordPbkdf2(
          password,
          user.password_hash,
          user.salt,
          user.hash_algorithm
        );
        if (!pwCheck.valid) {
          const attempts = (user.failed_login_attempts || 0) + 1;
          const lockedUntil = attempts >= LOCKOUT_MAX_ATTEMPTS ? Date.now() + LOCKOUT_DURATION_MS : null;
          await env.DB.prepare(
            'UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?'
          )
            .bind(attempts, lockedUntil, user.id)
            .run();
          return jsonResponse(
            req,
            env,
            {
              success: false,
              error: 'Invalid credentials. Please verify your username/email and password.',
            },
            401
          );
        }

        if (pwCheck.needsUpgrade) {
          const upgraded = await hashPasswordPbkdf2(password);
          await env.DB.prepare(
            'UPDATE users SET password_hash = ?, salt = ?, hash_algorithm = ? WHERE id = ?'
          )
            .bind(upgraded.hash, upgraded.salt, upgraded.algorithm, user.id)
            .run();
        }

        if (!user.email_verified) {
          const preAuthToken = await createPreAuth(env, user.id, 'email_verify', ip);
          return jsonResponse(
            req,
            env,
            {
              success: false,
              requiresEmailVerification: true,
              preAuthToken,
              maskedEmail: maskEmail(user.email),
              emailConfigured: isEmailJsReady(env),
              emailService: isEmailJsReady(env) ? 'emailjs' : 'none',
              error: 'Your email is not verified yet. Please verify your registration email code first.',
            },
            403
          );
        }

        if (user.approval_status === 'Rejected' || user.status === 'Rejected') {
          return jsonResponse(
            req,
            env,
            {
              success: false,
              error: user.rejection_reason
                ? `Your registration request was rejected: ${user.rejection_reason}`
                : 'Your registration request was rejected by a Super Admin.',
            },
            403
          );
        }

        if (user.approval_status === 'Pending' || user.status === 'Pending') {
          return jsonResponse(
            req,
            env,
            {
              success: false,
              approvalPending: true,
              error:
                'Your registration has been submitted successfully and is awaiting Super Admin approval.',
            },
            403
          );
        }

        // Direct login — NO login OTP / NO 2FA / NO Authenticator app required.
        await env.DB.prepare(
          `INSERT INTO login_history (id, user_id, username, email, role, login_type, status, reason, ip, user_agent, timestamp)
           VALUES (?, ?, ?, ?, ?, ?, 'success', 'Authenticated', ?, ?, ?)`
        )
          .bind(
            `lh_${randomHex(6)}`,
            user.id,
            user.username,
            user.email,
            user.role,
            isSuperAdminRole(user.role) ? 'admin' : 'standard',
            ip,
            sanitizeText(req.headers.get('User-Agent') || 'unknown', 200),
            new Date().toISOString()
          )
          .run();

        // Optional non-blocking login notification email (never blocks sign-in)
        if ((env as unknown as Record<string, string | undefined>).SEND_LOGIN_NOTIFICATION === 'true') {
          void sendLoginNotificationViaEmailJs(env, {
            toEmail: user.email,
            toName: user.full_name,
            ip,
            loginTimeIso: new Date().toISOString(),
          });
        }

        return issueSession(req, env, user, rememberMe);
      }

      // ---------------------------------------------------------
      // FIREBASE AUTH ID TOKEN SESSION BRIDGE
      // ---------------------------------------------------------
      if (pathname === '/api/auth/firebase-session' && method === 'POST') {
        const body = await readJson(req);
        const idToken = sanitizeText(body.idToken, 4096);
        const verified = await verifyFirebaseIdToken(env, idToken);
        if (!verified || !verified.email) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'Invalid or expired Firebase authentication token.' },
            401
          );
        }

        const user = await env.DB.prepare(
          'SELECT * FROM users WHERE firebase_uid = ? OR LOWER(email) = ? LIMIT 1'
        )
          .bind(verified.uid, verified.email)
          .first<DbUserRow>();

        if (!user) {
          return jsonResponse(
            req,
            env,
            {
              success: false,
              error: 'No registered QMS account matches this Firebase user. Please complete registration first.',
            },
            404
          );
        }

        if (!user.firebase_uid) {
          await env.DB.prepare('UPDATE users SET firebase_uid = ? WHERE id = ?')
            .bind(verified.uid, user.id)
            .run();
        }

        if (user.status === 'Suspended' || user.status === 'Inactive') {
          return jsonResponse(req, env, { success: false, error: 'This account is disabled. Please contact the Super Admin.' }, 403);
        }
        if (user.approval_status === 'Rejected' || user.status === 'Rejected') {
          return jsonResponse(req, env, { success: false, error: 'Your registration request was rejected.' }, 403);
        }
        if (user.approval_status === 'Pending' || user.status === 'Pending') {
          return jsonResponse(
            req,
            env,
            {
              success: false,
              approvalPending: true,
              error: 'Your account is currently Pending Super Admin Approval.',
            },
            403
          );
        }

        return issueSession(req, env, user);
      }

      // ---------------------------------------------------------
      // FORGOT PASSWORD (EmailJS 6-digit reset code stored hashed in D1 password_reset_tokens + optional Firebase link)
      // ---------------------------------------------------------
      if (pathname === '/api/auth/forgot-password' && method === 'POST') {
        const body = await readJson(req);
        const email = sanitizeText(body.email, 160).toLowerCase();
        if (!isValidEmail(email)) {
          return jsonResponse(req, env, { success: false, error: 'Please enter a valid email address.' }, 400);
        }

        const limit = await checkOtpSendLimit(env, `${email}:password_reset`);
        if (!limit.allowed) {
          return jsonResponse(
            req,
            env,
            { success: false, retryAfterSeconds: limit.retryAfterSeconds, error: limit.error },
            429
          );
        }
        await recordOtpSend(env, `${email}:password_reset`);

        const secret = getOtpSecret(env);
        const user = await env.DB.prepare('SELECT * FROM users WHERE LOWER(email) = ? LIMIT 1')
          .bind(email)
          .first<DbUserRow>();

        if (user && user.status !== 'Suspended' && secret) {
          const code = generateSecureOtp6();
          const salt = randomHex(16);
          const tokenHash = await hmacSha256Hex(secret, `${salt}:${code}`);
          const now = Date.now();
          const expiresAt = now + getOtpExpiryMinutes(env) * 60 * 1000;

          await env.DB.prepare(
            'UPDATE password_reset_tokens SET used = 1 WHERE LOWER(email) = ? AND used = 0'
          )
            .bind(email)
            .run();

          await env.DB.prepare(
            `INSERT INTO password_reset_tokens
              (id, user_id, email, token_hash, salt, expires_at, attempts, max_attempts, used, requested_by_ip, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?)`
          )
            .bind(`prt_${randomHex(8)}`, user.id, email, tokenHash, salt, expiresAt, getMaxVerifyAttempts(env), ip, now)
            .run();

          if (isEmailJsReady(env)) {
            await sendOtpViaEmailJs(env, {
              toEmail: user.email,
              toName: user.full_name,
              code,
              purpose: 'password_reset',
              expiryMinutes: getOtpExpiryMinutes(env),
            });
          } else {
            await sendFirebasePasswordResetViaRest(env, email);
          }
        }

        return jsonResponse(req, env, {
          success: true,
          emailConfigured: isEmailJsReady(env),
          smtpConfigured: isEmailJsReady(env),
          maskedEmail: maskEmail(email),
          message:
            'If an active account matches that email, a 6-digit password reset code has been sent.',
        });
      }

      // ---------------------------------------------------------
      // RESET PASSWORD (verifies hashed token in password_reset_tokens, updates D1 password, revokes all old sessions)
      // ---------------------------------------------------------
      if ((pathname === '/api/auth/reset-password' || pathname === '/api/auth/reset-password-otp') && method === 'POST') {
        const body = await readJson(req);
        const email = sanitizeText(body.email, 160).toLowerCase();
        const code = sanitizeText(body.code || body.token, 12);
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

        if (!isValidEmail(email)) {
          return jsonResponse(req, env, { success: false, error: 'Please enter a valid email address.' }, 400);
        }
        const pwErr = validatePassword(newPassword);
        if (pwErr) {
          return jsonResponse(req, env, { success: false, error: pwErr }, 400);
        }
        const secret = getOtpSecret(env);
        if (!secret) {
          return jsonResponse(req, env, { success: false, error: 'Password reset service is temporarily unavailable.' }, 503);
        }

        const record = await env.DB.prepare(
          'SELECT * FROM password_reset_tokens WHERE LOWER(email) = ? AND used = 0 ORDER BY created_at DESC LIMIT 1'
        )
          .bind(email)
          .first<{
            id: string;
            user_id: string;
            token_hash: string;
            salt: string;
            expires_at: number;
            attempts: number;
            max_attempts: number;
          }>();

        if (!record || Date.now() > record.expires_at || record.attempts >= record.max_attempts) {
          if (record) {
            await env.DB.prepare('UPDATE password_reset_tokens SET used = 1 WHERE id = ?').bind(record.id).run();
          }
          return jsonResponse(
            req,
            env,
            { success: false, expired: true, error: 'Your verification code has expired. Please request a new code.' },
            400
          );
        }

        const computed = await hmacSha256Hex(secret, `${record.salt}:${code}`);
        if (!timingSafeEqualHex(computed, record.token_hash)) {
          const nextAttempts = record.attempts + 1;
          const remaining = Math.max(0, record.max_attempts - nextAttempts);
          await env.DB.prepare('UPDATE password_reset_tokens SET attempts = ?, used = ? WHERE id = ?')
            .bind(nextAttempts, remaining === 0 ? 1 : 0, record.id)
            .run();
          return jsonResponse(
            req,
            env,
            {
              success: false,
              error:
                remaining === 0
                  ? 'Your verification code has expired. Please request a new code.'
                  : 'Invalid verification code. Please try again.',
            },
            400
          );
        }

        const consume = await env.DB.prepare('UPDATE password_reset_tokens SET used = 1 WHERE id = ? AND used = 0')
          .bind(record.id)
          .run();
        if (!consume.meta.changes) {
          return jsonResponse(
            req,
            env,
            { success: false, expired: true, error: 'Your verification code has expired. Please request a new code.' },
            400
          );
        }

        const { hash, salt, algorithm } = await hashPasswordPbkdf2(newPassword);
        await env.DB.prepare(
          'UPDATE users SET password_hash = ?, salt = ?, hash_algorithm = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?'
        )
          .bind(hash, salt, algorithm, new Date().toISOString(), record.user_id)
          .run();

        // Invalidate ALL existing sessions for this user after password reset
        await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(record.user_id).run();
        await logSecurityEvent(env, null, 'password_reset_completed', 'Password reset via verified email code; all prior sessions revoked.', ip, record.user_id);

        return jsonResponse(req, env, {
          success: true,
          message: 'Password updated successfully. Please sign in with your new password.',
        });
      }

      // ---------------------------------------------------------
      // SESSION ME & LOGOUT
      // ---------------------------------------------------------
      if (pathname === '/api/auth/me' && method === 'GET') {
        const sess = await getSessionUser(req, env);
        if (!sess) {
          return jsonResponse(req, env, { success: false, error: 'Not authenticated.' }, 401);
        }
        return jsonResponse(req, env, { success: true, user: rowToClientUser(sess.user) });
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        const sess = await getSessionUser(req, env);
        if (sess) {
          await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(sess.tokenHash).run();
        }
        return jsonResponse(req, env, { success: true }, 200, {
          'Set-Cookie': buildClearCookie(isHttps),
        });
      }

      // ---------------------------------------------------------
      // ONE-TIME PRIMARY SUPER ADMIN BOOTSTRAP
      // ---------------------------------------------------------
      if (pathname === '/api/auth/bootstrap/init' && method === 'POST') {
        if (await isBootstrapCompleted(env)) {
          return jsonResponse(req, env, { success: false, error: 'Initial Super Admin setup is permanently locked.' }, 403);
        }
        const body = await readJson(req);
        const requiredToken = env.BOOTSTRAP_SETUP_TOKEN?.trim();
        if (requiredToken && sanitizeText(body.bootstrapToken, 200) !== requiredToken) {
          return jsonResponse(req, env, { success: false, error: 'Invalid bootstrap setup token.' }, 403);
        }
        const fullName = sanitizeText(body.fullName, 80);
        const username = sanitizeText(body.username, 32).toLowerCase();
        const email = sanitizeText(body.email, 160).toLowerCase();
        const password = typeof body.password === 'string' ? body.password : '';
        if (!fullName || !username || !isValidEmail(email) || validatePassword(password)) {
          return jsonResponse(req, env, { success: false, error: 'Provide valid full name, username, email, and strong password.' }, 400);
        }

        const { hash, salt, algorithm } = await hashPasswordPbkdf2(password);
        const id = `usr-boot-${randomHex(5)}`;
        await env.DB.prepare(
          `INSERT INTO users
            (id, registration_id, username, email, full_name, role, department, password_hash, salt, hash_algorithm, status, email_verified, approval_status, is_primary_super_admin, created_at)
           VALUES (?, ?, ?, ?, ?, 'Executive / Officer', 'Administration & QMS', ?, ?, ?, 'Pending', 0, 'Pending', 0, ?)`
        )
          .bind(id, `QMS-ADMIN-${randomHex(2).toUpperCase()}`, username, email, fullName, hash, salt, algorithm, new Date().toISOString())
          .run();

        const preAuthToken = await createPreAuth(env, id, 'bootstrap_verify', ip);
        const otp = await createAndStoreOtp(env, { email, purpose: 'email_verify', userId: id, ip });
        const mail = await sendOtpViaEmailJs(env, {
          toEmail: email,
          toName: fullName,
          code: otp.code,
          purpose: 'email_verify',
          expiryMinutes: getOtpExpiryMinutes(env),
        });
        if (!mail.sent) {
          return jsonResponse(req, env, { success: false, emailConfigured: mail.configured, error: mail.error }, 503);
        }

        return jsonResponse(
          req,
          env,
          {
            success: true,
            requiresEmailVerification: true,
            preAuthToken,
            maskedEmail: maskEmail(email),
            expiresInSeconds: otp.expiresInSeconds,
            otpSent: true,
            emailConfigured: true,
            message: `Verification code sent to ${maskEmail(email)}. Enter the 6-digit code to activate Primary Super Admin.`,
          },
          201
        );
      }

      if (pathname === '/api/auth/bootstrap/verify' && method === 'POST') {
        if (await isBootstrapCompleted(env)) {
          return jsonResponse(req, env, { success: false, error: 'Initial Super Admin setup is already completed.' }, 403);
        }
        const body = await readJson(req);
        const pre = await lookupPreAuth(env, sanitizeText(body.preAuthToken, 200), 'bootstrap_verify');
        if (!pre) {
          return jsonResponse(req, env, { success: false, error: 'Bootstrap verification session expired.' }, 401);
        }
        const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
          .bind(pre.userId)
          .first<DbUserRow>();
        if (!user) return jsonResponse(req, env, { success: false, error: 'Candidate account not found.' }, 404);

        const verify = await verifyStoredOtp(env, {
          email: user.email,
          purpose: 'email_verify',
          code: sanitizeText(body.code, 12),
        });
        if (!verify.valid) {
          return jsonResponse(req, env, { success: false, error: verify.error }, 400);
        }

        const nowIso = new Date().toISOString();
        await env.DB.prepare(
          `UPDATE users SET role = 'Super Admin', is_primary_super_admin = 1, email_verified = 1, email_verified_at = ?,
           approval_status = 'Approved', status = 'Active', approved_by = 'One-Time Bootstrap', approved_at = ?
           WHERE id = ?`
        )
          .bind(nowIso, nowIso, user.id)
          .run();

        await env.DB.prepare(
          `INSERT INTO app_state (key, value_json, updated_at) VALUES ('bootstrap_completed', 'true', ?)
           ON CONFLICT(key) DO UPDATE SET value_json = 'true', updated_at = excluded.updated_at`
        )
          .bind(nowIso)
          .run();

        await consumePreAuth(env, pre.tokenHash);
        const promoted = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first<DbUserRow>();
        return issueSession(req, env, promoted!);
      }

      // ---------------------------------------------------------
      // PRIMARY SUPER ADMIN ROUTES
      // ---------------------------------------------------------
      if (pathname.startsWith('/api/super-admin/')) {
        const sess = await getSessionUser(req, env);
        if (!sess || !isSuperAdminRole(sess.user.role) || !sess.user.is_primary_super_admin) {
          return jsonResponse(
            req,
            env,
            { success: false, error: 'Primary Super Admin privileges required.' },
            403
          );
        }

        if (pathname === '/api/super-admin/overview' && method === 'GET') {
          const all = await env.DB.prepare('SELECT role, status, approval_status FROM users').all<{
            role: string;
            status: string;
            approval_status: string;
          }>();
          const rows: Array<{ role: string; status: string; approval_status: string }> = all.results || [];
          return jsonResponse(req, env, {
            success: true,
            overview: {
              totalRegistered: rows.length,
              activeUsers: rows.filter((r) => r.status === 'Active').length,
              pendingApproval: rows.filter((r) => r.approval_status === 'Pending').length,
              approvedUsers: rows.filter((r) => r.approval_status === 'Approved').length,
              rejectedUsers: rows.filter((r) => r.approval_status === 'Rejected').length,
              suspendedUsers: rows.filter((r) => r.status === 'Suspended').length,
              emailConfigured: isEmailJsReady(env),
              smtpConfigured: isEmailJsReady(env),
            },
          });
        }

        if (pathname === '/api/super-admin/users' && method === 'GET') {
          const res = await env.DB.prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 500').all<DbUserRow>();
          const searchQ = (url.searchParams.get('search') || '').trim().toLowerCase();
          const roleQ = (url.searchParams.get('role') || '').trim();
          const statusQ = (url.searchParams.get('status') || '').trim();
          const approvalQ = (url.searchParams.get('approval') || '').trim();
          const filtered = (res.results || [])
            .map(rowToClientUser)
            .filter((u: ReturnType<typeof rowToClientUser>) => {
              if (roleQ && roleQ !== 'all' && u.role !== roleQ) return false;
              if (statusQ && statusQ !== 'all' && u.status !== statusQ) return false;
              if (approvalQ && approvalQ !== 'all' && u.approvalStatus !== approvalQ) return false;
              if (
                searchQ &&
                !`${u.fullName} ${u.username} ${u.email} ${u.requestedFactoryName}`.toLowerCase().includes(searchQ)
              ) {
                return false;
              }
              return true;
            });
          return jsonResponse(req, env, {
            success: true,
            users: filtered,
          });
        }

        const approveMatch = pathname.match(/^\/api\/super-admin\/users\/([^/]+)\/approve$/);
        if (approveMatch && method === 'POST') {
          const targetId = decodeURIComponent(approveMatch[1]);
          const body = await readJson(req);
          const role = sanitizeText(body.role, 60) || 'Executive / Officer';
          if (!(ALLOWED_ROLES as readonly string[]).includes(role) || isSuperAdminRole(role)) {
            return jsonResponse(req, env, { success: false, error: 'Select a valid non-Super Admin role.' }, 400);
          }
          const nowIso = new Date().toISOString();
          await env.DB.prepare(
            "UPDATE users SET approval_status = 'Approved', status = 'Active', role = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ? AND is_primary_super_admin = 0"
          )
            .bind(role, sess.user.full_name, nowIso, nowIso, targetId)
            .run();
          const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(targetId).first<DbUserRow>();
          await logSecurityEvent(env, sess.user, 'user_approved', `Approved user with role ${role}.`, ip, targetId);
          return jsonResponse(req, env, {
            success: true,
            user: updated ? rowToClientUser(updated) : undefined,
            message: 'User approved and activated.',
          });
        }

        const rejectMatch = pathname.match(/^\/api\/super-admin\/users\/([^/]+)\/reject$/);
        if (rejectMatch && method === 'POST') {
          const targetId = decodeURIComponent(rejectMatch[1]);
          const body = await readJson(req);
          const reason = sanitizeText(body.reason, 240);
          const nowIso = new Date().toISOString();
          await env.DB.prepare(
            "UPDATE users SET approval_status = 'Rejected', status = 'Rejected', rejection_reason = ?, rejected_by = ?, rejected_at = ?, updated_at = ? WHERE id = ? AND is_primary_super_admin = 0"
          )
            .bind(reason, sess.user.full_name, nowIso, nowIso, targetId)
            .run();
          await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
          const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(targetId).first<DbUserRow>();
          await logSecurityEvent(env, sess.user, 'user_rejected', `Rejected registration request.`, ip, targetId);
          return jsonResponse(req, env, {
            success: true,
            user: updated ? rowToClientUser(updated) : undefined,
            message: 'Registration request rejected.',
          });
        }

        const roleMatch = pathname.match(/^\/api\/super-admin\/users\/([^/]+)\/role$/);
        if (roleMatch && (method === 'PUT' || method === 'POST')) {
          const targetId = decodeURIComponent(roleMatch[1]);
          const body = await readJson(req);
          const role = sanitizeText(body.role, 60);
          if (!(ALLOWED_ROLES as readonly string[]).includes(role) || isSuperAdminRole(role)) {
            return jsonResponse(
              req,
              env,
              { success: false, error: 'Select a valid non-Super Admin role (Manager, Executive / Officer, or Top Management).' },
              400
            );
          }
          const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(targetId).first<DbUserRow>();
          if (!target) {
            return jsonResponse(req, env, { success: false, error: 'User not found.' }, 404);
          }
          if (target.is_primary_super_admin) {
            return jsonResponse(req, env, { success: false, error: 'Primary Super Admin role cannot be modified.' }, 403);
          }
          await env.DB.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ? AND is_primary_super_admin = 0')
            .bind(role, new Date().toISOString(), targetId)
            .run();
          const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(targetId).first<DbUserRow>();
          await logSecurityEvent(env, sess.user, 'user_role_changed', `Changed role to ${role}.`, ip, targetId, target.username);
          return jsonResponse(req, env, {
            success: true,
            user: updated ? rowToClientUser(updated) : undefined,
            message: `User role updated to ${role}.`,
          });
        }

        const statusMatch = pathname.match(/^\/api\/super-admin\/users\/([^/]+)\/status$/);
        if (statusMatch && (method === 'PUT' || method === 'POST')) {
          const targetId = decodeURIComponent(statusMatch[1]);
          const body = await readJson(req);
          const nextStatus = sanitizeText(body.status, 30);
          if (!['Active', 'Inactive', 'Suspended'].includes(nextStatus)) {
            return jsonResponse(req, env, { success: false, error: 'Invalid status.' }, 400);
          }
          await env.DB.prepare(
            'UPDATE users SET status = ?, updated_at = ? WHERE id = ? AND is_primary_super_admin = 0'
          )
            .bind(nextStatus, new Date().toISOString(), targetId)
            .run();
          if (nextStatus !== 'Active') {
            await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
          }
          const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(targetId).first<DbUserRow>();
          await logSecurityEvent(env, sess.user, 'user_status_changed', `Set status to ${nextStatus}.`, ip, targetId);
          return jsonResponse(req, env, {
            success: true,
            user: updated ? rowToClientUser(updated) : undefined,
            message: `User status updated to ${nextStatus}.`,
          });
        }
      }

      return jsonResponse(req, env, { success: false, error: 'Endpoint not found.' }, 404);
    } catch {
      console.error('Worker request error on', method, pathname);
      return jsonResponse(
        req,
        env,
        { success: false, error: 'Authentication service encountered an error. Please try again.' },
        500
      );
    }
  },
};
