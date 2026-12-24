import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import type { Request, Response, NextFunction } from 'express';
import {
  computeEffectivePermissions,
  isSuperAdminRole,
  type PartialPermissionMatrix,
  type PermissionMatrix,
} from './rbac.ts';

// -------------------------------------------------------------
// SERVER SECRET & CONSTANTS (No hardcoded secrets)
// -------------------------------------------------------------
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const TOTP_MASTER_KEY = crypto
  .createHash('sha256')
  .update(
    (process.env.TOTP_ENCRYPTION_KEY && process.env.TOTP_ENCRYPTION_KEY.trim()) ||
      SESSION_SECRET
  )
  .digest();

export const SESSION_COOKIE_NAME = 'sa_session';
export const OTP_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const OTP_MAX_SENDS_PER_WINDOW = 5;
export const OTP_SEND_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const OTP_MAX_VERIFY_ATTEMPTS = 5;
export const LOCKOUT_MAX_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const PRE_AUTH_TTL_MS = 20 * 60 * 1000; // 20 minutes (covers 15-min OTP)
export const STANDARD_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
export const GUEST_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// -------------------------------------------------------------
// DATA FILES
// -------------------------------------------------------------
const DATA_DIR = path.resolve('data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const OTP_FILE = path.join(DATA_DIR, 'otpRecords.json');
const LOGIN_HISTORY_FILE = path.join(DATA_DIR, 'loginHistory.json');
const SECURITY_ALERTS_FILE = path.join(DATA_DIR, 'securityAlerts.json');
const SECURITY_LOGS_FILE = path.join(DATA_DIR, 'securityLogs.json');
const SECURITY_CONFIG_FILE = path.join(DATA_DIR, 'securityConfig.json');

// -------------------------------------------------------------
// TYPES
// -------------------------------------------------------------
export type OtpPurpose = 'email_verify' | 'password_reset' | 'admin_2fa' | 'login_verify';

export interface StoredOtpRecord {
  id: string;
  userId?: string;
  email: string;
  purpose: OtpPurpose;
  codeHash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
  maxAttempts: number;
  used: boolean;
  createdAt: number;
  requestedByIp: string;
}

export interface LoginHistoryEntry {
  id: string;
  userId?: string;
  username: string;
  email?: string;
  role?: string;
  loginType: 'standard' | 'admin' | 'share' | 'register' | 'reset';
  status: 'success' | 'failed' | 'locked' | 'blocked' | 'otp_pending' | '2fa_pending';
  reason?: string;
  ip: string;
  userAgent: string;
  timestamp: string;
}

export interface SecurityAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  type:
    | 'unauthorized_admin_attempt'
    | 'account_lockout'
    | 'repeated_otp_failure'
    | 'suspended_login_attempt'
    | 'admin_login_success'
    | 'password_reset'
    | 'verification_changed'
    | 'approval_changed'
    | '2fa_enrolled'
    | '2fa_disabled'
    | 'bootstrap_completed';
  title: string;
  message: string;
  targetUsername?: string;
  ip?: string;
  acknowledged: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  timestamp: string;
}

export interface SecurityActivityLog {
  id: string;
  actorId?: string;
  actorUsername: string;
  actorRole?: string;
  action: string;
  targetUserId?: string;
  targetUsername?: string;
  details: string;
  ip: string;
  timestamp: string;
}

export interface SecurityPolicyConfig {
  requireEmailVerification: boolean;
  requireAdminApproval: boolean;
  enforceAdmin2FA: boolean;
}

export interface StoredUserRecord {
  id: string;
  registrationId?: string;
  username: string;
  email: string;
  fullName: string;
  role: string;
  requestedRole?: string;
  department: string;
  designation?: string;
  requestedFactoryName?: string;
  assignedFactoryIds?: string[];
  permissionOverrides?: PartialPermissionMatrix;
  passwordHash: string;
  salt: string;
  hashAlgorithm?: 'scrypt' | 'pbkdf2';
  status: 'Active' | 'Inactive' | 'Suspended' | 'Pending' | 'Rejected';
  statusReason?: string;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  approvalStatus: 'Approved' | 'Pending' | 'Rejected';
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  isPrimarySuperAdmin?: boolean;
  twoFactorEnabled?: boolean;
  twoFactorMethod?: 'none' | 'totp' | 'email';
  totpSecretEnc?: string;
  failedLoginAttempts?: number;
  lockedUntil?: number | null;
  createdAt: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

export interface SessionRecord {
  tokenHash: string;
  user: {
    id: string;
    registrationId?: string;
    username: string;
    email: string;
    fullName: string;
    role: string;
    department: string;
    designation?: string;
    requestedFactoryName?: string;
    assignedFactoryIds?: string[];
    isPrimarySuperAdmin?: boolean;
    effectivePermissions?: PermissionMatrix;
    emailVerified: boolean;
    approvalStatus: 'Approved' | 'Pending' | 'Rejected';
    twoFactorEnabled: boolean;
    twoFactorMethod: 'none' | 'totp' | 'email';
  };
  expiresAt: number;
  isGuestShare?: boolean;
  createdAt: number;
  ip: string;
}

export interface PreAuthRecord {
  tokenHash: string;
  userId: string;
  purpose:
    | 'email_verify'
    | 'login_verify'
    | 'admin_2fa'
    | 'admin_2fa_setup'
    | 'password_reset'
    | 'bootstrap_verify';
  expiresAt: number;
  ip: string;
  createdAt: number;
  pendingTotpSecret?: string;
}

// -------------------------------------------------------------
// JSON DISK HELPERS
// -------------------------------------------------------------
function safeReadJson<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(raw) as T;
    }
  } catch (err) {
    console.error(`Failed reading ${path.basename(filePath)}:`, err);
  }
  return fallback;
}

function safeWriteJson(filePath: string, data: unknown): void {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error(`Failed writing ${path.basename(filePath)}:`, err);
  }
}

// -------------------------------------------------------------
// PERSISTENT SECURITY STORES
// -------------------------------------------------------------
let otpRecords: StoredOtpRecord[] = safeReadJson<StoredOtpRecord[]>(OTP_FILE, []);
let loginHistory: LoginHistoryEntry[] = safeReadJson<LoginHistoryEntry[]>(LOGIN_HISTORY_FILE, []);
let securityAlerts: SecurityAlert[] = safeReadJson<SecurityAlert[]>(SECURITY_ALERTS_FILE, []);
let securityLogs: SecurityActivityLog[] = safeReadJson<SecurityActivityLog[]>(SECURITY_LOGS_FILE, []);
let securityConfig: SecurityPolicyConfig = safeReadJson<SecurityPolicyConfig>(SECURITY_CONFIG_FILE, {
  requireEmailVerification: true,
  requireAdminApproval: false,
  enforceAdmin2FA: false,
});
// Ensure Email OTP and Super Admin Pending Approval stay enabled by default
securityConfig.enforceAdmin2FA = false;
securityConfig.requireEmailVerification = true;
securityConfig.requireAdminApproval = true;

// Active sessions and short-lived pre-auth tokens (keyed by SHA-256 hash)
const activeSessions = new Map<string, SessionRecord>();
const preAuthTokens = new Map<string, PreAuthRecord>();

// Rate limit maps
const loginRateLimitMap = new Map<string, { attempts: number; lockedUntil?: number }>();
const otpSendRateMap = new Map<string, { timestamps: number[]; lastSentAt: number }>();

// -------------------------------------------------------------
// PASSWORD HASHING (Scrypt + Legacy PBKDF2 migration support)
// -------------------------------------------------------------
export function hashPassword(password: string): {
  hash: string;
  salt: string;
  algorithm: 'scrypt';
} {
  const salt = crypto.randomBytes(32).toString('hex');
  const hash = crypto
    .scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
    .toString('hex');
  return { hash, salt, algorithm: 'scrypt' };
}

export function verifyPassword(
  password: string,
  storedHash: string,
  salt: string,
  algorithm?: 'scrypt' | 'pbkdf2'
): { valid: boolean; needsUpgrade: boolean } {
  if (!password || !storedHash || !salt) {
    return { valid: false, needsUpgrade: false };
  }

  try {
    const storedBuf = Buffer.from(storedHash, 'hex');

    if (algorithm === 'scrypt') {
      const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
      const valid =
        derived.length === storedBuf.length && crypto.timingSafeEqual(derived, storedBuf);
      return { valid, needsUpgrade: false };
    }

    // Legacy PBKDF2 verification (for seamless migration of existing accounts)
    const pbkdf2Buf = crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha256');
    const pbkdf2Valid =
      pbkdf2Buf.length === storedBuf.length && crypto.timingSafeEqual(pbkdf2Buf, storedBuf);
    if (pbkdf2Valid) {
      return { valid: true, needsUpgrade: true };
    }

    // Fallback check in case record was hashed with scrypt without algorithm field
    if (!algorithm) {
      const scryptBuf = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
      const scryptValid =
        scryptBuf.length === storedBuf.length && crypto.timingSafeEqual(scryptBuf, storedBuf);
      if (scryptValid) {
        return { valid: true, needsUpgrade: true };
      }
    }

    return { valid: false, needsUpgrade: false };
  } catch {
    return { valid: false, needsUpgrade: false };
  }
}

export function validatePasswordStrength(password: string): { valid: boolean; error?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, error: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, error: 'Password cannot exceed 128 characters.' };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { valid: false, error: 'Password must include both letters and numbers.' };
  }
  return { valid: true };
}

// -------------------------------------------------------------
// UTILITY HELPERS
// -------------------------------------------------------------
export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function getUserAgent(req: Request): string {
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 180) : 'Unknown device';
}

export function maskEmail(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const [local, domain] = parts;
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(Math.max(local.length - 3, 2), 6))}${local.slice(-1)}@${domain}`;
}

export function isValidEmail(email: string): boolean {
  if (typeof email !== 'string') return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function sanitizeUserForClient(user: StoredUserRecord) {
  return {
    id: user.id,
    registrationId: user.registrationId || user.id,
    username: user.username,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    requestedRole: user.requestedRole,
    department: user.department,
    designation: user.designation || '',
    requestedFactoryName: user.requestedFactoryName || '',
    assignedFactoryIds: Array.isArray(user.assignedFactoryIds) ? user.assignedFactoryIds : [],
    permissionOverrides: user.permissionOverrides || {},
    effectivePermissions: computeEffectivePermissions(user),
    status: user.status,
    statusReason: user.statusReason,
    emailVerified: !!user.emailVerified,
    emailVerifiedAt: user.emailVerifiedAt,
    approvalStatus: user.approvalStatus || 'Approved',
    approvedBy: user.approvedBy,
    approvedAt: user.approvedAt,
    rejectedBy: user.rejectedBy,
    rejectedAt: user.rejectedAt,
    rejectionReason: user.rejectionReason,
    isPrimarySuperAdmin: !!user.isPrimarySuperAdmin,
    twoFactorEnabled: !!user.twoFactorEnabled,
    twoFactorMethod: user.twoFactorMethod || 'none',
    failedLoginAttempts: user.failedLoginAttempts || 0,
    lockedUntil: user.lockedUntil && user.lockedUntil > Date.now() ? new Date(user.lockedUntil).toISOString() : null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

// -------------------------------------------------------------
// RATE LIMITING & LOCKOUT
// -------------------------------------------------------------
export function checkRateLimit(identifier: string): {
  allowed: boolean;
  remainingLockoutSeconds?: number;
} {
  const record = loginRateLimitMap.get(identifier);
  if (!record) return { allowed: true };

  const now = Date.now();
  if (record.lockedUntil && record.lockedUntil > now) {
    return {
      allowed: false,
      remainingLockoutSeconds: Math.ceil((record.lockedUntil - now) / 1000),
    };
  }

  if (record.lockedUntil && record.lockedUntil <= now) {
    loginRateLimitMap.delete(identifier);
    return { allowed: true };
  }

  return { allowed: true };
}

export function recordFailedRateLimit(identifier: string): {
  attempts: number;
  justLocked: boolean;
  remainingLockoutSeconds: number;
} {
  const record = loginRateLimitMap.get(identifier) || { attempts: 0 };
  record.attempts += 1;
  let justLocked = false;
  if (record.attempts >= LOCKOUT_MAX_ATTEMPTS) {
    record.lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
    justLocked = true;
  }
  loginRateLimitMap.set(identifier, record);
  return {
    attempts: record.attempts,
    justLocked,
    remainingLockoutSeconds: record.lockedUntil
      ? Math.ceil((record.lockedUntil - Date.now()) / 1000)
      : 0,
  };
}

export function resetRateLimit(identifier: string): void {
  loginRateLimitMap.delete(identifier);
}

// -------------------------------------------------------------
// SECURITY CONFIG, HISTORY, ALERTS & LOGS
// -------------------------------------------------------------
export function getSecurityConfig(): SecurityPolicyConfig {
  return { ...securityConfig };
}

export function updateSecurityConfig(partial: Partial<SecurityPolicyConfig>): SecurityPolicyConfig {
  securityConfig = {
    requireEmailVerification: true,
    requireAdminApproval:
      typeof partial.requireAdminApproval === 'boolean'
        ? partial.requireAdminApproval
        : securityConfig.requireAdminApproval,
    enforceAdmin2FA: false,
  };
  safeWriteJson(SECURITY_CONFIG_FILE, securityConfig);
  return getSecurityConfig();
}

export function recordLoginHistory(entry: Omit<LoginHistoryEntry, 'id' | 'timestamp'>): void {
  const newEntry: LoginHistoryEntry = {
    ...entry,
    id: 'lgn_' + crypto.randomBytes(6).toString('hex'),
    timestamp: new Date().toISOString(),
  };
  loginHistory.unshift(newEntry);
  if (loginHistory.length > 500) {
    loginHistory = loginHistory.slice(0, 500);
  }
  safeWriteJson(LOGIN_HISTORY_FILE, loginHistory);
}

export function getLoginHistory(limit = 150): LoginHistoryEntry[] {
  return loginHistory.slice(0, limit);
}

export function createSecurityAlert(
  alert: Omit<SecurityAlert, 'id' | 'acknowledged' | 'timestamp'>
): SecurityAlert {
  const newAlert: SecurityAlert = {
    ...alert,
    id: 'alt_' + crypto.randomBytes(6).toString('hex'),
    acknowledged: false,
    timestamp: new Date().toISOString(),
  };
  securityAlerts.unshift(newAlert);
  if (securityAlerts.length > 200) {
    securityAlerts = securityAlerts.slice(0, 200);
  }
  safeWriteJson(SECURITY_ALERTS_FILE, securityAlerts);
  return newAlert;
}

export function getSecurityAlerts(limit = 100): SecurityAlert[] {
  return securityAlerts.slice(0, limit);
}

export function acknowledgeSecurityAlert(alertId: string, adminUsername: string): SecurityAlert | null {
  const alert = securityAlerts.find((a) => a.id === alertId);
  if (!alert) return null;
  alert.acknowledged = true;
  alert.acknowledgedBy = adminUsername;
  alert.acknowledgedAt = new Date().toISOString();
  safeWriteJson(SECURITY_ALERTS_FILE, securityAlerts);
  return alert;
}

export function recordSecurityLog(entry: Omit<SecurityActivityLog, 'id' | 'timestamp'>): void {
  const newLog: SecurityActivityLog = {
    ...entry,
    id: 'log_' + crypto.randomBytes(6).toString('hex'),
    timestamp: new Date().toISOString(),
  };
  securityLogs.unshift(newLog);
  if (securityLogs.length > 500) {
    securityLogs = securityLogs.slice(0, 500);
  }
  safeWriteJson(SECURITY_LOGS_FILE, securityLogs);
}

export function getSecurityLogs(limit = 150): SecurityActivityLog[] {
  return securityLogs.slice(0, limit);
}

// -------------------------------------------------------------
// OTP GENERATION, HASHING, STORAGE & VERIFICATION
// -------------------------------------------------------------
function hashOtpCode(code: string, salt: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${salt}:${code}`)
    .digest('hex');
}

function pruneExpiredOtps(): void {
  const now = Date.now();
  otpRecords = otpRecords.filter((r) => !r.used && r.expiresAt > now - 60_000);
}

export function checkOtpSendRateLimit(key: string): {
  allowed: boolean;
  retryAfterSeconds?: number;
  error?: string;
} {
  const now = Date.now();
  const entry = otpSendRateMap.get(key) || { timestamps: [], lastSentAt: 0 };
  entry.timestamps = entry.timestamps.filter((ts) => now - ts < OTP_SEND_WINDOW_MS);

  if (entry.lastSentAt && now - entry.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
    const retryAfterSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - entry.lastSentAt)) / 1000);
    return {
      allowed: false,
      retryAfterSeconds,
      error: `Please wait ${retryAfterSeconds}s before requesting a new verification code.`,
    };
  }

  if (entry.timestamps.length >= OTP_MAX_SENDS_PER_WINDOW) {
    const oldest = entry.timestamps[0];
    const retryAfterSeconds = Math.ceil((OTP_SEND_WINDOW_MS - (now - oldest)) / 1000);
    return {
      allowed: false,
      retryAfterSeconds,
      error: `Too many OTP requests. Please try again in ${Math.ceil(retryAfterSeconds / 60)} minutes.`,
    };
  }

  return { allowed: true };
}

function recordOtpSent(key: string): void {
  const now = Date.now();
  const entry = otpSendRateMap.get(key) || { timestamps: [], lastSentAt: 0 };
  entry.timestamps = entry.timestamps.filter((ts) => now - ts < OTP_SEND_WINDOW_MS);
  entry.timestamps.push(now);
  entry.lastSentAt = now;
  otpSendRateMap.set(key, entry);
}

export function createHashedOtp(params: {
  email: string;
  purpose: OtpPurpose;
  userId?: string;
  ip: string;
}): { code: string; expiresAt: number; expiresInSeconds: number } {
  pruneExpiredOtps();
  const cleanEmail = params.email.toLowerCase().trim();

  // Invalidate any previous unused OTPs for the same email and purpose
  otpRecords = otpRecords.map((r) =>
    r.email === cleanEmail && r.purpose === params.purpose ? { ...r, used: true } : r
  );

  const code = crypto.randomInt(100000, 1000000).toString();
  const salt = crypto.randomBytes(16).toString('hex');
  const codeHash = hashOtpCode(code, salt);
  const expiresAt = Date.now() + OTP_EXPIRY_MS;

  otpRecords.push({
    id: 'otp_' + crypto.randomBytes(6).toString('hex'),
    userId: params.userId,
    email: cleanEmail,
    purpose: params.purpose,
    codeHash,
    salt,
    expiresAt,
    attempts: 0,
    maxAttempts: OTP_MAX_VERIFY_ATTEMPTS,
    used: false,
    createdAt: Date.now(),
    requestedByIp: params.ip,
  });

  safeWriteJson(OTP_FILE, otpRecords);
  recordOtpSent(`${cleanEmail}:${params.purpose}`);

  return {
    code,
    expiresAt,
    expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
  };
}

export function verifyHashedOtp(params: {
  email: string;
  purpose: OtpPurpose;
  code: string;
}): {
  valid: boolean;
  expired?: boolean;
  maxAttemptsReached?: boolean;
  remainingAttempts?: number;
  error?: string;
} {
  const cleanEmail = params.email.toLowerCase().trim();
  const cleanCode = (params.code || '').replace(/\s+/g, '');

  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, error: 'Please enter a valid 6-digit verification code.' };
  }

  const record = [...otpRecords]
    .reverse()
    .find((r) => r.email === cleanEmail && r.purpose === params.purpose && !r.used);

  if (!record) {
    return {
      valid: false,
      expired: true,
      error: 'No active verification code found. Please request a new code.',
    };
  }

  if (Date.now() > record.expiresAt) {
    record.used = true;
    safeWriteJson(OTP_FILE, otpRecords);
    return {
      valid: false,
      expired: true,
      error: 'This verification code has expired. Please request a new one.',
    };
  }

  if (record.attempts >= record.maxAttempts) {
    record.used = true;
    safeWriteJson(OTP_FILE, otpRecords);
    return {
      valid: false,
      maxAttemptsReached: true,
      error: 'Maximum verification attempts exceeded. Please request a new code.',
    };
  }

  const computedHash = hashOtpCode(cleanCode, record.salt);
  let matched = false;
  try {
    matched = crypto.timingSafeEqual(
      Buffer.from(computedHash, 'hex'),
      Buffer.from(record.codeHash, 'hex')
    );
  } catch {
    matched = false;
  }

  if (!matched) {
    record.attempts += 1;
    const remaining = Math.max(0, record.maxAttempts - record.attempts);
    if (remaining === 0) {
      record.used = true;
    }
    safeWriteJson(OTP_FILE, otpRecords);
    return {
      valid: false,
      maxAttemptsReached: remaining === 0,
      remainingAttempts: remaining,
      error:
        remaining === 0
          ? 'Too many incorrect codes. This OTP has been invalidated. Please request a new code.'
          : `Invalid verification code. ${remaining} attempt(s) remaining.`,
    };
  }

  record.used = true;
  safeWriteJson(OTP_FILE, otpRecords);
  return { valid: true };
}

// -------------------------------------------------------------
// TOTP (RFC 6238 Authenticator App 2FA) - Zero extra dependencies
// -------------------------------------------------------------
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function buildOtpAuthUri(secret: string, accountEmail: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

function computeTotpAt(secret: string, counter: number): string {
  const key = base32Decode(secret);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return (binary % 1_000_000).toString().padStart(6, '0');
}

export function verifyTotpCode(secret: string, code: string, windowSteps = 1): boolean {
  const cleanCode = (code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidate = computeTotpAt(secret, currentStep + delta);
    try {
      if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(cleanCode))) {
        return true;
      }
    } catch {
      continue;
    }
  }
  return false;
}

export function encryptTotpSecret(secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', TOTP_MASTER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTotpSecret(payload: string): string | null {
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      TOTP_MASTER_KEY,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

// -------------------------------------------------------------
// EMAILJS (PRIMARY) + OPTIONAL SMTP FALLBACK (Server-side only)
// -------------------------------------------------------------
const EMAILJS_SEND_ENDPOINT = 'https://api.emailjs.com/api/v1.0/email/send';
const OFFICIAL_APP_NAME = 'Total QMS Audit Management';

function isNonPlaceholderValue(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  // Reject obvious placeholder strings copied from docs/templates
  if (
    /^\[.*\]$/.test(trimmed) ||
    /^YOUR_/i.test(trimmed) ||
    /^MY_/i.test(trimmed) ||
    /এখানে বসান/.test(trimmed)
  ) {
    return false;
  }
  return true;
}

export function isEmailJsConfigured(): boolean {
  return (
    isNonPlaceholderValue(process.env.EMAILJS_SERVICE_ID) &&
    isNonPlaceholderValue(process.env.EMAILJS_TEMPLATE_ID) &&
    isNonPlaceholderValue(process.env.EMAILJS_PUBLIC_KEY)
  );
}

function isSmtpOnlyConfigured(): boolean {
  return Boolean(
    isNonPlaceholderValue(process.env.SMTP_HOST) &&
      isNonPlaceholderValue(process.env.SMTP_USER) &&
      isNonPlaceholderValue(process.env.SMTP_PASS)
  );
}

export function getActiveEmailProvider(): 'emailjs' | 'smtp' | 'none' {
  if (isEmailJsConfigured()) return 'emailjs';
  if (isSmtpOnlyConfigured()) return 'smtp';
  return 'none';
}

export function isEmailServiceConfigured(): boolean {
  return getActiveEmailProvider() !== 'none';
}

// Backward-compatible alias used across existing routes
export function isSmtpConfigured(): boolean {
  return isEmailServiceConfigured();
}

function createTransporter() {
  const host = process.env.SMTP_HOST?.trim() || '';
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || '';

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildSenderAddress(): string {
  const customFrom = process.env.SMTP_FROM?.trim();
  if (customFrom) {
    if (!customFrom.includes('<')) {
      return `"${OFFICIAL_APP_NAME}" <${customFrom}>`;
    }
    return customFrom;
  }
  return `"${OFFICIAL_APP_NAME}" <${process.env.SMTP_USER?.trim() || 'noreply@totalqms.local'}>`;
}

async function sendEmailViaEmailJs(
  templateParams: Record<string, string>
): Promise<{ sent: boolean; error?: string }> {
  const serviceId = process.env.EMAILJS_SERVICE_ID?.trim() || '';
  const templateId = process.env.EMAILJS_TEMPLATE_ID?.trim() || '';
  const publicKey = process.env.EMAILJS_PUBLIC_KEY?.trim() || '';
  const privateKey = process.env.EMAILJS_PRIVATE_KEY?.trim() || '';

  const payload: Record<string, unknown> = {
    service_id: serviceId,
    template_id: templateId,
    user_id: publicKey,
    template_params: templateParams,
  };

  if (isNonPlaceholderValue(privateKey)) {
    payload.accessToken = privateKey;
  }

  try {
    const response = await fetch(EMAILJS_SEND_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const errText = (await response.text().catch(() => '')).slice(0, 200);
      console.error(`EmailJS delivery failed with HTTP ${response.status}: ${errText}`);
      if (response.status === 403) {
        return {
          sent: false,
          error:
            'EmailJS rejected the server request (HTTP 403). Enable "Allow EmailJS API for non-browser applications" in EmailJS Dashboard → Account → Security, or configure EMAILJS_PRIVATE_KEY.',
        };
      }
      return {
        sent: false,
        error:
          'Failed to send verification email via EmailJS. Please verify EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY.',
      };
    }

    return { sent: true };
  } catch (err: any) {
    console.error('EmailJS request error:', err?.message || 'network_error');
    return {
      sent: false,
      error: 'Could not reach EmailJS email service. Please try again in a moment.',
    };
  }
}

export async function sendOtpEmail(params: {
  to: string;
  recipientName: string;
  code: string;
  purpose: OtpPurpose;
  factoryName?: string;
}): Promise<{
  sent: boolean;
  smtpConfigured: boolean;
  emailConfigured: boolean;
  provider: 'emailjs' | 'smtp' | 'none';
  error?: string;
}> {
  const provider = getActiveEmailProvider();
  if (provider === 'none') {
    return {
      sent: false,
      smtpConfigured: false,
      emailConfigured: false,
      provider: 'none',
      error:
        'EmailJS is not configured yet on the server. Please set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY in environment variables.',
    };
  }

  const subjectMap: Record<OtpPurpose, string> = {
    email_verify: `${OFFICIAL_APP_NAME} — Email Verification Code`,
    password_reset: `${OFFICIAL_APP_NAME} — Password Reset Code`,
    admin_2fa: `${OFFICIAL_APP_NAME} — Admin Verification Code`,
    login_verify: `${OFFICIAL_APP_NAME} — Login Verification Code`,
  };

  const titleMap: Record<OtpPurpose, string> = {
    email_verify: 'Verify Your Email Address',
    password_reset: 'Reset Your Password',
    admin_2fa: 'Admin Verification',
    login_verify: 'Confirm Your Sign-In',
  };

  const recipientName = params.recipientName || 'User';
  const subject = subjectMap[params.purpose];
  const title = titleMap[params.purpose];
  const text = `${OFFICIAL_APP_NAME} - ${title}\n\nHello ${recipientName},\nYour 6-digit verification code for ${OFFICIAL_APP_NAME} is: ${params.code}\n\nThis code expires in 15 minutes. Never share this code with anyone.`;

  if (provider === 'emailjs') {
    const result = await sendEmailViaEmailJs({
      to_email: params.to,
      email: params.to,
      to_name: recipientName,
      user_name: recipientName,
      otp_code: params.code,
      passcode: params.code,
      code: params.code,
      otp: params.code,
      purpose: title,
      app_name: OFFICIAL_APP_NAME,
      from_name: OFFICIAL_APP_NAME,
      expiry_minutes: '15',
      subject,
      message: text,
    });
    return {
      sent: result.sent,
      smtpConfigured: true,
      emailConfigured: true,
      provider: 'emailjs',
      error: result.error,
    };
  }

  // Optional legacy SMTP fallback if EmailJS env vars are unset
  const from = buildSenderAddress();
  const safeName = escapeHtml(recipientName);
  const safeApp = escapeHtml(OFFICIAL_APP_NAME);
  const safeTitle = escapeHtml(title);
  const safeCode = escapeHtml(params.code);

  const html = `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #f8fafc;">
    <div style="background: #0f172a; color: #ffffff; padding: 20px 24px; border-radius: 12px 12px 0 0;">
      <div style="font-size: 16px; font-weight: 700;">${safeApp}</div>
      <div style="font-size: 12px; color: #94a3b8; margin-top: 4px;">Security &amp; Verification Service</div>
    </div>
    <div style="background: #ffffff; border: 1px solid #e2e8f0; border-top: none; padding: 28px 24px; border-radius: 0 0 12px 12px;">
      <h2 style="margin: 0 0 12px; font-size: 18px; color: #0f172a;">${safeTitle}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; color: #334155; line-height: 1.5;">
        Hello ${safeName}, use the following 6-digit verification code for your <strong>${safeApp}</strong> account. This code expires in <strong>15 minutes</strong>.
      </p>
      <div style="background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 10px; padding: 18px; text-align: center; margin: 20px 0;">
        <span style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0f172a;">${safeCode}</span>
      </div>
      <p style="margin: 0 0 8px; font-size: 12px; color: #64748b; line-height: 1.5;">
        Never share this code with anyone. Administrators will never ask you for your password or verification code.
      </p>
      <p style="margin: 0; font-size: 12px; color: #94a3b8;">
        If you did not request this code, you can safely ignore this message. &mdash; ${safeApp}
      </p>
    </div>
  </div>`;

  try {
    const transporter = createTransporter();
    await transporter.sendMail({
      from,
      to: params.to,
      subject,
      text,
      html,
    });
    return { sent: true, smtpConfigured: true, emailConfigured: true, provider: 'smtp' };
  } catch (err: any) {
    console.error('SMTP email delivery failed:', err?.message || err);
    return {
      sent: false,
      smtpConfigured: true,
      emailConfigured: true,
      provider: 'smtp',
      error: 'Failed to send verification email via SMTP. Please check mail server configuration.',
    };
  }
}

export async function sendSecurityAlertEmail(params: {
  toEmails: string[];
  alert: SecurityAlert;
  factoryName?: string;
}): Promise<void> {
  const provider = getActiveEmailProvider();
  if (provider === 'none' || params.toEmails.length === 0) return;

  const subject = `[${OFFICIAL_APP_NAME} Security Alert - ${params.alert.severity.toUpperCase()}] ${params.alert.title}`;
  const message = `${OFFICIAL_APP_NAME}\n\n${params.alert.title}\n${params.alert.message}\nIP: ${params.alert.ip || 'Unknown'}\nTime: ${params.alert.timestamp}`;

  if (provider === 'emailjs') {
    for (const recipient of params.toEmails) {
      await sendEmailViaEmailJs({
        to_email: recipient,
        email: recipient,
        to_name: 'Primary Super Admin',
        user_name: 'Primary Super Admin',
        otp_code: '',
        passcode: '',
        code: '',
        otp: '',
        purpose: `Security Alert (${params.alert.severity.toUpperCase()})`,
        app_name: OFFICIAL_APP_NAME,
        expiry_minutes: '0',
        subject,
        message,
      });
    }
    return;
  }

  const from = buildSenderAddress();
  const safeTitle = escapeHtml(params.alert.title);
  const safeMsg = escapeHtml(params.alert.message);
  const safeApp = escapeHtml(OFFICIAL_APP_NAME);
  const safeIp = escapeHtml(params.alert.ip || 'Unknown');

  try {
    const transporter = createTransporter();
    await transporter.sendMail({
      from,
      to: params.toEmails.join(','),
      subject,
      text: message,
      html: `<div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 20px; border: 1px solid #fecaca; background: #fff5f5; border-radius: 10px;">
        <h3 style="margin: 0 0 8px; color: #991b1b;">${safeTitle}</h3>
        <p style="margin: 0 0 12px; font-size: 14px; color: #1e293b;">${safeMsg}</p>
        <div style="font-size: 12px; color: #64748b;">System: ${safeApp} | IP: ${safeIp} | Time: ${escapeHtml(params.alert.timestamp)}</div>
      </div>`,
    });
  } catch (err) {
    console.error('Failed to send security alert email:', err);
  }
}

// -------------------------------------------------------------
// SESSION & PRE-AUTH TOKEN MANAGEMENT + COOKIES
// -------------------------------------------------------------
function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

export function setSessionCookie(req: Request, res: Response, token: string, ttlMs: number): void {
  const maxAge = Math.floor(ttlMs / 1000);
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAge}`,
  ];
  if (isSecure) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
  ];
  if (isSecure) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function createSession(params: {
  user: StoredUserRecord;
  ip: string;
  isGuestShare?: boolean;
  ttlMs?: number;
}): { token: string; session: SessionRecord; ttlMs: number } {
  const token = (params.isGuestShare ? 'ses_guest_' : 'ses_') + crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256Hex(token);
  const ttlMs =
    params.ttlMs ||
    (params.isGuestShare
      ? GUEST_SESSION_TTL_MS
      : isSuperAdminRole(params.user.role)
      ? ADMIN_SESSION_TTL_MS
      : STANDARD_SESSION_TTL_MS);

  const session: SessionRecord = {
    tokenHash,
    user: {
      id: params.user.id,
      registrationId: params.user.registrationId || params.user.id,
      username: params.user.username,
      email: params.user.email,
      fullName: params.user.fullName,
      role: params.user.role,
      department: params.user.department,
      designation: params.user.designation || '',
      requestedFactoryName: params.user.requestedFactoryName || '',
      assignedFactoryIds: Array.isArray(params.user.assignedFactoryIds)
        ? params.user.assignedFactoryIds
        : [],
      isPrimarySuperAdmin: !!params.user.isPrimarySuperAdmin,
      effectivePermissions: computeEffectivePermissions(params.user),
      emailVerified: !!params.user.emailVerified,
      approvalStatus: params.user.approvalStatus || 'Approved',
      twoFactorEnabled: !!params.user.twoFactorEnabled,
      twoFactorMethod: params.user.twoFactorMethod || 'none',
    },
    expiresAt: Date.now() + ttlMs,
    isGuestShare: !!params.isGuestShare,
    createdAt: Date.now(),
    ip: params.ip,
  };

  activeSessions.set(tokenHash, session);
  return { token, session, ttlMs };
}

export function getSessionFromRequest(req: Request): SessionRecord | null {
  const token = extractSessionToken(req);
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const session = activeSessions.get(tokenHash);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    activeSessions.delete(tokenHash);
    return null;
  }
  return session;
}

export function revokeSessionFromRequest(req: Request): void {
  const token = extractSessionToken(req);
  if (!token) return;
  activeSessions.delete(sha256Hex(token));
}

export function revokeAllSessionsForUser(userId: string): number {
  let count = 0;
  for (const [key, session] of activeSessions.entries()) {
    if (session.user.id === userId) {
      activeSessions.delete(key);
      count++;
    }
  }
  return count;
}

// -------------------------------------------------------------
// SHORT-LIVED PRE-AUTH TOKENS (Cannot access protected resources)
// -------------------------------------------------------------
export function createPreAuthToken(params: {
  userId: string;
  purpose: PreAuthRecord['purpose'];
  ip: string;
  pendingTotpSecret?: string;
}): string {
  // Prune expired
  const now = Date.now();
  for (const [k, v] of preAuthTokens.entries()) {
    if (v.expiresAt < now) preAuthTokens.delete(k);
  }

  const rawToken = 'pre_' + crypto.randomBytes(32).toString('hex');
  preAuthTokens.set(sha256Hex(rawToken), {
    tokenHash: sha256Hex(rawToken),
    userId: params.userId,
    purpose: params.purpose,
    expiresAt: now + PRE_AUTH_TTL_MS,
    ip: params.ip,
    createdAt: now,
    pendingTotpSecret: params.pendingTotpSecret,
  });
  return rawToken;
}

export function getPreAuthRecord(rawToken: string, expectedPurpose?: PreAuthRecord['purpose']): PreAuthRecord | null {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const hash = sha256Hex(rawToken);
  const record = preAuthTokens.get(hash);
  if (!record) return null;
  if (record.expiresAt < Date.now()) {
    preAuthTokens.delete(hash);
    return null;
  }
  if (expectedPurpose && record.purpose !== expectedPurpose) return null;
  return record;
}

export function consumePreAuthToken(rawToken: string): void {
  if (!rawToken || typeof rawToken !== 'string') return;
  preAuthTokens.delete(sha256Hex(rawToken));
}

// -------------------------------------------------------------
// CSRF ORIGIN CHECK FOR STATE-CHANGING REQUESTS
// -------------------------------------------------------------
export function csrfOriginCheck(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  const origin = req.headers.origin;
  if (!origin) return next();

  const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
  const host = forwardedHost || req.headers.host || '';
  if (!host) return next();

  try {
    const originHost = new URL(origin).host;
    if (originHost === host) return next();
  } catch {
    res.status(403).json({ success: false, error: 'Invalid request origin.' });
    return;
  }

  res.status(403).json({ success: false, error: 'Cross-origin request rejected.' });
}

// -------------------------------------------------------------
// AUTH & RBAC MIDDLEWARES
// -------------------------------------------------------------
export function createAuthMiddleware(getUsers: () => StoredUserRecord[]) {
  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const session = getSessionFromRequest(req);
    if (!session) {
      return res.status(401).json({ success: false, error: 'Authentication required. Please sign in.' });
    }

    if (!session.isGuestShare) {
      const user = getUsers().find((u) => u.id === session.user.id);
      if (
        !user ||
        user.status !== 'Active' ||
        !user.emailVerified ||
        (user.approvalStatus && user.approvalStatus !== 'Approved')
      ) {
        revokeSessionFromRequest(req);
        clearSessionCookie(req, res);
        return res.status(401).json({
          success: false,
          error: 'Your session is no longer active. Please sign in again.',
        });
      }
      // Refresh role, assigned factories, and live effective permissions on every request
      session.user.role = user.role;
      session.user.registrationId = user.registrationId || user.id;
      session.user.department = user.department;
      session.user.designation = user.designation || '';
      session.user.requestedFactoryName = user.requestedFactoryName || '';
      session.user.assignedFactoryIds = Array.isArray(user.assignedFactoryIds)
        ? user.assignedFactoryIds
        : [];
      session.user.isPrimarySuperAdmin = !!user.isPrimarySuperAdmin;
      session.user.effectivePermissions = computeEffectivePermissions(user);
      session.user.emailVerified = !!user.emailVerified;
      session.user.approvalStatus = user.approvalStatus || 'Approved';
      session.user.twoFactorEnabled = !!user.twoFactorEnabled;
      session.user.twoFactorMethod = user.twoFactorMethod || 'none';
    }

    (req as any).authSession = session;
    return next();
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      const session = (req as any).authSession as SessionRecord;
      if (
        session.isGuestShare ||
        !isSuperAdminRole(session.user.role) ||
        session.user.isPrimarySuperAdmin !== true
      ) {
        const ip = getClientIp(req);
        createSecurityAlert({
          severity: 'critical',
          type: 'unauthorized_admin_attempt',
          title: 'Unauthorized Super Admin Endpoint Access Blocked',
          message: `User "${session.user.username}" (${session.user.role}) attempted to access protected admin resource ${req.method} ${req.path}.`,
          targetUsername: session.user.username,
          ip,
        });
        recordSecurityLog({
          actorId: session.user.id,
          actorUsername: session.user.username,
          actorRole: session.user.role,
          action: 'unauthorized_admin_access',
          details: `Blocked access to ${req.method} ${req.path}`,
          ip,
        });
        return res.status(403).json({
          success: false,
          error: 'Super Admin privileges are required to perform this action.',
        });
      }
      return next();
    });
  };

  return { requireAuth, requireAdmin, requireSuperAdmin: requireAdmin };
}
