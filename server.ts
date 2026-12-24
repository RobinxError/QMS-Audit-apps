import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import * as XLSX from 'xlsx';
import {
  StoredUserRecord,
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  getClientIp,
  getUserAgent,
  maskEmail,
  isValidEmail,
  sanitizeUserForClient,
  checkRateLimit,
  recordFailedRateLimit,
  resetRateLimit,
  LOCKOUT_MAX_ATTEMPTS,
  LOCKOUT_DURATION_MS,
  getSecurityConfig,
  updateSecurityConfig,
  recordLoginHistory,
  getLoginHistory,
  createSecurityAlert,
  getSecurityAlerts,
  acknowledgeSecurityAlert,
  recordSecurityLog,
  getSecurityLogs,
  checkOtpSendRateLimit,
  createHashedOtp,
  verifyHashedOtp,
  generateTotpSecret,
  buildOtpAuthUri,
  verifyTotpCode,
  encryptTotpSecret,
  decryptTotpSecret,
  isSmtpConfigured,
  isEmailServiceConfigured,
  getActiveEmailProvider,
  sendOtpEmail,
  sendSecurityAlertEmail,
  setSessionCookie,
  clearSessionCookie,
  createSession,
  getSessionFromRequest,
  revokeSessionFromRequest,
  revokeAllSessionsForUser,
  createPreAuthToken,
  getPreAuthRecord,
  consumePreAuthToken,
  csrfOriginCheck,
  createAuthMiddleware,
  SessionRecord,
} from './server/security.ts';
import {
  listPublishedJobs,
  listAllJobs,
  validateJobPayload,
  createJobPosting,
  updateJobPosting,
  setJobPostingStatus,
  deleteJobPosting,
} from './server/jobs.ts';
import {
  loadRoles,
  isSuperAdminRole,
  isReservedAdminRoleName,
  migrateLegacyRoleName,
  findRoleByName,
  computeEffectivePermissions,
  hasUserPermission,
  sanitizePartialPermissionMatrix,
  generateRegistrationId,
  createCustomRole,
  updateRole,
  deleteCustomRole,
  canUserAccessFactory,
  PUBLIC_REGISTRATION_ROLES,
  SUPER_ADMIN_ROLE_NAME,
  type AppModule,
  type PermissionAction,
} from './server/rbac.ts';
import {
  enqueueUserForSheetsSync,
  getSheetsSyncQueue,
  getSheetsQueueStats,
  acknowledgeSheetsSyncItems,
  getSheetsConfig,
  updateSheetsConfig,
  SHEETS_HEADER_ROW,
} from './server/sheetsQueue.ts';

dotenv.config();

const app = express();
app.set('trust proxy', true);
const port = parseInt(process.env.PORT || '3000', 10);

// Security headers (iframe-safe: no X-Frame-Options blocking AI Studio preview)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (
    req.path.startsWith('/api/auth') ||
    req.path.startsWith('/api/admin') ||
    req.path.startsWith('/api/super-admin') ||
    req.path.startsWith('/api/users')
  ) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});

// Allow large payloads for base64 photo evidence and documents
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// CSRF Origin validation on state-changing API requests
app.use('/api', csrfOriginCheck);

// -------------------------------------------------------------
// PERSISTENT DATA DIRECTORY SETUP
// -------------------------------------------------------------
const DATA_DIR = path.resolve('data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const APP_NAME = 'Total QMS Audit Management';
const SETTINGS_FILE = path.join(DATA_DIR, 'factorySettings.json');
const PROFILES_FILE = path.join(DATA_DIR, 'factoryProfiles.json');
const USERS_FILE = path.join(DATA_DIR, 'userAccounts.json');
const SHARES_FILE = path.join(DATA_DIR, 'sharedLinks.json');
const AUDITS_FILE = path.join(DATA_DIR, 'audits.json');
const BOOTSTRAP_FILE = path.join(DATA_DIR, 'bootstrapState.json');

interface BootstrapState {
  completed: boolean;
  completedAt?: string;
  primarySuperAdminUserId?: string;
  primarySuperAdminUsername?: string;
  primarySuperAdminEmail?: string;
  method?: 'new_account_otp' | 'existing_verified_promotion' | 'super_admin_transfer';
}

function loadBootstrapState(): BootstrapState {
  try {
    if (fs.existsSync(BOOTSTRAP_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BOOTSTRAP_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        return {
          completed: Boolean(parsed.completed),
          completedAt: typeof parsed.completedAt === 'string' ? parsed.completedAt : undefined,
          primarySuperAdminUserId:
            typeof parsed.primarySuperAdminUserId === 'string'
              ? parsed.primarySuperAdminUserId
              : undefined,
          primarySuperAdminUsername:
            typeof parsed.primarySuperAdminUsername === 'string'
              ? parsed.primarySuperAdminUsername
              : undefined,
          primarySuperAdminEmail:
            typeof parsed.primarySuperAdminEmail === 'string'
              ? parsed.primarySuperAdminEmail
              : undefined,
          method: parsed.method,
        };
      }
    }
  } catch (err) {
    console.error('Failed reading bootstrapState.json:', err);
  }
  return { completed: false };
}

function saveBootstrapState(state: BootstrapState): void {
  try {
    fs.writeFileSync(BOOTSTRAP_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed writing bootstrapState.json:', err);
  }
}

let bootstrapState: BootstrapState = loadBootstrapState();


// -------------------------------------------------------------
// INITIALIZE OR LOAD PERSISTENT DATA
// -------------------------------------------------------------
const EMPTY_FACTORY_PROFILE = {
  factoryName: '',
  companyName: '',
  factoryLogo: '',
  factoryAddress: '',
  contactPerson: '',
  contactEmail: '',
  contactPhone: '',
  department: '',
  additionalInfo: '',
  registrationNumber: '',
  taxIdOrTin: '',
  website: '',
  headOfQMS: '',
  generalManager: '',
  tagline: '',
  establishedYear: '',
  totalWorkforce: '',
  isoCertifications: 'ISO 9001:2015',
  demoModeEnabled: false,
  updatedAt: '',
};

function loadSettingsFromDisk() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
      const factoryName = typeof parsed.factoryName === 'string' ? parsed.factoryName.trim() : '';
      return { ...EMPTY_FACTORY_PROFILE, ...parsed, factoryName, demoModeEnabled: false };
    }
  } catch (err) {
    console.error('Failed reading settings from disk:', err);
  }
  return { ...EMPTY_FACTORY_PROFILE };
}

let serverSettings = loadSettingsFromDisk();

function saveSettingsToDisk(settings: any) {
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed writing settings to disk:', err);
  }
}

// Per-user Factory Profiles (keyed strictly by ownerUserId)
function loadFactoryProfilesFromDisk(): Record<string, any> {
  try {
    if (fs.existsSync(PROFILES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PROFILES_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed reading factory profiles from disk:', err);
  }
  return {};
}

let serverFactoryProfiles: Record<string, any> = loadFactoryProfilesFromDisk();

function saveFactoryProfilesToDisk(profiles: Record<string, any>) {
  try {
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(profiles, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed writing factory profiles to disk:', err);
  }
}

function getProfileForUser(userId?: string): any | null {
  if (!userId) return null;
  const profile = serverFactoryProfiles[userId];
  if (!profile || !profile.factoryName || !String(profile.factoryName).trim()) {
    return null;
  }
  return { ...EMPTY_FACTORY_PROFILE, ...profile, ownerUserId: userId, demoModeEnabled: false };
}

function sanitizeText(value: unknown, maxLen = 250): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function validateAndSanitizeLogo(logoValue: unknown): { ok: boolean; value?: string; error?: string } {
  if (logoValue === undefined || logoValue === null || logoValue === '') {
    return { ok: true, value: '' };
  }
  if (typeof logoValue !== 'string') {
    return { ok: false, error: 'Invalid logo format.' };
  }
  const logoStr = logoValue.trim();
  if (logoStr.startsWith('data:')) {
    const mimeMatch = logoStr.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);(base64,|utf8,|charset=)/i);
    const allowedMimes = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml', 'image/webp'];
    if (!mimeMatch || !allowedMimes.includes(mimeMatch[1].toLowerCase())) {
      return {
        ok: false,
        error: 'Unsupported image format. Allowed formats: PNG, JPG, SVG, WebP.',
      };
    }
    if (logoStr.length > 7 * 1024 * 1024) {
      return {
        ok: false,
        error: 'Logo file size exceeds the 5MB maximum limit.',
      };
    }
    if (mimeMatch[1].toLowerCase() === 'image/svg+xml') {
      let decoded = logoStr;
      try {
        const commaIdx = logoStr.indexOf(',');
        const payload = commaIdx >= 0 ? logoStr.slice(commaIdx + 1) : '';
        decoded = /;base64,/i.test(logoStr)
          ? Buffer.from(payload, 'base64').toString('utf8')
          : decodeURIComponent(payload);
      } catch {
        return { ok: false, error: 'Invalid SVG logo data.' };
      }
      if (/<script\b|\bon[a-z]+\s*=|javascript:|<foreignObject\b/i.test(decoded)) {
        return { ok: false, error: 'SVG logo contains disallowed active content.' };
      }
    }
    return { ok: true, value: logoStr };
  }
  if (/^https?:\/\//i.test(logoStr) && logoStr.length <= 2048) {
    return { ok: true, value: logoStr };
  }
  return { ok: false, error: 'Logo must be an uploaded image or a valid http/https URL.' };
}

function buildSanitizedProfile(userId: string, body: any, existing?: any): { ok: boolean; profile?: any; error?: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid factory profile payload.' };
  }
  const factoryName = sanitizeText(body.factoryName, 160);
  if (!factoryName) {
    return { ok: false, error: 'Factory Name is required.' };
  }

  const contactEmail = sanitizeText(body.contactEmail, 160);
  if (contactEmail && !isValidEmail(contactEmail)) {
    return { ok: false, error: 'Please enter a valid contact email address.' };
  }

  const website = sanitizeText(body.website, 300);
  if (website && !/^https?:\/\//i.test(website) && !/^[a-z0-9.-]+\.[a-z]{2,}/i.test(website)) {
    return { ok: false, error: 'Please enter a valid website URL.' };
  }

  const logoResult = validateAndSanitizeLogo(
    body.factoryLogo !== undefined ? body.factoryLogo : existing?.factoryLogo
  );
  if (!logoResult.ok) {
    return { ok: false, error: logoResult.error };
  }

  const profile = {
    ...EMPTY_FACTORY_PROFILE,
    ...(existing || {}),
    ownerUserId: userId,
    factoryName,
    companyName: sanitizeText(body.companyName ?? existing?.companyName, 160),
    factoryAddress: sanitizeText(body.factoryAddress ?? existing?.factoryAddress, 400),
    factoryLogo: logoResult.value,
    contactPerson: sanitizeText(body.contactPerson ?? existing?.contactPerson, 120),
    contactEmail,
    contactPhone: sanitizeText(body.contactPhone ?? existing?.contactPhone, 80),
    department: sanitizeText(body.department ?? existing?.department, 120),
    additionalInfo: sanitizeText(body.additionalInfo ?? existing?.additionalInfo, 1000),
    registrationNumber: sanitizeText(body.registrationNumber ?? existing?.registrationNumber, 120),
    taxIdOrTin: sanitizeText(body.taxIdOrTin ?? existing?.taxIdOrTin, 120),
    website,
    headOfQMS: sanitizeText(body.headOfQMS ?? existing?.headOfQMS, 140),
    generalManager: sanitizeText(body.generalManager ?? existing?.generalManager, 140),
    tagline: sanitizeText(body.tagline ?? existing?.tagline, 200),
    establishedYear: sanitizeText(body.establishedYear ?? existing?.establishedYear, 20),
    totalWorkforce: sanitizeText(body.totalWorkforce ?? existing?.totalWorkforce, 160),
    isoCertifications: sanitizeText(body.isoCertifications ?? existing?.isoCertifications, 240) || 'ISO 9001:2015',
    demoModeEnabled: false,
    updatedAt: new Date().toISOString(),
  };

  return { ok: true, profile };
}

interface StoredShare {
  id: string;
  token: string;
  name: string;
  assignedRole: string;
  ownerUserId?: string;
  isPasswordProtected: boolean;
  passwordHash?: string;
  salt?: string;
  hashAlgorithm?: 'scrypt' | 'pbkdf2';
  expiresAt: string | null;
  maxUses?: number;
  useCount: number;
  status: string;
  createdBy: string;
  createdAt: string;
  lastAccessedAt?: string;
}

// Load existing user accounts safely and migrate missing security fields (preserving all existing accounts & hashes)
function loadUsersFromDisk(): StoredUserRecord[] {
  let users: StoredUserRecord[] = [];
  try {
    if (fs.existsSync(USERS_FILE)) {
      users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
    }
  } catch (err) {
    console.error('Failed reading users from disk:', err);
  }

  let modified = false;
  const existingRegIds = new Set<string>(
    users.map((u) => u.registrationId).filter((id): id is string => Boolean(id))
  );
  for (const u of users) {
    if (!u.registrationId) {
      u.registrationId = generateRegistrationId(existingRegIds);
      existingRegIds.add(u.registrationId);
      modified = true;
    }
    if (typeof u.emailVerified !== 'boolean') {
      u.emailVerified = true; // Preserve access for pre-existing accounts
      u.emailVerifiedAt = u.emailVerifiedAt || new Date().toISOString();
      modified = true;
    }
    if (!u.approvalStatus) {
      u.approvalStatus = 'Approved';
      modified = true;
    }
    if (!Array.isArray(u.assignedFactoryIds)) {
      u.assignedFactoryIds = [];
      modified = true;
    }
    if (!u.twoFactorMethod) {
      u.twoFactorMethod = 'none';
      modified = true;
    }
    if (typeof u.twoFactorEnabled !== 'boolean') {
      u.twoFactorEnabled = false;
      modified = true;
    }
    if (typeof u.failedLoginAttempts !== 'number') {
      u.failedLoginAttempts = 0;
      modified = true;
    }
    // Migrate legacy roles safely to the new 3-role structure (preserving Primary Super Admin)
    if (!(isSuperAdminRole(u.role) && u.isPrimarySuperAdmin === true)) {
      const migratedRole = migrateLegacyRoleName(u.role);
      const safeRole = migratedRole === SUPER_ADMIN_ROLE_NAME ? 'Manager' : migratedRole;
      if (u.role !== safeRole) {
        u.role = safeRole;
        modified = true;
      }
      if (u.isPrimarySuperAdmin) {
        u.isPrimarySuperAdmin = false;
        modified = true;
      }
      if (u.requestedRole) {
        const migratedReq = migrateLegacyRoleName(u.requestedRole);
        const safeReq = migratedReq === SUPER_ADMIN_ROLE_NAME ? 'Executive / Officer' : migratedReq;
        if (u.requestedRole !== safeReq) {
          u.requestedRole = safeReq;
          modified = true;
        }
      }
    }
  }

  // Ensure RBAC roles store is initialized & outdated system roles removed
  loadRoles();

  if (modified) {
    saveUsersToDisk(users);
  }
  return users;
}

let serverUsers: StoredUserRecord[] = loadUsersFromDisk();

function saveUsersToDisk(users: StoredUserRecord[]) {
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed writing users to disk:', err);
  }
}

function getAdminEmails(): string[] {
  return serverUsers
    .filter((u) => isSuperAdminRole(u.role) && u.status === 'Active' && u.emailVerified && isValidEmail(u.email))
    .map((u) => u.email);
}

function countActiveSuperAdmins(): number {
  return serverUsers.filter(
    (u) => isSuperAdminRole(u.role) && u.status === 'Active' && u.approvalStatus === 'Approved'
  ).length;
}

function hasPrimarySuperAdmin(): boolean {
  return serverUsers.some(
    (u) =>
      u.isPrimarySuperAdmin === true &&
      isSuperAdminRole(u.role) &&
      u.status === 'Active' &&
      u.approvalStatus === 'Approved'
  );
}

function isBootstrapCompleted(): boolean {
  return bootstrapState.completed === true || hasPrimarySuperAdmin();
}

function isBootstrapTokenConfigured(): boolean {
  return Boolean(process.env.BOOTSTRAP_SETUP_TOKEN && process.env.BOOTSTRAP_SETUP_TOKEN.trim().length > 0);
}

function verifyBootstrapToken(provided?: unknown): { ok: boolean; error?: string } {
  const configured = process.env.BOOTSTRAP_SETUP_TOKEN?.trim();
  if (!configured) return { ok: true };
  if (typeof provided !== 'string' || !provided.trim()) {
    return { ok: false, error: 'The server setup token is required to initialize the first Super Admin.' };
  }
  const a = Buffer.from(crypto.createHash('sha256').update(provided.trim()).digest());
  const b = Buffer.from(crypto.createHash('sha256').update(configured).digest());
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'Invalid setup token.' };
  }
  return { ok: true };
}

function finalizePrimarySuperAdmin(params: {
  user: StoredUserRecord;
  method: NonNullable<BootstrapState['method']>;
  ip: string;
}): void {
  const now = new Date().toISOString();
  for (const u of serverUsers) {
    u.isPrimarySuperAdmin = u.id === params.user.id;
  }
  params.user.role = SUPER_ADMIN_ROLE_NAME;
  params.user.status = 'Active';
  params.user.approvalStatus = 'Approved';
  params.user.emailVerified = true;
  params.user.emailVerifiedAt = params.user.emailVerifiedAt || now;
  params.user.designation = params.user.designation || 'Primary Super Admin';
  params.user.approvedBy = 'One-Time Initial Setup';
  params.user.approvedAt = now;
  params.user.updatedAt = now;
  saveUsersToDisk(serverUsers);

  bootstrapState = {
    completed: true,
    completedAt: now,
    primarySuperAdminUserId: params.user.id,
    primarySuperAdminUsername: params.user.username,
    primarySuperAdminEmail: params.user.email,
    method: params.method,
  };
  saveBootstrapState(bootstrapState);

  enqueueUserForSheetsSync({
    user: params.user,
    action: 'approved',
    factoryName: resolveFactoryNameForUser(params.user),
  });

  createSecurityAlert({
    severity: 'info',
    type: 'bootstrap_completed',
    title: 'Primary Super Admin Initialized',
    message: `One-time initial setup completed. "${params.user.fullName}" (${params.user.username}) is now the Primary Super Admin. Bootstrap setup is permanently locked.`,
    targetUsername: params.user.username,
    ip: params.ip,
  });

  recordSecurityLog({
    actorId: params.user.id,
    actorUsername: params.user.username,
    actorRole: params.user.role,
    action: 'bootstrap_primary_super_admin_completed',
    targetUserId: params.user.id,
    targetUsername: params.user.username,
    details: `One-time bootstrap completed via ${params.method}. Future bootstrap attempts permanently locked.`,
    ip: params.ip,
  });
}

// Initial Shared Links (loaded from disk; never seeds hardcoded passwords in code)
function loadSharesFromDisk(): StoredShare[] {
  try {
    if (fs.existsSync(SHARES_FILE)) {
      return JSON.parse(fs.readFileSync(SHARES_FILE, 'utf-8'));
    }
  } catch (err) {
    console.error('Failed reading shares from disk:', err);
  }
  return [];
}

let serverShares: StoredShare[] = loadSharesFromDisk();

function saveSharesToDisk(shares: StoredShare[]) {
  try {
    fs.writeFileSync(SHARES_FILE, JSON.stringify(shares, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed writing shares to disk:', err);
  }
}

// Audits persistence (preserve all existing records; assign legacy ownerUserId-less records to primary admin)
function loadAuditsFromDisk() {
  try {
    if (fs.existsSync(AUDITS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AUDITS_FILE, 'utf-8'));
      if (Array.isArray(parsed)) {
        const primaryAdmin =
          serverUsers.find((u) => isSuperAdminRole(u.role) && u.isPrimarySuperAdmin === true)?.id ||
          serverUsers[0]?.id ||
          'usr-admin-01';
        let changed = false;
        for (const a of parsed) {
          if (!a.ownerUserId) {
            a.ownerUserId = primaryAdmin;
            changed = true;
          }
        }
        if (changed) saveAuditsToDisk(parsed);
        return parsed;
      }
    }
  } catch (err) {}
  return [];
}
let serverAudits: any[] = loadAuditsFromDisk();

function saveAuditsToDisk(audits: any[]) {
  try {
    fs.writeFileSync(AUDITS_FILE, JSON.stringify(audits, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed writing audits to disk:', err);
  }
}

// Auth & RBAC Middleware
const { requireAuth, requireAdmin, requireSuperAdmin } = createAuthMiddleware(() => serverUsers);

function requirePermission(module: AppModule, action: PermissionAction) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    requireAuth(req, res, () => {
      const session = (req as any).authSession as SessionRecord;
      if (session.isGuestShare) {
        const guestAllowed =
          action === 'view' && ['dashboard', 'audits', 'checklists', 'capa', 'iso', 'reports', 'factories'].includes(module);
        if (!guestAllowed) {
          return res.status(403).json({
            success: false,
            error: 'Guest share links have read-only access.',
          });
        }
        return next();
      }
      const user = serverUsers.find((u) => u.id === session.user.id);
      if (!user || !hasUserPermission(user, module, action)) {
        recordSecurityLog({
          actorId: session.user.id,
          actorUsername: session.user.username,
          actorRole: session.user.role,
          action: 'permission_denied',
          details: `Denied ${module}:${action} on ${req.method} ${req.path}`,
          ip: getClientIp(req),
        });
        return res.status(403).json({
          success: false,
          error: `Permission denied: your role does not allow "${action}" access to "${module}".`,
        });
      }
      return next();
    });
  };
}

function resolveFactoryNameForUser(user: StoredUserRecord): string {
  const ownProfile = getProfileForUser(user.id);
  if (ownProfile?.factoryName) return ownProfile.factoryName;
  if (Array.isArray(user.assignedFactoryIds) && user.assignedFactoryIds.length > 0) {
    for (const fid of user.assignedFactoryIds) {
      const p = getProfileForUser(fid);
      if (p?.factoryName) return p.factoryName;
    }
  }
  return user.requestedFactoryName || '';
}

// Initialize Gemini Client
const apiKey = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Helper: Handle failed password attempt with persistent account lockout + alert
function handleUserFailedLogin(
  user: StoredUserRecord | undefined,
  identifier: string,
  usernameInput: string,
  loginType: 'standard' | 'admin',
  ip: string,
  userAgent: string,
  reason: string
) {
  const ipResult = recordFailedRateLimit(identifier);

  if (user) {
    user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
    if (user.failedLoginAttempts >= LOCKOUT_MAX_ATTEMPTS) {
      user.lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
      const alert = createSecurityAlert({
        severity: 'warning',
        type: 'account_lockout',
        title: 'Account Temporarily Locked',
        message: `Account "${user.username}" was locked for 15 minutes after ${user.failedLoginAttempts} consecutive failed ${loginType} login attempts.`,
        targetUsername: user.username,
        ip,
      });
      sendSecurityAlertEmail({
        toEmails: getAdminEmails(),
        alert,
        factoryName: APP_NAME,
      }).catch(() => {});
    }
    saveUsersToDisk(serverUsers);
  } else if (ipResult.justLocked) {
    createSecurityAlert({
      severity: 'warning',
      type: 'account_lockout',
      title: 'Repeated Failed Login Attempts Blocked',
      message: `IP ${ip} was temporarily locked out after multiple failed login attempts for "${usernameInput}".`,
      targetUsername: usernameInput,
      ip,
    });
  }

  recordLoginHistory({
    userId: user?.id,
    username: user?.username || usernameInput,
    email: user?.email,
    role: user?.role,
    loginType,
    status: ipResult.justLocked || (user?.lockedUntil && user.lockedUntil > Date.now()) ? 'locked' : 'failed',
    reason,
    ip,
    userAgent,
  });
}

// Helper: Check if user is currently locked out
function getUserLockoutRemaining(user: StoredUserRecord): number {
  if (user.lockedUntil && user.lockedUntil > Date.now()) {
    return Math.ceil((user.lockedUntil - Date.now()) / 1000);
  }
  if (user.lockedUntil && user.lockedUntil <= Date.now()) {
    user.lockedUntil = null;
    user.failedLoginAttempts = 0;
    saveUsersToDisk(serverUsers);
  }
  return 0;
}

// Helper: Complete login & set HttpOnly session cookie
function issueFullSession(
  req: express.Request,
  res: express.Response,
  user: StoredUserRecord,
  loginType: 'standard' | 'admin'
) {
  const ip = getClientIp(req);
  const userAgent = getUserAgent(req);

  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  user.lastLoginAt = new Date().toISOString();
  saveUsersToDisk(serverUsers);

  const { token, session, ttlMs } = createSession({ user, ip });
  setSessionCookie(req, res, token, ttlMs);

  recordLoginHistory({
    userId: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    loginType,
    status: 'success',
    reason: loginType === 'admin' ? 'Admin 2FA verified' : 'Authenticated',
    ip,
    userAgent,
  });

  if (loginType === 'admin') {
    createSecurityAlert({
      severity: 'info',
      type: 'admin_login_success',
      title: 'Administrator Sign-In Verified',
      message: `Admin account "${user.username}" completed 2FA verification and signed in.`,
      targetUsername: user.username,
      ip,
    });
  }

  return res.json({
    success: true,
    user: session.user,
    expiresAt: new Date(session.expiresAt).toISOString(),
  });
}

// Helper: resolve effective ownerUserId (guest share resolves to share creator's userId)
function resolveEffectiveOwnerId(session: SessionRecord): string {
  if (session.isGuestShare && session.user.id.startsWith('guest-')) {
    const shareId = session.user.id.slice('guest-'.length);
    const share = serverShares.find((s) => s.id === shareId);
    if (share?.ownerUserId) return share.ownerUserId;
  }
  return session.user.id;
}

// -------------------------------------------------------------
// API: HEALTH CHECK & GENERAL INFO
// -------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    system: APP_NAME,
    geminiConfigured: !!apiKey,
    time: new Date().toISOString(),
  });
});

// -------------------------------------------------------------
// API: USER-BASED FACTORY PROFILE MANAGEMENT (Strictly User-Scoped)
// -------------------------------------------------------------
app.get('/api/factory-profile', requireAuth, (req, res) => {
  const session = (req as any).authSession as SessionRecord;
  const ownerId = resolveEffectiveOwnerId(session);
  const profile = getProfileForUser(ownerId);
  return res.json({
    success: true,
    exists: Boolean(profile),
    profile,
  });
});

function handleSaveFactoryProfile(req: express.Request, res: express.Response) {
  try {
    const session = (req as any).authSession as SessionRecord;
    if (session.isGuestShare) {
      return res.status(403).json({
        success: false,
        error: 'Shared guest sessions cannot modify factory profiles.',
      });
    }

    const userId = session.user.id;
    const existing = serverFactoryProfiles[userId];
    const result = buildSanitizedProfile(userId, req.body, existing);
    if (!result.ok || !result.profile) {
      return res.status(400).json({ success: false, error: result.error || 'Invalid profile data.' });
    }

    serverFactoryProfiles[userId] = result.profile;
    saveFactoryProfilesToDisk(serverFactoryProfiles);

    // Automatically synchronize factory name & address on this user's own audits only
    let auditsUpdated = false;
    for (const a of serverAudits) {
      if (a.ownerUserId === userId) {
        a.factoryName = result.profile.factoryName;
        a.factoryLocation = result.profile.factoryAddress || a.factoryLocation;
        a.updatedAt = new Date().toISOString();
        auditsUpdated = true;
      }
    }
    if (auditsUpdated) {
      saveAuditsToDisk(serverAudits);
    }

    recordSecurityLog({
      actorId: userId,
      actorUsername: session.user.username,
      actorRole: session.user.role,
      action: existing ? 'factory_profile_updated' : 'factory_profile_created',
      details: `${existing ? 'Updated' : 'Created'} personal factory profile.`,
      ip: getClientIp(req),
    });

    return res.json({
      success: true,
      exists: true,
      message: 'Factory profile saved successfully.',
      profile: result.profile,
    });
  } catch (err: any) {
    console.error('Factory profile save error:', err);
    return res.status(500).json({ success: false, error: 'Failed to save factory profile.' });
  }
}

app.post('/api/factory-profile', requireAuth, handleSaveFactoryProfile);
app.put('/api/factory-profile', requireAuth, handleSaveFactoryProfile);

// -------------------------------------------------------------
// API: SETTINGS & BRANDING (Delegates to authenticated user's own factory profile)
// -------------------------------------------------------------
app.get('/api/settings', (req, res) => {
  const session = getSessionFromRequest(req);
  if (!session) {
    // Public unauthenticated view shows ONLY official app name — never any specific factory!
    return res.json({
      success: true,
      appName: APP_NAME,
      hasProfile: false,
      settings: {
        ...EMPTY_FACTORY_PROFILE,
        demoModeEnabled: false,
      },
    });
  }
  const ownerId = resolveEffectiveOwnerId(session);
  const profile = getProfileForUser(ownerId);
  return res.json({
    success: true,
    appName: APP_NAME,
    hasProfile: Boolean(profile),
    settings: profile || { ...EMPTY_FACTORY_PROFILE, demoModeEnabled: false },
  });
});

app.post('/api/settings', requireAuth, (req, res) => {
  const session = (req as any).authSession as SessionRecord;
  if (session.isGuestShare) {
    return res.status(403).json({ success: false, error: 'Shared guest sessions cannot modify factory settings.' });
  }
  const userId = session.user.id;
  const existing = serverFactoryProfiles[userId];
  const result = buildSanitizedProfile(userId, req.body, existing);
  if (!result.ok || !result.profile) {
    return res.status(400).json({ success: false, error: result.error || 'Invalid factory profile data.' });
  }

  serverFactoryProfiles[userId] = result.profile;
  saveFactoryProfilesToDisk(serverFactoryProfiles);

  let auditsUpdated = false;
  for (const a of serverAudits) {
    if (a.ownerUserId === userId) {
      a.factoryName = result.profile.factoryName;
      a.factoryLocation = result.profile.factoryAddress || a.factoryLocation;
      a.updatedAt = new Date().toISOString();
      auditsUpdated = true;
    }
  }
  if (auditsUpdated) saveAuditsToDisk(serverAudits);

  recordSecurityLog({
    actorId: userId,
    actorUsername: session.user.username,
    actorRole: session.user.role,
    action: 'settings_updated',
    details: 'Updated user factory profile & settings.',
    ip: getClientIp(req),
  });

  return res.json({
    success: true,
    message: 'Factory profile saved successfully.',
    settings: result.profile,
  });
});

// -------------------------------------------------------------
// API: PUBLIC AUTH STATUS & ONE-TIME FIRST SUPER ADMIN BOOTSTRAP
// -------------------------------------------------------------
app.get('/api/auth/status', (_req, res) => {
  const hasAnyAdmin = serverUsers.some((u) => isSuperAdminRole(u.role) && u.status === 'Active');
  const bootstrapCompleted = isBootstrapCompleted();
  const emailConfigured = isEmailServiceConfigured();
  const emailService = getActiveEmailProvider();
  res.json({
    success: true,
    emailConfigured,
    emailService,
    smtpConfigured: emailConfigured,
    requireEmailVerification: true,
    requireAdminApproval: true,
    otpExpiryMinutes: 15,
    enforceAdmin2FA: false,
    hasAnyAdmin,
    bootstrapCompleted,
    bootstrapRequired: !bootstrapCompleted,
    bootstrapRequiresToken: isBootstrapTokenConfigured(),
    publicRoles: PUBLIC_REGISTRATION_ROLES,
  });
});

// Step 1 (New Account Path): Start one-time Primary Super Admin bootstrap with email OTP verification.
// Candidate account is created with non-admin Pending privileges until email OTP verification succeeds.
app.post('/api/auth/bootstrap/init', async (req, res) => {
  try {
    const ip = getClientIp(req);
    const rateKey = `${ip}_bootstrap_init`;
    const rateCheck = checkRateLimit(rateKey);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        success: false,
        error: `Too many setup attempts. Please wait ${rateCheck.remainingLockoutSeconds} seconds.`,
        remainingSeconds: rateCheck.remainingLockoutSeconds,
      });
    }

    if (isBootstrapCompleted()) {
      return res.status(403).json({
        success: false,
        error: 'Initial Primary Super Admin setup has already been completed and is permanently locked.',
      });
    }

    const { fullName, username, email, password, factoryName, department, bootstrapToken } = req.body || {};

    const tokenCheck = verifyBootstrapToken(bootstrapToken);
    if (!tokenCheck.ok) {
      recordFailedRateLimit(rateKey);
      return res.status(403).json({ success: false, error: tokenCheck.error });
    }

    if (!fullName || !username || !email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please provide full name, username, email address, and a strong password.',
      });
    }

    const cleanFullName = sanitizeText(fullName, 80);
    const cleanUsername = String(username).toLowerCase().trim();
    const cleanEmail = String(email).toLowerCase().trim();

    if (cleanFullName.length < 2) {
      return res.status(400).json({ success: false, error: 'Please enter a valid full name.' });
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      return res.status(400).json({
        success: false,
        error: 'Username must be 3-32 characters (letters, numbers, dot, underscore, hyphen).',
      });
    }
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    }
    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      return res.status(400).json({ success: false, error: strength.error });
    }

    if (!isEmailServiceConfigured()) {
      return res.status(503).json({
        success: false,
        emailConfigured: false,
        emailService: 'none',
        smtpConfigured: false,
        error:
          'EmailJS must be configured (EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY) before creating a new Primary Super Admin account. Configure EmailJS or promote an already verified account instead.',
      });
    }

    // Never allow hijacking an existing user account via new-account bootstrap
    const existingByEmail = serverUsers.find((u) => u.email.toLowerCase() === cleanEmail);
    const existingByUsername = serverUsers.find((u) => u.username.toLowerCase() === cleanUsername);
    if (existingByEmail) {
      if (!existingByEmail.emailVerified && existingByEmail.role !== SUPER_ADMIN_ROLE_NAME && existingByEmail.approvalStatus === 'Pending') {
        // Allow re-attempting OTP verification only if caller knows the exact password of their pending bootstrap candidate
        const pwCheck = verifyPassword(password, existingByEmail.passwordHash, existingByEmail.salt, existingByEmail.hashAlgorithm);
        if (!pwCheck.valid) {
          return res.status(409).json({
            success: false,
            error: 'An account with this email already exists. Use "Promote Existing Verified Account" if it is already verified.',
          });
        }
        const preAuthToken = createPreAuthToken({
          userId: existingByEmail.id,
          purpose: 'bootstrap_verify',
          ip,
        });
        const sendLimit = checkOtpSendRateLimit(`${cleanEmail}:email_verify`);
        let otpSent = false;
        let expiresInSeconds = 900;
        if (sendLimit.allowed) {
          const otp = createHashedOtp({ email: existingByEmail.email, purpose: 'email_verify', userId: existingByEmail.id, ip });
          expiresInSeconds = otp.expiresInSeconds;
          const mail = await sendOtpEmail({
            to: existingByEmail.email,
            recipientName: existingByEmail.fullName,
            code: otp.code,
            purpose: 'email_verify',
            factoryName: APP_NAME,
          });
          otpSent = mail.sent;
        }
        return res.json({
          success: true,
          requiresEmailVerification: true,
          preAuthToken,
          maskedEmail: maskEmail(existingByEmail.email),
          expiresInSeconds,
          otpSent,
          smtpConfigured: true,
          message: `Verification code sent to ${maskEmail(existingByEmail.email)}. Enter the 6-digit code to finish Primary Super Admin setup.`,
        });
      }
      return res.status(409).json({
        success: false,
        error: 'An account with this email already exists. Use the "Promote Existing Verified Account" option instead.',
      });
    }
    if (existingByUsername) {
      return res.status(409).json({ success: false, error: 'That username is already taken.' });
    }

    const sendLimit = checkOtpSendRateLimit(`${cleanEmail}:email_verify`);
    if (!sendLimit.allowed) {
      return res.status(429).json({
        success: false,
        retryAfterSeconds: sendLimit.retryAfterSeconds,
        error: sendLimit.error,
      });
    }

    // Create candidate with NON-privileged Pending status until OTP verification succeeds
    const { hash, salt, algorithm } = hashPassword(password);
    const regIds = new Set(serverUsers.map((u) => u.registrationId || u.id));
    const candidate: StoredUserRecord = {
      id: 'usr-boot-' + crypto.randomBytes(5).toString('hex'),
      registrationId: generateRegistrationId(regIds),
      username: cleanUsername,
      email: cleanEmail,
      fullName: cleanFullName,
      role: 'Executive / Officer',
      department: sanitizeText(department, 100) || 'Administration & QMS',
      designation: 'Primary Super Admin (Pending Verification)',
      requestedFactoryName: sanitizeText(factoryName, 160),
      assignedFactoryIds: [],
      isPrimarySuperAdmin: false,
      passwordHash: hash,
      salt,
      hashAlgorithm: algorithm,
      status: 'Pending',
      emailVerified: false,
      approvalStatus: 'Pending',
      twoFactorEnabled: false,
      twoFactorMethod: 'none',
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: new Date().toISOString(),
    };

    serverUsers.push(candidate);
    saveUsersToDisk(serverUsers);

    const preAuthToken = createPreAuthToken({
      userId: candidate.id,
      purpose: 'bootstrap_verify',
      ip,
    });

    const otp = createHashedOtp({
      email: candidate.email,
      purpose: 'email_verify',
      userId: candidate.id,
      ip,
    });

    const mail = await sendOtpEmail({
      to: candidate.email,
      recipientName: candidate.fullName,
      code: otp.code,
      purpose: 'email_verify',
      factoryName: APP_NAME,
    });

    if (!mail.sent) {
      return res.status(503).json({
        success: false,
        emailConfigured: mail.emailConfigured,
        emailService: mail.provider,
        smtpConfigured: mail.smtpConfigured,
        error: mail.error || 'Could not send verification email via EmailJS.',
      });
    }

    resetRateLimit(rateKey);
    return res.status(201).json({
      success: true,
      requiresEmailVerification: true,
      preAuthToken,
      maskedEmail: maskEmail(candidate.email),
      expiresInSeconds: otp.expiresInSeconds,
      otpSent: true,
      emailConfigured: true,
      emailService: mail.provider,
      smtpConfigured: true,
      message: `A 6-digit verification code has been sent to ${maskEmail(candidate.email)}. Enter it below to finalize Primary Super Admin initialization.`,
    });
  } catch (err: any) {
    console.error('Bootstrap init error:', err);
    return res.status(500).json({ success: false, error: 'Failed to start initial Super Admin setup.' });
  }
});

// Step 2 (New Account Path): Verify 6-digit email OTP, promote candidate atomically to Primary Super Admin, and lock bootstrap forever
app.post('/api/auth/bootstrap/verify', (req, res) => {
  try {
    const ip = getClientIp(req);
    if (isBootstrapCompleted()) {
      return res.status(403).json({
        success: false,
        error: 'Initial Primary Super Admin setup has already been completed and is permanently locked.',
      });
    }

    const { preAuthToken, code } = req.body || {};
    const record = getPreAuthRecord(preAuthToken, 'bootstrap_verify');
    if (!record) {
      return res.status(401).json({
        success: false,
        error: 'Setup verification session expired. Please restart initial setup.',
      });
    }

    const user = serverUsers.find((u) => u.id === record.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Setup account not found.' });
    }

    const result = verifyHashedOtp({
      email: user.email,
      purpose: 'email_verify',
      code: String(code || ''),
    });

    if (!result.valid) {
      return res.status(400).json({
        success: false,
        expired: !!result.expired,
        maxAttemptsReached: !!result.maxAttemptsReached,
        error: result.error || 'Invalid verification code.',
      });
    }

    consumePreAuthToken(preAuthToken);
    user.designation = 'Primary Super Admin';
    finalizePrimarySuperAdmin({ user, method: 'new_account_otp', ip });

    return issueFullSession(req, res, user, 'admin');
  } catch (err: any) {
    console.error('Bootstrap verify error:', err);
    return res.status(500).json({ success: false, error: 'Failed to complete initial Super Admin setup.' });
  }
});

app.post('/api/auth/bootstrap/resend', async (req, res) => {
  try {
    if (isBootstrapCompleted()) {
      return res.status(403).json({
        success: false,
        error: 'Initial Primary Super Admin setup has already been completed.',
      });
    }
    const { preAuthToken } = req.body || {};
    const record = getPreAuthRecord(preAuthToken, 'bootstrap_verify');
    if (!record) {
      return res.status(401).json({
        success: false,
        error: 'Setup verification session expired. Please restart initial setup.',
      });
    }
    const user = serverUsers.find((u) => u.id === record.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Setup account not found.' });
    }
    const sendLimit = checkOtpSendRateLimit(`${user.email.toLowerCase()}:email_verify`);
    if (!sendLimit.allowed) {
      return res.status(429).json({
        success: false,
        retryAfterSeconds: sendLimit.retryAfterSeconds,
        error: sendLimit.error,
      });
    }
    const otp = createHashedOtp({
      email: user.email,
      purpose: 'email_verify',
      userId: user.id,
      ip: getClientIp(req),
    });
    const mail = await sendOtpEmail({
      to: user.email,
      recipientName: user.fullName,
      code: otp.code,
      purpose: 'email_verify',
      factoryName: APP_NAME,
    });
    if (!mail.sent) {
      return res.status(503).json({
        success: false,
        smtpConfigured: mail.smtpConfigured,
        error: mail.error || 'Could not send verification email.',
      });
    }
    return res.json({
      success: true,
      expiresInSeconds: otp.expiresInSeconds,
      maskedEmail: maskEmail(user.email),
      message: `A new 6-digit verification code has been sent to ${maskEmail(user.email)}.`,
    });
  } catch (err: any) {
    console.error('Bootstrap resend error:', err);
    return res.status(500).json({ success: false, error: 'Failed to resend verification code.' });
  }
});

// Alternate Path: Promote an ALREADY email-verified existing account to Primary Super Admin (one-time only)
app.post('/api/auth/bootstrap/promote-existing', (req, res) => {
  try {
    const ip = getClientIp(req);
    const rateKey = `${ip}_bootstrap_promote`;
    const rateCheck = checkRateLimit(rateKey);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        success: false,
        error: `Too many setup attempts. Please try again in ${rateCheck.remainingLockoutSeconds} seconds.`,
        remainingSeconds: rateCheck.remainingLockoutSeconds,
      });
    }

    if (isBootstrapCompleted()) {
      return res.status(403).json({
        success: false,
        error: 'Initial Primary Super Admin setup has already been completed and is permanently locked.',
      });
    }

    const { usernameOrEmail, password, bootstrapToken } = req.body || {};
    const tokenCheck = verifyBootstrapToken(bootstrapToken);
    if (!tokenCheck.ok) {
      recordFailedRateLimit(rateKey);
      return res.status(403).json({ success: false, error: tokenCheck.error });
    }

    const cleanInput = String(usernameOrEmail || '').toLowerCase().trim();
    if (!cleanInput || typeof password !== 'string' || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please enter the username/email and password of your verified account.',
      });
    }

    const user = serverUsers.find(
      (u) => u.username.toLowerCase() === cleanInput || u.email.toLowerCase() === cleanInput
    );
    if (!user) {
      recordFailedRateLimit(rateKey);
      return res.status(401).json({ success: false, error: 'Invalid account credentials.' });
    }

    const pwCheck = verifyPassword(password, user.passwordHash, user.salt, user.hashAlgorithm);
    if (!pwCheck.valid) {
      recordFailedRateLimit(rateKey);
      return res.status(401).json({ success: false, error: 'Invalid account credentials.' });
    }

    if (!user.emailVerified) {
      return res.status(403).json({
        success: false,
        error: 'This account email has not been verified yet. Complete email OTP verification first before promoting it to Primary Super Admin.',
      });
    }

    if (user.status === 'Suspended' || user.status === 'Rejected' || user.approvalStatus === 'Rejected') {
      return res.status(403).json({
        success: false,
        error: 'Suspended or rejected accounts cannot be promoted to Primary Super Admin.',
      });
    }

    if (pwCheck.needsUpgrade) {
      const upgraded = hashPassword(password);
      user.passwordHash = upgraded.hash;
      user.salt = upgraded.salt;
      user.hashAlgorithm = upgraded.algorithm;
    }

    resetRateLimit(rateKey);
    finalizePrimarySuperAdmin({ user, method: 'existing_verified_promotion', ip });

    return issueFullSession(req, res, user, 'admin');
  } catch (err: any) {
    console.error('Bootstrap promote error:', err);
    return res.status(500).json({ success: false, error: 'Failed to promote account to Primary Super Admin.' });
  }
});

// Legacy bootstrap endpoint kept strictly disabled once initialization completes or when any admin exists
app.post('/api/auth/bootstrap-admin', (_req, res) => {
  return res.status(410).json({
    success: false,
    error: 'Direct bootstrap endpoint has been replaced by the verified one-time First Super Admin setup (/api/auth/bootstrap/init or /api/auth/bootstrap/promote-existing).',
  });
});

// -------------------------------------------------------------
// API: REGISTRATION WITH EMAIL OTP VERIFICATION
// -------------------------------------------------------------
app.post('/api/auth/register', async (req, res) => {
  try {
    const ip = getClientIp(req);
    const userAgent = getUserAgent(req);
    const {
      fullName,
      username,
      email,
      department,
      designation,
      factoryName,
      requestedRole,
      password,
    } = req.body || {};

    if (!fullName || !username || !email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please fill in full name, username, email, and password.',
      });
    }

    const cleanUsername = String(username).toLowerCase().trim();
    const cleanEmail = String(email).toLowerCase().trim();

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      return res.status(400).json({
        success: false,
        error: 'Username must be 3-32 characters (letters, numbers, ".", "_", "-").',
      });
    }

    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
    }

    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      return res.status(400).json({ success: false, error: strength.error });
    }

    if (serverUsers.some((u) => u.username.toLowerCase() === cleanUsername)) {
      return res.status(409).json({ success: false, error: 'Username is already taken.' });
    }
    if (serverUsers.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({ success: false, error: 'An account with this email already exists.' });
    }

    // Security: NEVER allow public registration to claim Super Admin or Admin privileges
    const rawRequestedRole = sanitizeText(requestedRole, 60);
    const safeRequestedRole =
      rawRequestedRole &&
      !isReservedAdminRoleName(rawRequestedRole) &&
      (PUBLIC_REGISTRATION_ROLES as readonly string[]).includes(rawRequestedRole)
        ? rawRequestedRole
        : 'Executive / Officer';

    const { hash, salt, algorithm } = hashPassword(password);
    const existingRegIds = new Set(serverUsers.map((u) => u.registrationId || u.id));
    const registrationId = generateRegistrationId(existingRegIds);

    // Self-registered accounts remain Pending until email OTP is verified AND a Super Admin approves the request
    const newUser: StoredUserRecord = {
      id: 'usr-' + crypto.randomBytes(6).toString('hex'),
      registrationId,
      username: cleanUsername,
      email: cleanEmail,
      fullName: String(fullName).trim().slice(0, 80),
      role: safeRequestedRole,
      requestedRole: safeRequestedRole,
      department: sanitizeText(department, 100) || 'Quality Operations',
      designation: sanitizeText(designation, 100),
      requestedFactoryName: sanitizeText(factoryName, 160),
      assignedFactoryIds: [],
      passwordHash: hash,
      salt,
      hashAlgorithm: algorithm,
      status: 'Pending',
      emailVerified: false,
      approvalStatus: 'Pending',
      twoFactorEnabled: false,
      twoFactorMethod: 'none',
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: new Date().toISOString(),
    };

    serverUsers.push(newUser);
    saveUsersToDisk(serverUsers);

    recordLoginHistory({
      userId: newUser.id,
      username: newUser.username,
      email: newUser.email,
      role: newUser.role,
      loginType: 'register',
      status: 'otp_pending',
      reason: `Registered (${registrationId}), awaiting EmailJS OTP verification`,
      ip,
      userAgent,
    });

    const preAuthToken = createPreAuthToken({
      userId: newUser.id,
      purpose: 'email_verify',
      ip,
    });

    // Generate hashed 6-digit OTP and send via EmailJS
    const otp = createHashedOtp({
      email: newUser.email,
      purpose: 'email_verify',
      userId: newUser.id,
      ip,
    });

    const mailResult = await sendOtpEmail({
      to: newUser.email,
      recipientName: newUser.fullName,
      code: otp.code,
      purpose: 'email_verify',
      factoryName: APP_NAME,
    });

    return res.status(201).json({
      success: true,
      registrationId,
      requiresEmailVerification: true,
      approvalRequired: true,
      preAuthToken,
      maskedEmail: maskEmail(newUser.email),
      expiresInSeconds: otp.expiresInSeconds,
      otpSent: mailResult.sent,
      emailConfigured: mailResult.emailConfigured,
      emailService: mailResult.provider,
      smtpConfigured: mailResult.smtpConfigured,
      message: mailResult.sent
        ? `Account created! A 6-digit verification code (valid for 15 minutes) has been sent to ${maskEmail(newUser.email)}. After verifying your email, your account will remain Pending Super Admin Approval.`
        : mailResult.error ||
          'Account created, but EmailJS is not configured yet. Please set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY in environment variables.',
    });
  } catch (err: any) {
    console.error('Register error:', err);
    return res.status(500).json({ success: false, error: 'Registration failed. Please try again.' });
  }
});

// -------------------------------------------------------------
// API: STANDARD USER LOGIN (With Lockout, Email Verify & Admin 2FA Gate)
// -------------------------------------------------------------
app.post('/api/auth/login', async (req, res) => {
  try {
    const { usernameOrEmail, password } = req.body || {};
    const ip = getClientIp(req);
    const userAgent = getUserAgent(req);
    const cleanInput = String(usernameOrEmail || '').toLowerCase().trim();
    const identifier = `${ip}_${cleanInput}`;

    const rateCheck = checkRateLimit(identifier);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        success: false,
        error: `Too many failed attempts. Please try again in ${rateCheck.remainingLockoutSeconds} seconds.`,
        remainingSeconds: rateCheck.remainingLockoutSeconds,
      });
    }

    if (!cleanInput || typeof password !== 'string' || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please enter both username/email and password.',
      });
    }

    const user = serverUsers.find(
      (u) => u.username.toLowerCase() === cleanInput || u.email.toLowerCase() === cleanInput
    );

    if (!user) {
      handleUserFailedLogin(undefined, identifier, cleanInput, 'standard', ip, userAgent, 'User not found');
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials. Please verify username/email and password.',
      });
    }

    const accountLockRemaining = getUserLockoutRemaining(user);
    if (accountLockRemaining > 0) {
      recordLoginHistory({
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        loginType: 'standard',
        status: 'locked',
        reason: 'Account temporarily locked',
        ip,
        userAgent,
      });
      return res.status(429).json({
        success: false,
        error: `Account temporarily locked due to repeated failed attempts. Try again in ${accountLockRemaining} seconds.`,
        remainingSeconds: accountLockRemaining,
      });
    }

    if (user.status === 'Suspended' || user.status === 'Inactive') {
      createSecurityAlert({
        severity: 'warning',
        type: 'suspended_login_attempt',
        title: `${user.status} Account Login Attempt`,
        message: `${user.status} user "${user.username}" attempted to sign in.`,
        targetUsername: user.username,
        ip,
      });
      recordLoginHistory({
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        loginType: 'standard',
        status: 'blocked',
        reason: `Account ${user.status.toLowerCase()}`,
        ip,
        userAgent,
      });
      return res.status(403).json({
        success: false,
        error: `This account is currently ${user.status.toLowerCase()}. Please contact a Super Admin.`,
      });
    }

    const check = verifyPassword(password, user.passwordHash, user.salt, user.hashAlgorithm);
    if (!check.valid) {
      handleUserFailedLogin(user, identifier, cleanInput, 'standard', ip, userAgent, 'Incorrect password');
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials. Please verify username/email and password.',
      });
    }

    // Upgrade legacy PBKDF2 hash transparently to scrypt
    if (check.needsUpgrade) {
      const upgraded = hashPassword(password);
      user.passwordHash = upgraded.hash;
      user.salt = upgraded.salt;
      user.hashAlgorithm = upgraded.algorithm;
      saveUsersToDisk(serverUsers);
    }

    resetRateLimit(identifier);
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    saveUsersToDisk(serverUsers);

    // Block login until Registration Email Verification is completed
    if (!user.emailVerified) {
      const preAuthToken = createPreAuthToken({ userId: user.id, purpose: 'email_verify', ip });
      let otpSent = false;
      let expiresInSeconds = 900;
      const emailConfigured = isEmailServiceConfigured();
      const emailService = getActiveEmailProvider();

      if (emailConfigured) {
        const sendLimit = checkOtpSendRateLimit(`${user.email.toLowerCase()}:email_verify`);
        if (sendLimit.allowed) {
          const otp = createHashedOtp({
            email: user.email,
            purpose: 'email_verify',
            userId: user.id,
            ip,
          });
          expiresInSeconds = otp.expiresInSeconds;
          const mail = await sendOtpEmail({
            to: user.email,
            recipientName: user.fullName,
            code: otp.code,
            purpose: 'email_verify',
            factoryName: APP_NAME,
          });
          otpSent = mail.sent;
        }
      }

      recordLoginHistory({
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        loginType: 'standard',
        status: 'otp_pending',
        reason: 'Registration email not yet verified',
        ip,
        userAgent,
      });

      return res.status(403).json({
        success: false,
        requiresEmailVerification: true,
        preAuthToken,
        maskedEmail: maskEmail(user.email),
        expiresInSeconds,
        otpSent,
        emailConfigured,
        emailService,
        smtpConfigured: emailConfigured,
        error: otpSent
          ? `Your email is not verified yet. A new 6-digit verification code has been sent to ${maskEmail(user.email)}.`
          : 'Your email is not verified yet. Please verify your registration email code first.',
      });
    }

    // Block login if explicitly rejected by Super Admin
    if (user.approvalStatus === 'Rejected' || user.status === 'Rejected') {
      recordLoginHistory({
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        loginType: 'standard',
        status: 'blocked',
        reason: 'Registration request rejected',
        ip,
        userAgent,
      });
      return res.status(403).json({
        success: false,
        error: user.rejectionReason
          ? `Your registration request was rejected: ${user.rejectionReason}`
          : 'Your registration request was rejected by a Super Admin. Please contact administration.',
      });
    }

    // Block login until Super Admin approves the email-verified registration request
    if (user.approvalStatus === 'Pending' || user.status === 'Pending') {
      recordLoginHistory({
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        loginType: 'standard',
        status: 'blocked',
        reason: 'Pending Super Admin approval',
        ip,
        userAgent,
      });
      return res.status(403).json({
        success: false,
        approvalPending: true,
        error:
          'Your email is verified, and your account is currently Pending Super Admin Approval. You will be able to sign in once a Super Admin approves your registration.',
      });
    }

    // Send 6-digit Login OTP via EmailJS before issuing session cookie
    if (!isEmailServiceConfigured()) {
      return res.status(503).json({
        success: false,
        emailConfigured: false,
        emailService: 'none',
        smtpConfigured: false,
        error:
          'EmailJS is not configured yet. Please set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY in server environment variables to send login OTP codes.',
      });
    }

    const sendLimit = checkOtpSendRateLimit(`${user.email.toLowerCase()}:login_verify`);
    if (!sendLimit.allowed) {
      return res.status(429).json({
        success: false,
        retryAfterSeconds: sendLimit.retryAfterSeconds,
        error: sendLimit.error,
      });
    }

    const loginPreAuthToken = createPreAuthToken({
      userId: user.id,
      purpose: 'login_verify',
      ip,
    });
    const loginOtp = createHashedOtp({
      email: user.email,
      purpose: 'login_verify',
      userId: user.id,
      ip,
    });
    const loginMail = await sendOtpEmail({
      to: user.email,
      recipientName: user.fullName,
      code: loginOtp.code,
      purpose: 'login_verify',
      factoryName: APP_NAME,
    });

    if (!loginMail.sent) {
      consumePreAuthToken(loginPreAuthToken);
      return res.status(503).json({
        success: false,
        emailConfigured: loginMail.emailConfigured,
        emailService: loginMail.provider,
        smtpConfigured: loginMail.smtpConfigured,
        error: loginMail.error || 'Failed to send login verification code via EmailJS.',
      });
    }

    recordLoginHistory({
      userId: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      loginType: isSuperAdminRole(user.role) ? 'admin' : 'standard',
      status: 'otp_pending',
      reason: `Login OTP sent via ${loginMail.provider}`,
      ip,
      userAgent,
    });

    return res.json({
      success: false,
      requiresLoginOtp: true,
      preAuthToken: loginPreAuthToken,
      maskedEmail: maskEmail(user.email),
      expiresInSeconds: loginOtp.expiresInSeconds,
      otpSent: true,
      emailConfigured: true,
      emailService: loginMail.provider,
      smtpConfigured: true,
      message: `A 6-digit login verification code has been sent to ${maskEmail(user.email)}. Enter the code to sign in.`,
    });
  } catch (err: any) {
    console.error('Login error:', err);
    return res.status(500).json({ success: false, error: 'Authentication error. Please try again.' });
  }
});

// -------------------------------------------------------------
// API: DEDICATED SECURE ADMIN LOGIN (Strictly Admin Only + 2FA)
// -------------------------------------------------------------
app.post('/api/auth/admin-login', async (req, res) => {
  try {
    const { usernameOrEmail, password } = req.body || {};
    const ip = getClientIp(req);
    const userAgent = getUserAgent(req);
    const cleanInput = String(usernameOrEmail || '').toLowerCase().trim();
    const identifier = `${ip}_admin_${cleanInput}`;

    const rateCheck = checkRateLimit(identifier);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        success: false,
        error: `Admin login temporarily locked. Try again in ${rateCheck.remainingLockoutSeconds} seconds.`,
        remainingSeconds: rateCheck.remainingLockoutSeconds,
      });
    }

    if (!cleanInput || typeof password !== 'string' || !password) {
      return res.status(400).json({
        success: false,
        error: 'Please enter administrator username/email and password.',
      });
    }

    const user = serverUsers.find(
      (u) => u.username.toLowerCase() === cleanInput || u.email.toLowerCase() === cleanInput
    );

    if (!user) {
      handleUserFailedLogin(undefined, identifier, cleanInput, 'admin', ip, userAgent, 'Unknown admin account');
      const alert = createSecurityAlert({
        severity: 'critical',
        type: 'unauthorized_admin_attempt',
        title: 'Failed Admin Portal Sign-In Attempt',
        message: `Unrecognized account "${cleanInput}" attempted to access the Admin Portal.`,
        targetUsername: cleanInput,
        ip,
      });
      sendSecurityAlertEmail({ toEmails: getAdminEmails(), alert, factoryName: APP_NAME }).catch(() => {});
      return res.status(401).json({
        success: false,
        error: 'Invalid administrator credentials.',
      });
    }

    const lockRemaining = getUserLockoutRemaining(user);
    if (lockRemaining > 0) {
      recordLoginHistory({
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        loginType: 'admin',
        status: 'locked',
        reason: 'Admin account locked',
        ip,
        userAgent,
      });
      return res.status(429).json({
        success: false,
        error: `Account temporarily locked. Try again in ${lockRemaining} seconds.`,
        remainingSeconds: lockRemaining,
      });
    }

    // Strictly block non-Super Admin roles & fire Critical Security Alert
    if (!isSuperAdminRole(user.role)) {
      const alert = createSecurityAlert({
        severity: 'critical',
        type: 'unauthorized_admin_attempt',
        title: 'Unauthorized Admin Login Attempt Blocked',
        message: `Non-admin user "${user.username}" (${user.role}) attempted to sign in via the restricted Admin Portal.`,
        targetUsername: user.username,
        ip,
      });
      sendSecurityAlertEmail({ toEmails: getAdminEmails(), alert, factoryName: APP_NAME }).catch(() => {});
      recordLoginHistory({
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        loginType: 'admin',
        status: 'blocked',
        reason: 'Non-admin role blocked from Admin Portal',
        ip,
        userAgent,
      });
      return res.status(403).json({
        success: false,
        error: 'Access denied. Only authorized administrators can sign in to the Admin Portal.',
      });
    }

    if (user.status === 'Suspended') {
      return res.status(403).json({
        success: false,
        error: 'This administrator account is suspended.',
      });
    }

    const check = verifyPassword(password, user.passwordHash, user.salt, user.hashAlgorithm);
    if (!check.valid) {
      handleUserFailedLogin(user, identifier, cleanInput, 'admin', ip, userAgent, 'Wrong admin password');
      const alert = createSecurityAlert({
        severity: 'critical',
        type: 'unauthorized_admin_attempt',
        title: 'Incorrect Admin Password Attempt',
        message: `Failed password attempt on administrator account "${user.username}".`,
        targetUsername: user.username,
        ip,
      });
      sendSecurityAlertEmail({ toEmails: getAdminEmails(), alert, factoryName: APP_NAME }).catch(() => {});
      return res.status(401).json({
        success: false,
        error: 'Invalid administrator credentials.',
      });
    }

    if (check.needsUpgrade) {
      const upgraded = hashPassword(password);
      user.passwordHash = upgraded.hash;
      user.salt = upgraded.salt;
      user.hashAlgorithm = upgraded.algorithm;
      saveUsersToDisk(serverUsers);
    }

    resetRateLimit(identifier);
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    saveUsersToDisk(serverUsers);

    if (!user.emailVerified || user.status === 'Pending') {
      const preAuthToken = createPreAuthToken({ userId: user.id, purpose: 'email_verify', ip });
      return res.status(403).json({
        success: false,
        requiresEmailVerification: true,
        preAuthToken,
        maskedEmail: maskEmail(user.email),
        emailConfigured: isEmailServiceConfigured(),
        emailService: getActiveEmailProvider(),
        smtpConfigured: isSmtpConfigured(),
        error: 'Your email is not verified yet. Please verify your registration email code first.',
      });
    }

    if (!isEmailServiceConfigured()) {
      return res.status(503).json({
        success: false,
        emailConfigured: false,
        emailService: 'none',
        smtpConfigured: false,
        error:
          'EmailJS is not configured yet. Please set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY in server environment variables.',
      });
    }

    const adminSendLimit = checkOtpSendRateLimit(`${user.email.toLowerCase()}:login_verify`);
    if (!adminSendLimit.allowed) {
      return res.status(429).json({
        success: false,
        retryAfterSeconds: adminSendLimit.retryAfterSeconds,
        error: adminSendLimit.error,
      });
    }

    const adminPreAuthToken = createPreAuthToken({
      userId: user.id,
      purpose: 'login_verify',
      ip,
    });
    const adminOtp = createHashedOtp({
      email: user.email,
      purpose: 'login_verify',
      userId: user.id,
      ip,
    });
    const adminMail = await sendOtpEmail({
      to: user.email,
      recipientName: user.fullName,
      code: adminOtp.code,
      purpose: 'login_verify',
      factoryName: APP_NAME,
    });

    if (!adminMail.sent) {
      consumePreAuthToken(adminPreAuthToken);
      return res.status(503).json({
        success: false,
        emailConfigured: adminMail.emailConfigured,
        emailService: adminMail.provider,
        smtpConfigured: adminMail.smtpConfigured,
        error: adminMail.error || 'Failed to send login verification code via EmailJS.',
      });
    }

    return res.json({
      success: false,
      requiresLoginOtp: true,
      preAuthToken: adminPreAuthToken,
      maskedEmail: maskEmail(user.email),
      expiresInSeconds: adminOtp.expiresInSeconds,
      otpSent: true,
      emailConfigured: true,
      emailService: adminMail.provider,
      smtpConfigured: true,
      message: `A 6-digit login verification code has been sent to ${maskEmail(user.email)}.`,
    });
  } catch (err: any) {
    console.error('Admin login error:', err);
    return res.status(500).json({ success: false, error: 'Admin login failed.' });
  }
});

// -------------------------------------------------------------
// API: EMAIL OTP VERIFICATION & RESEND
// -------------------------------------------------------------
app.post('/api/auth/verify-email-otp', (req, res) => {
  try {
    const { preAuthToken, code } = req.body || {};
    const ip = getClientIp(req);
    const userAgent = getUserAgent(req);

    const record = getPreAuthRecord(preAuthToken, 'email_verify');
    if (!record) {
      return res.status(401).json({
        success: false,
        error: 'Verification session expired. Please sign in again.',
      });
    }

    const user = serverUsers.find((u) => u.id === record.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }

    const result = verifyHashedOtp({
      email: user.email,
      purpose: 'email_verify',
      code: String(code || ''),
    });

    if (!result.valid) {
      if (result.maxAttemptsReached) {
        createSecurityAlert({
          severity: 'warning',
          type: 'repeated_otp_failure',
          title: 'Repeated Invalid Email OTP Attempts',
          message: `Account "${user.username}" exceeded maximum OTP verification attempts.`,
          targetUsername: user.username,
          ip,
        });
      }
      return res.status(400).json({
        success: false,
        expired: !!result.expired,
        maxAttemptsReached: !!result.maxAttemptsReached,
        error: result.error || 'Invalid verification code.',
      });
    }

    user.emailVerified = true;
    user.emailVerifiedAt = new Date().toISOString();

    if (user.approvalStatus === 'Rejected') {
      saveUsersToDisk(serverUsers);
      consumePreAuthToken(preAuthToken);
      return res.status(403).json({
        success: false,
        error: user.rejectionReason
          ? `Your account request was rejected: ${user.rejectionReason}`
          : 'Your account request was rejected by a Super Admin.',
      });
    }

    // Keep newly verified self-registered accounts in Pending Super Admin Approval status
    if (user.approvalStatus !== 'Approved') {
      user.approvalStatus = 'Pending';
      user.status = 'Pending';
      saveUsersToDisk(serverUsers);
      consumePreAuthToken(preAuthToken);

      recordSecurityLog({
        actorId: user.id,
        actorUsername: user.username,
        actorRole: user.role,
        action: 'email_verified_pending_approval',
        targetUserId: user.id,
        targetUsername: user.username,
        details: 'User verified registration email with 6-digit OTP; account awaits Super Admin approval.',
        ip,
      });

      return res.json({
        success: true,
        approvalPending: true,
        registrationId: user.registrationId,
        message:
          'Email verified successfully! Your registration request is now Pending Super Admin Approval. You will be able to sign in once approved by a Super Admin.',
      });
    }

    saveUsersToDisk(serverUsers);
    consumePreAuthToken(preAuthToken);

    recordSecurityLog({
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      action: 'email_verified_approved_login',
      targetUserId: user.id,
      targetUsername: user.username,
      details: 'Approved user verified email with 6-digit OTP and signed in.',
      ip,
    });

    return issueFullSession(req, res, user, isSuperAdminRole(user.role) ? 'admin' : 'standard');
  } catch (err: any) {
    console.error('Verify email OTP error:', err);
    return res.status(500).json({ success: false, error: 'Verification failed.' });
  }
});

app.post('/api/auth/resend-email-otp', async (req, res) => {
  try {
    const { preAuthToken } = req.body || {};
    const ip = getClientIp(req);

    const record = getPreAuthRecord(preAuthToken, 'email_verify');
    if (!record) {
      return res.status(401).json({
        success: false,
        error: 'Verification session expired. Please sign in again.',
      });
    }

    const user = serverUsers.find((u) => u.id === record.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }

    const sendLimit = checkOtpSendRateLimit(`${user.email.toLowerCase()}:email_verify`);
    if (!sendLimit.allowed) {
      return res.status(429).json({
        success: false,
        retryAfterSeconds: sendLimit.retryAfterSeconds,
        error: sendLimit.error,
      });
    }

    const otp = createHashedOtp({ email: user.email, purpose: 'email_verify', userId: user.id, ip });
    const mail = await sendOtpEmail({
      to: user.email,
      recipientName: user.fullName,
      code: otp.code,
      purpose: 'email_verify',
      factoryName: APP_NAME,
    });

    if (!mail.sent) {
      return res.status(503).json({
        success: false,
        emailConfigured: mail.emailConfigured,
        emailService: mail.provider,
        smtpConfigured: mail.smtpConfigured,
        error: mail.error || 'Could not send verification email via EmailJS.',
      });
    }

    return res.json({
      success: true,
      expiresInSeconds: otp.expiresInSeconds,
      maskedEmail: maskEmail(user.email),
      emailConfigured: true,
      emailService: mail.provider,
      message: `A new 6-digit verification code has been sent to ${maskEmail(user.email)}.`,
    });
  } catch (err: any) {
    console.error('Resend OTP error:', err);
    return res.status(500).json({ success: false, error: 'Failed to resend code.' });
  }
});

// -------------------------------------------------------------
// API: LOGIN EMAIL OTP VERIFICATION & RESEND (EmailJS)
// -------------------------------------------------------------
app.post('/api/auth/verify-login-otp', (req, res) => {
  try {
    const { preAuthToken, code } = req.body || {};
    const ip = getClientIp(req);

    const record = getPreAuthRecord(preAuthToken, 'login_verify');
    if (!record) {
      return res.status(401).json({
        success: false,
        error: 'Login verification session expired. Please sign in again.',
      });
    }

    const user = serverUsers.find((u) => u.id === record.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }

    if (user.status === 'Suspended' || user.status === 'Inactive' || user.approvalStatus === 'Rejected') {
      consumePreAuthToken(preAuthToken);
      return res.status(403).json({
        success: false,
        error: 'This account is no longer active. Please contact the Primary Super Admin.',
      });
    }

    const result = verifyHashedOtp({
      email: user.email,
      purpose: 'login_verify',
      code: String(code || ''),
    });

    if (!result.valid) {
      if (result.maxAttemptsReached) {
        createSecurityAlert({
          severity: 'warning',
          type: 'repeated_otp_failure',
          title: 'Repeated Invalid Login OTP Attempts',
          message: `Account "${user.username}" exceeded maximum login OTP verification attempts.`,
          targetUsername: user.username,
          ip,
        });
      }
      return res.status(400).json({
        success: false,
        expired: !!result.expired,
        maxAttemptsReached: !!result.maxAttemptsReached,
        error: result.error || 'Invalid or expired login verification code.',
      });
    }

    consumePreAuthToken(preAuthToken);

    recordSecurityLog({
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      action: 'login_otp_verified',
      targetUserId: user.id,
      targetUsername: user.username,
      details: 'User verified login with 6-digit EmailJS OTP.',
      ip,
    });

    return issueFullSession(req, res, user, isSuperAdminRole(user.role) ? 'admin' : 'standard');
  } catch (err: any) {
    console.error('Verify login OTP error:', err);
    return res.status(500).json({ success: false, error: 'Login verification failed.' });
  }
});

app.post('/api/auth/resend-login-otp', async (req, res) => {
  try {
    const { preAuthToken } = req.body || {};
    const ip = getClientIp(req);

    const record = getPreAuthRecord(preAuthToken, 'login_verify');
    if (!record) {
      return res.status(401).json({
        success: false,
        error: 'Login verification session expired. Please sign in again.',
      });
    }

    const user = serverUsers.find((u) => u.id === record.userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }

    const sendLimit = checkOtpSendRateLimit(`${user.email.toLowerCase()}:login_verify`);
    if (!sendLimit.allowed) {
      return res.status(429).json({
        success: false,
        retryAfterSeconds: sendLimit.retryAfterSeconds,
        error: sendLimit.error,
      });
    }

    const otp = createHashedOtp({ email: user.email, purpose: 'login_verify', userId: user.id, ip });
    const mail = await sendOtpEmail({
      to: user.email,
      recipientName: user.fullName,
      code: otp.code,
      purpose: 'login_verify',
      factoryName: APP_NAME,
    });

    if (!mail.sent) {
      return res.status(503).json({
        success: false,
        emailConfigured: mail.emailConfigured,
        emailService: mail.provider,
        smtpConfigured: mail.smtpConfigured,
        error: mail.error || 'Could not resend login verification code via EmailJS.',
      });
    }

    return res.json({
      success: true,
      expiresInSeconds: otp.expiresInSeconds,
      maskedEmail: maskEmail(user.email),
      emailConfigured: true,
      emailService: mail.provider,
      message: `A new 6-digit login verification code has been sent to ${maskEmail(user.email)}.`,
    });
  } catch (err: any) {
    console.error('Resend login OTP error:', err);
    return res.status(500).json({ success: false, error: 'Failed to resend login code.' });
  }
});

// -------------------------------------------------------------
// API: 2FA / TOTP ENDPOINTS (Disabled per simplified auth policy)
// -------------------------------------------------------------
const twoFactorDisabledHandler = (_req: express.Request, res: express.Response) => {
  return res.status(410).json({
    success: false,
    error: 'Two-factor authentication is disabled on this system.',
  });
};

app.post('/api/auth/2fa/setup/init', twoFactorDisabledHandler);
app.post('/api/auth/2fa/setup/confirm', twoFactorDisabledHandler);
app.post('/api/auth/2fa/setup/email', twoFactorDisabledHandler);
app.post('/api/auth/2fa/verify', twoFactorDisabledHandler);
app.post('/api/auth/2fa/resend-email', twoFactorDisabledHandler);

// -------------------------------------------------------------
// API: PASSWORD RESET VIA EMAIL OTP
// -------------------------------------------------------------
app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const { email } = req.body || {};
    const ip = getClientIp(req);
    const cleanEmail = String(email || '').toLowerCase().trim();

    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    }

    if (!isEmailServiceConfigured()) {
      return res.status(503).json({
        success: false,
        emailConfigured: false,
        emailService: 'none',
        smtpConfigured: false,
        error:
          'EmailJS is not configured yet. Please set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY in environment variables.',
      });
    }

    const sendLimit = checkOtpSendRateLimit(`${cleanEmail}:password_reset`);
    if (!sendLimit.allowed) {
      return res.status(429).json({
        success: false,
        retryAfterSeconds: sendLimit.retryAfterSeconds,
        error: sendLimit.error,
      });
    }

    const user = serverUsers.find((u) => u.email.toLowerCase() === cleanEmail);
    if (user && user.status !== 'Suspended') {
      const otp = createHashedOtp({
        email: user.email,
        purpose: 'password_reset',
        userId: user.id,
        ip,
      });
      await sendOtpEmail({
        to: user.email,
        recipientName: user.fullName,
        code: otp.code,
        purpose: 'password_reset',
        factoryName: APP_NAME,
      });
    }

    // Generic response to avoid revealing whether an email exists
    return res.json({
      success: true,
      smtpConfigured: true,
      maskedEmail: maskEmail(cleanEmail),
      message: 'If an active account matches that email, a 6-digit password reset code has been sent.',
    });
  } catch (err: any) {
    console.error('Forgot password error:', err);
    return res.status(500).json({ success: false, error: 'Could not process password reset request.' });
  }
});

app.post('/api/auth/reset-password-otp', (req, res) => {
  try {
    const { email, code, newPassword } = req.body || {};
    const ip = getClientIp(req);
    const userAgent = getUserAgent(req);
    const cleanEmail = String(email || '').toLowerCase().trim();

    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Valid email is required.' });
    }
    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      return res.status(400).json({ success: false, error: strength.error });
    }

    const verify = verifyHashedOtp({
      email: cleanEmail,
      purpose: 'password_reset',
      code: String(code || ''),
    });

    if (!verify.valid) {
      return res.status(400).json({
        success: false,
        expired: !!verify.expired,
        error: verify.error || 'Invalid or expired reset code.',
      });
    }

    const user = serverUsers.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user) {
      return res.status(400).json({ success: false, error: 'Account not found.' });
    }

    const { hash, salt, algorithm } = hashPassword(newPassword);
    user.passwordHash = hash;
    user.salt = salt;
    user.hashAlgorithm = algorithm;
    user.emailVerified = true;
    user.emailVerifiedAt = user.emailVerifiedAt || new Date().toISOString();
    if (user.status === 'Pending') {
      user.status = 'Active';
    }
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    saveUsersToDisk(serverUsers);

    // Revoke all existing sessions for safety
    revokeAllSessionsForUser(user.id);

    recordLoginHistory({
      userId: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      loginType: 'reset',
      status: 'success',
      reason: 'Password reset via email OTP',
      ip,
      userAgent,
    });

    createSecurityAlert({
      severity: 'info',
      type: 'password_reset',
      title: 'Password Reset Completed',
      message: `Password for "${user.username}" was reset using email OTP verification.`,
      targetUsername: user.username,
      ip,
    });

    return res.json({
      success: true,
      message: 'Password updated successfully! All previous sessions have been signed out. Please log in with your new password.',
    });
  } catch (err: any) {
    console.error('Reset password OTP error:', err);
    return res.status(500).json({ success: false, error: 'Failed to reset password.' });
  }
});

// -------------------------------------------------------------
// LEGACY DEMO ENDPOINTS (Disabled securely - never leak passwords)
// -------------------------------------------------------------
app.get('/api/auth/demo-status', (req, res) => {
  res.json({
    success: true,
    demoModeEnabled: false,
    accounts: [],
  });
});

app.get('/api/auth/demo-credentials', (req, res) => {
  res.status(410).json({
    success: false,
    error: 'Demo credential auto-fill has been permanently disabled for security.',
  });
});

app.post('/api/auth/demo-mode', requireAdmin, (req, res) => {
  serverSettings.demoModeEnabled = false;
  saveSettingsToDisk(serverSettings);
  res.json({
    success: true,
    demoModeEnabled: false,
    message: 'Production credential security is enforced.',
  });
});

// -------------------------------------------------------------
// API: VERIFY SHARED ACCESS LINK (Restricted Token & Passcode)
// -------------------------------------------------------------
app.post('/api/auth/verify-share', (req, res) => {
  try {
    const { token, password } = req.body || {};
    const ip = getClientIp(req);
    const userAgent = getUserAgent(req);

    if (!token) {
      return res.status(400).json({ success: false, error: 'Share token is required' });
    }

    const share = serverShares.find((s) => s.token === token);
    if (!share) {
      return res.status(404).json({ success: false, error: 'Invalid or expired share link.' });
    }

    if (share.status === 'Revoked') {
      return res.status(403).json({
        success: false,
        error: 'This invitation link has been revoked by factory administration.',
      });
    }

    if (share.expiresAt && new Date(share.expiresAt).getTime() < Date.now()) {
      share.status = 'Expired';
      saveSharesToDisk(serverShares);
      return res.status(410).json({
        success: false,
        error: 'This share link has expired. Please contact factory administration for a new link.',
      });
    }

    if (share.maxUses && share.useCount >= share.maxUses) {
      return res.status(403).json({
        success: false,
        error: 'Maximum access limit reached for this invitation link.',
      });
    }

    if (share.isPasswordProtected) {
      if (!password) {
        return res.status(401).json({
          success: false,
          requiresPassword: true,
          linkName: share.name,
          assignedRole: share.assignedRole,
          error: 'This restricted link is password-protected. Please enter the invitation passcode.',
        });
      }

      const identifier = `${ip}_share_${token}`;
      const rateCheck = checkRateLimit(identifier);
      if (!rateCheck.allowed) {
        return res.status(429).json({
          success: false,
          error: `Too many incorrect attempts. Please try again in ${rateCheck.remainingLockoutSeconds} seconds.`,
        });
      }

      const check =
        share.passwordHash && share.salt
          ? verifyPassword(password, share.passwordHash, share.salt, share.hashAlgorithm)
          : { valid: false, needsUpgrade: false };

      if (!check.valid) {
        recordFailedRateLimit(identifier);
        recordLoginHistory({
          username: `share:${share.name}`,
          role: share.assignedRole,
          loginType: 'share',
          status: 'failed',
          reason: 'Incorrect share passcode',
          ip,
          userAgent,
        });
        return res.status(401).json({
          success: false,
          requiresPassword: true,
          error: 'Incorrect passcode for this shared access link.',
        });
      }
      resetRateLimit(identifier);
    }

    share.useCount = (share.useCount || 0) + 1;
    share.lastAccessedAt = new Date().toISOString();
    saveSharesToDisk(serverShares);

    // Guest shares never grant Admin role via share links
    const effectiveGuestRole = share.assignedRole === 'Admin' ? 'Viewer' : share.assignedRole;

    const guestRecord: StoredUserRecord = {
      id: `guest-${share.id}`,
      username: `guest.${effectiveGuestRole.toLowerCase()}`,
      email: 'delegation.access@totalqms.local',
      fullName: `${share.name} (${effectiveGuestRole})`,
      role: effectiveGuestRole,
      department: 'Authorized Delegation Access',
      passwordHash: '',
      salt: '',
      status: 'Active',
      emailVerified: true,
      approvalStatus: 'Approved',
      createdAt: new Date().toISOString(),
    };

    const { token: sesToken, session, ttlMs } = createSession({
      user: guestRecord,
      ip,
      isGuestShare: true,
    });
    setSessionCookie(req, res, sesToken, ttlMs);

    recordLoginHistory({
      userId: guestRecord.id,
      username: guestRecord.username,
      role: guestRecord.role,
      loginType: 'share',
      status: 'success',
      reason: `Shared link: ${share.name}`,
      ip,
      userAgent,
    });

    return res.json({
      success: true,
      user: session.user,
      isGuestShare: true,
      expiresAt: new Date(session.expiresAt).toISOString(),
      shareInfo: {
        name: share.name,
        role: effectiveGuestRole,
      },
    });
  } catch (err: any) {
    console.error('Share verification error:', err);
    return res.status(500).json({ success: false, error: 'Share verification failed.' });
  }
});

app.get('/api/auth/me', (req, res) => {
  const session = getSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  if (!session.isGuestShare) {
    const user = serverUsers.find((u) => u.id === session.user.id);
    if (
      !user ||
      user.status !== 'Active' ||
      !user.emailVerified ||
      (user.approvalStatus && user.approvalStatus !== 'Approved')
    ) {
      revokeSessionFromRequest(req);
      clearSessionCookie(req, res);
      return res.status(401).json({ success: false, error: 'Session no longer valid' });
    }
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

  res.json({
    success: true,
    user: session.user,
    isGuestShare: !!session.isGuestShare,
    expiresAt: new Date(session.expiresAt).toISOString(),
  });
});

app.post('/api/auth/logout', (req, res) => {
  const session = getSessionFromRequest(req);
  revokeSessionFromRequest(req);
  clearSessionCookie(req, res);
  if (session) {
    recordSecurityLog({
      actorId: session.user.id,
      actorUsername: session.user.username,
      actorRole: session.user.role,
      action: 'logout',
      details: 'User logged out and session was invalidated.',
      ip: getClientIp(req),
    });
  }
  res.json({ success: true, message: 'Logged out successfully' });
});

// -------------------------------------------------------------
// API: USER MANAGEMENT & EMAIL VERIFICATION CONTROL (ADMIN ONLY)
// -------------------------------------------------------------
app.get('/api/users', requireAdmin, (req, res) => {
  // Never expose passwordHash, salt, totpSecretEnc, or OTP codes
  const sanitized = serverUsers.map((u) => sanitizeUserForClient(u));
  res.json({ success: true, users: sanitized });
});

app.post('/api/users', requireAdmin, (req, res) => {
  try {
    const actor = (req as any).authSession as SessionRecord;
    const { username, email, fullName, role, department, password, requireVerification } = req.body || {};
    if (!username || !email || !fullName || !role || !password) {
      return res.status(400).json({ success: false, error: 'Missing required user fields' });
    }

    const cleanUsername = String(username).toLowerCase().trim();
    const cleanEmail = String(email).toLowerCase().trim();

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      return res.status(400).json({ success: false, error: 'Invalid username format.' });
    }
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Invalid email address.' });
    }
    const strength = validatePasswordStrength(password);
    if (!strength.valid) {
      return res.status(400).json({ success: false, error: strength.error });
    }

    if (isReservedAdminRoleName(String(role))) {
      return res.status(403).json({
        success: false,
        error: 'Only one Primary Super Admin is permitted. Assign Manager, Executive / Officer, or Top Management instead.',
      });
    }
    const matchedRole = findRoleByName(String(role));
    if (!matchedRole) {
      return res.status(400).json({ success: false, error: 'Invalid role selected.' });
    }
    const finalRole = matchedRole.name;

    if (serverUsers.some((u) => u.username.toLowerCase() === cleanUsername)) {
      return res.status(400).json({ success: false, error: 'Username already in use' });
    }
    if (serverUsers.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Email address already registered' });
    }

    const { hash, salt, algorithm } = hashPassword(password);
    const shouldVerify = requireVerification !== false;
    const regIds = new Set(serverUsers.map((u) => u.registrationId || u.id));
    const registrationId = generateRegistrationId(regIds);
    const now = new Date().toISOString();

    const newUser: StoredUserRecord = {
      id: 'usr-' + crypto.randomBytes(6).toString('hex'),
      registrationId,
      username: cleanUsername,
      email: cleanEmail,
      fullName: String(fullName).trim(),
      role: finalRole,
      department: String(department || 'Factory Operations').trim(),
      designation: sanitizeText(req.body?.designation, 100),
      requestedFactoryName: sanitizeText(req.body?.factoryName, 160),
      assignedFactoryIds: Array.isArray(req.body?.assignedFactoryIds)
        ? req.body.assignedFactoryIds.filter((id: unknown): id is string => typeof id === 'string')
        : [],
      passwordHash: hash,
      salt,
      hashAlgorithm: algorithm,
      status: shouldVerify ? 'Pending' : 'Active',
      emailVerified: !shouldVerify,
      emailVerifiedAt: !shouldVerify ? now : undefined,
      approvalStatus: 'Approved',
      approvedBy: actor.user.fullName || actor.user.username,
      approvedAt: now,
      twoFactorEnabled: false,
      twoFactorMethod: 'none',
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: now,
    };

    serverUsers.push(newUser);
    saveUsersToDisk(serverUsers);
    enqueueUserForSheetsSync({
      user: newUser,
      action: 'approved',
      factoryName: resolveFactoryNameForUser(newUser),
    });

    recordSecurityLog({
      actorId: actor.user.id,
      actorUsername: actor.user.username,
      actorRole: actor.user.role,
      action: 'user_created',
      targetUserId: newUser.id,
      targetUsername: newUser.username,
      details: `Created user with role ${newUser.role} (verification: ${shouldVerify ? 'Pending' : 'Verified'})`,
      ip: getClientIp(req),
    });

    return res.json({
      success: true,
      message: 'User created successfully',
      user: sanitizeUserForClient(newUser),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to create user.' });
  }
});

app.post('/api/users/reset-password', requireAdmin, (req, res) => {
  try {
    const actor = (req as any).authSession as SessionRecord;
    const { userId, newPassword } = req.body || {};
    const strength = validatePasswordStrength(newPassword);
    if (!userId || !strength.valid) {
      return res.status(400).json({
        success: false,
        error: strength.error || 'Valid password is required.',
      });
    }

    const user = serverUsers.find((u) => u.id === userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const { hash, salt, algorithm } = hashPassword(newPassword);
    user.passwordHash = hash;
    user.salt = salt;
    user.hashAlgorithm = algorithm;
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    saveUsersToDisk(serverUsers);

    revokeAllSessionsForUser(user.id);

    recordSecurityLog({
      actorId: actor.user.id,
      actorUsername: actor.user.username,
      actorRole: actor.user.role,
      action: 'admin_password_reset',
      targetUserId: user.id,
      targetUsername: user.username,
      details: 'Administrator updated user password and revoked active sessions.',
      ip: getClientIp(req),
    });

    return res.json({ success: true, message: `Password updated securely for ${user.fullName}.` });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to reset password.' });
  }
});

app.post('/api/users/status', requireAdmin, (req, res) => {
  try {
    const actor = (req as any).authSession as SessionRecord;
    const { userId, status, role } = req.body || {};
    const user = serverUsers.find((u) => u.id === userId);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    if (status && ['Active', 'Inactive', 'Suspended'].includes(status)) {
      if (isSuperAdminRole(user.role) && status !== 'Active') {
        if (user.isPrimarySuperAdmin && actor.user.id !== user.id) {
          return res.status(403).json({ success: false, error: 'Primary Super Admin account cannot be suspended or deactivated.' });
        }
        if (user.id === actor.user.id || countActiveSuperAdmins() <= 1) {
          return res.status(400).json({ success: false, error: 'Cannot deactivate your own or the last active Super Admin account.' });
        }
      }
      user.status = status;
      if (status !== 'Active') {
        revokeAllSessionsForUser(user.id);
      }
    }
    if (role) {
      if (isReservedAdminRoleName(String(role))) {
        return res.status(403).json({
          success: false,
          error: 'Only one Primary Super Admin is permitted. No additional Super Admin accounts can be created.',
        });
      }
      const matched = findRoleByName(String(role));
      if (!matched) {
        return res.status(400).json({ success: false, error: `Role "${role}" does not exist.` });
      }
      if (user.isPrimarySuperAdmin && isSuperAdminRole(user.role)) {
        return res.status(403).json({ success: false, error: 'Primary Super Admin role is permanently protected.' });
      }
      user.role = matched.name;
    }
    user.updatedAt = new Date().toISOString();
    saveUsersToDisk(serverUsers);
    if (user.approvalStatus === 'Approved') {
      enqueueUserForSheetsSync({
        user,
        action: status ? 'status_changed' : 'role_changed',
        factoryName: resolveFactoryNameForUser(user),
      });
    }

    recordSecurityLog({
      actorId: actor.user.id,
      actorUsername: actor.user.username,
      actorRole: actor.user.role,
      action: 'user_status_updated',
      targetUserId: user.id,
      targetUsername: user.username,
      details: `Updated status=${user.status}, role=${user.role}`,
      ip: getClientIp(req),
    });

    return res.json({ success: true, message: 'User updated successfully', user: sanitizeUserForClient(user) });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to update user.' });
  }
});

// Admin: Send/Resend 6-digit Email Verification Code (NEVER returns OTP code to admin!)
app.post('/api/users/:id/send-verification', requireAdmin, async (req, res) => {
  try {
    const actor = (req as any).authSession as SessionRecord;
    const user = serverUsers.find((u) => u.id === req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const sendLimit = checkOtpSendRateLimit(`${user.email.toLowerCase()}:email_verify`);
    if (!sendLimit.allowed) {
      return res.status(429).json({
        success: false,
        retryAfterSeconds: sendLimit.retryAfterSeconds,
        error: sendLimit.error,
      });
    }

    if (!isEmailServiceConfigured()) {
      return res.status(503).json({
        success: false,
        emailConfigured: false,
        emailService: 'none',
        smtpConfigured: false,
        error:
          'EmailJS is not configured yet. Configure EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY on the server to send verification emails.',
      });
    }

    const otp = createHashedOtp({
      email: user.email,
      purpose: 'email_verify',
      userId: user.id,
      ip: getClientIp(req),
    });

    const mail = await sendOtpEmail({
      to: user.email,
      recipientName: user.fullName,
      code: otp.code,
      purpose: 'email_verify',
      factoryName: APP_NAME,
    });

    if (!mail.sent) {
      return res.status(503).json({
        success: false,
        smtpConfigured: mail.smtpConfigured,
        error: mail.error || 'Failed to send verification email.',
      });
    }

    recordSecurityLog({
      actorId: actor.user.id,
      actorUsername: actor.user.username,
      actorRole: actor.user.role,
      action: 'admin_sent_verification_otp',
      targetUserId: user.id,
      targetUsername: user.username,
      details: `Dispatched 6-digit verification code to ${maskEmail(user.email)} (code hidden from admin).`,
      ip: getClientIp(req),
    });

    return res.json({
      success: true,
      message: `A new 6-digit verification code has been emailed to ${maskEmail(user.email)}.`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to send verification code.' });
  }
});

// Admin: Update User Email Verification Status (Verified / Pending)
app.post('/api/users/:id/verification', requireAdmin, (req, res) => {
  try {
    const actor = (req as any).authSession as SessionRecord;
    const { emailVerified } = req.body || {};
    const user = serverUsers.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    user.emailVerified = !!emailVerified;
    user.emailVerifiedAt = user.emailVerified ? new Date().toISOString() : undefined;
    if (user.emailVerified && user.status === 'Pending') {
      user.status = 'Active';
    } else if (!user.emailVerified) {
      if (user.status !== 'Suspended') {
        user.status = 'Pending';
      }
      if (user.id !== actor.user.id) {
        revokeAllSessionsForUser(user.id);
      }
    }
    saveUsersToDisk(serverUsers);

    createSecurityAlert({
      severity: 'info',
      type: 'verification_changed',
      title: 'User Email Verification Status Updated',
      message: `Admin "${actor.user.username}" set email verification for "${user.username}" to ${user.emailVerified ? 'Verified' : 'Pending'}.`,
      targetUsername: user.username,
      ip: getClientIp(req),
    });

    recordSecurityLog({
      actorId: actor.user.id,
      actorUsername: actor.user.username,
      actorRole: actor.user.role,
      action: 'verification_status_changed',
      targetUserId: user.id,
      targetUsername: user.username,
      details: `Set emailVerified=${user.emailVerified}`,
      ip: getClientIp(req),
    });

    return res.json({
      success: true,
      message: `${user.fullName} marked as ${user.emailVerified ? 'Verified' : 'Pending verification'}.`,
      user: sanitizeUserForClient(user),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to update verification status.' });
  }
});

// Admin: Update User Account Activation Approval Status
app.post('/api/users/:id/approval', requireAdmin, (req, res) => {
  try {
    const actor = (req as any).authSession as SessionRecord;
    const { approvalStatus } = req.body || {};
    if (!['Approved', 'Pending', 'Rejected'].includes(approvalStatus)) {
      return res.status(400).json({ success: false, error: 'Invalid approval status.' });
    }
    const user = serverUsers.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    user.approvalStatus = approvalStatus;
    if (approvalStatus !== 'Approved' && user.id !== actor.user.id) {
      revokeAllSessionsForUser(user.id);
    }
    saveUsersToDisk(serverUsers);

    createSecurityAlert({
      severity: 'info',
      type: 'approval_changed',
      title: 'Account Activation Status Updated',
      message: `Admin "${actor.user.username}" set activation approval for "${user.username}" to ${approvalStatus}.`,
      targetUsername: user.username,
      ip: getClientIp(req),
    });

    recordSecurityLog({
      actorId: actor.user.id,
      actorUsername: actor.user.username,
      actorRole: actor.user.role,
      action: 'approval_status_changed',
      targetUserId: user.id,
      targetUsername: user.username,
      details: `Set approvalStatus=${approvalStatus}`,
      ip: getClientIp(req),
    });

    return res.json({
      success: true,
      message: `Activation status for ${user.fullName} set to ${approvalStatus}.`,
      user: sanitizeUserForClient(user),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to update approval status.' });
  }
});

// Admin: Unlock Temporarily Locked User Account
app.post('/api/users/:id/unlock', requireAdmin, (req, res) => {
  try {
    const actor = (req as any).authSession as SessionRecord;
    const user = serverUsers.find((u) => u.id === req.params.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    saveUsersToDisk(serverUsers);

    recordSecurityLog({
      actorId: actor.user.id,
      actorUsername: actor.user.username,
      actorRole: actor.user.role,
      action: 'user_unlocked',
      targetUserId: user.id,
      targetUsername: user.username,
      details: 'Administrator cleared temporary account lockout.',
      ip: getClientIp(req),
    });

    return res.json({
      success: true,
      message: `Account lockout cleared for ${user.fullName}.`,
      user: sanitizeUserForClient(user),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to unlock user.' });
  }
});

app.delete('/api/users/:id', requireAdmin, (req, res) => {
  try {
    const actor = (req as any).authSession as SessionRecord;
    const userId = req.params.id;
    const userIndex = serverUsers.findIndex((u) => u.id === userId);
    if (userIndex < 0) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    const target = serverUsers[userIndex];
    if (
      target.username === 'admin' ||
      target.id === actor.user.id ||
      (target.isPrimarySuperAdmin && isSuperAdminRole(target.role)) ||
      (isSuperAdminRole(target.role) && countActiveSuperAdmins() <= 1)
    ) {
      return res.status(400).json({ success: false, error: 'Cannot delete primary, active, or last remaining Super Admin account.' });
    }

    const removed = serverUsers[userIndex];
    revokeAllSessionsForUser(removed.id);
    serverUsers.splice(userIndex, 1);
    saveUsersToDisk(serverUsers);

    recordSecurityLog({
      actorId: actor.user.id,
      actorUsername: actor.user.username,
      actorRole: actor.user.role,
      action: 'user_deleted',
      targetUserId: removed.id,
      targetUsername: removed.username,
      details: 'Deleted user account and invalidated all sessions.',
      ip: getClientIp(req),
    });

    return res.json({ success: true, message: 'User deleted successfully' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to delete user.' });
  }
});

// -------------------------------------------------------------
// API: ADMIN SECURITY CENTER (Overview, History, Alerts, Logs, Config)
// -------------------------------------------------------------
app.get('/api/admin/security/overview', requireAdmin, (req, res) => {
  const verifiedCount = serverUsers.filter((u) => u.emailVerified).length;
  const pendingVerifyCount = serverUsers.filter((u) => !u.emailVerified).length;
  const pendingApprovalCount = serverUsers.filter((u) => u.approvalStatus === 'Pending').length;
  const inactiveCount = serverUsers.filter((u) => u.status === 'Suspended').length;
  const lockedCount = serverUsers.filter((u) => u.lockedUntil && u.lockedUntil > Date.now()).length;
  const unackAlertsCount = getSecurityAlerts(200).filter((a) => !a.acknowledged).length;

  res.json({
    success: true,
    overview: {
      totalUsers: serverUsers.length,
      verifiedCount,
      pendingVerifyCount,
      pendingApprovalCount,
      inactiveCount,
      lockedCount,
      unackAlertsCount,
      emailConfigured: isEmailServiceConfigured(),
      emailService: getActiveEmailProvider(),
      smtpConfigured: isSmtpConfigured(),
      config: getSecurityConfig(),
    },
  });
});

app.get('/api/admin/security/history', requireAdmin, (req, res) => {
  res.json({ success: true, history: getLoginHistory(150) });
});

app.get('/api/admin/security/alerts', requireAdmin, (req, res) => {
  res.json({ success: true, alerts: getSecurityAlerts(100) });
});

app.post('/api/admin/security/alerts/:id/ack', requireAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const alert = acknowledgeSecurityAlert(req.params.id, actor.user.username);
  if (!alert) return res.status(404).json({ success: false, error: 'Alert not found' });
  res.json({ success: true, alert });
});

app.get('/api/admin/security/logs', requireAdmin, (req, res) => {
  res.json({ success: true, logs: getSecurityLogs(150) });
});

app.post('/api/admin/security/config', requireAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const updated = updateSecurityConfig(req.body || {});
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'security_policy_updated',
    details: `Updated policy: emailVerify=${updated.requireEmailVerification}, approval=${updated.requireAdminApproval}, admin2FA=${updated.enforceAdmin2FA}`,
    ip: getClientIp(req),
  });
  res.json({ success: true, config: updated, message: 'Security policy updated.' });
});

// -------------------------------------------------------------
// API: PASSWORD-PROTECTED SHARE LINKS MANAGEMENT (ADMIN ONLY)
// -------------------------------------------------------------
app.get('/api/shares', requireAdmin, (req, res) => {
  const sanitized = serverShares.map((s) => ({
    id: s.id,
    token: s.token,
    name: s.name,
    assignedRole: s.assignedRole,
    isPasswordProtected: s.isPasswordProtected,
    expiresAt: s.expiresAt,
    maxUses: s.maxUses,
    useCount: s.useCount,
    status: s.status,
    createdBy: s.createdBy,
    createdAt: s.createdAt,
    lastAccessedAt: s.lastAccessedAt,
  }));
  res.json({ success: true, shares: sanitized });
});

app.post('/api/shares', requireAdmin, (req, res) => {
  try {
    const actor = (req as any).authSession as SessionRecord;
    const { name, assignedRole, isPasswordProtected, password, expiresDuration, maxUses } = req.body || {};
    if (!name || !assignedRole) {
      return res.status(400).json({ success: false, error: 'Link name and assigned role are required' });
    }

    // Disallow issuing Super Admin role via share links
    const safeRole = ['Manager', 'Executive / Officer', 'Top Management'].includes(assignedRole)
      ? assignedRole
      : 'Top Management';

    let passwordHash: string | undefined;
    let salt: string | undefined;
    let hashAlgorithm: 'scrypt' | undefined;

    if (isPasswordProtected) {
      if (!password || String(password).length < 6) {
        return res.status(400).json({
          success: false,
          error: 'Passcode must be at least 6 characters for protected sharing.',
        });
      }
      const hashed = hashPassword(password);
      passwordHash = hashed.hash;
      salt = hashed.salt;
      hashAlgorithm = hashed.algorithm;
    }

    let expiresAt: string | null = null;
    const now = Date.now();
    if (expiresDuration === '24h') expiresAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();
    else if (expiresDuration === '3d') expiresAt = new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString();
    else if (expiresDuration === '7d') expiresAt = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
    else if (expiresDuration === '30d') expiresAt = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();

    const token = 'sec_' + crypto.randomBytes(16).toString('hex');
    const newShare: StoredShare = {
      id: 'sh-' + Date.now(),
      token,
      name: String(name).trim(),
      assignedRole: safeRole,
      isPasswordProtected: !!isPasswordProtected,
      passwordHash,
      salt,
      hashAlgorithm,
      expiresAt,
      maxUses: maxUses ? parseInt(maxUses, 10) : undefined,
      useCount: 0,
      status: 'Active',
      ownerUserId: actor.user.id,
      createdBy: actor.user.fullName,
      createdAt: new Date().toISOString(),
    };

    serverShares.unshift(newShare);
    saveSharesToDisk(serverShares);

    return res.json({
      success: true,
      message: 'Share link generated successfully',
      share: {
        id: newShare.id,
        token: newShare.token,
        name: newShare.name,
        assignedRole: newShare.assignedRole,
        isPasswordProtected: newShare.isPasswordProtected,
        expiresAt: newShare.expiresAt,
        maxUses: newShare.maxUses,
        useCount: newShare.useCount,
        status: newShare.status,
        createdBy: newShare.createdBy,
        createdAt: newShare.createdAt,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to create share link.' });
  }
});

app.post('/api/shares/:id/revoke', requireAdmin, (req, res) => {
  try {
    const share = serverShares.find((s) => s.id === req.params.id);
    if (!share) {
      return res.status(404).json({ success: false, error: 'Share link not found' });
    }
    share.status = share.status === 'Revoked' ? 'Active' : 'Revoked';
    saveSharesToDisk(serverShares);
    return res.json({ success: true, message: `Share link is now ${share.status}.`, status: share.status });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to update share link.' });
  }
});

app.delete('/api/shares/:id', requireAdmin, (req, res) => {
  try {
    const idx = serverShares.findIndex((s) => s.id === req.params.id);
    if (idx < 0) {
      return res.status(404).json({ success: false, error: 'Share link not found' });
    }
    serverShares.splice(idx, 1);
    saveSharesToDisk(serverShares);
    return res.json({ success: true, message: 'Share link deleted permanently.' });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to delete share link.' });
  }
});

// -------------------------------------------------------------
// API: GEMINI CHECKLIST EXTRACTION & SPREADSHEET PARSING
// -------------------------------------------------------------
app.post('/api/gemini/extract-checklist', requireAuth, async (req, res) => {
  try {
    const { fileContent, fileName, buyerName, targetSections } = req.body || {};

    if (!apiKey) {
      return res.status(200).json({
        success: false,
        fallbackMode: true,
        message: 'No GEMINI_API_KEY found. Utilizing local parsing engine.',
      });
    }

    const sectionsList =
      targetSections && targetSections.length > 0
        ? targetSections.join(', ')
        : [
            'Yarn Warehouse & Yarn Inspection',
            'Accessories & Trims Store',
            'Sample Section',
            'Knitting Section',
            'Linking Section',
            'Washing Section',
            'Finishing Section',
            'Packing Section',
            'Finished Goods Warehouse',
            'Quality Control & Inspection',
            'Measurement & Shrinkage Control',
            'Machine Maintenance & Calibration',
            'Needle & Sharp Tools Control',
            'Production Planning & Manufacturing Control Process (MCP)',
            'Document Control & Record Management',
            'Product Safety & Risk Assessment',
            'Housekeeping, 5S & Workplace Organization',
            'Training & Competency',
            'Corrective Action & Preventive Action (CAPA)',
          ].join(', ');

    const prompt = `You are a Senior QMS and Buyer Compliance Lead Auditor for a high-end export sweater manufacturing factory in Bangladesh.
Analyze the following uploaded document content from buyer/standards checklist: "${fileName || 'Buyer Checklist'}" (Buyer: ${buyerName || 'Unspecified Buyer'}).

Target Sections to categorize each question into:
${sectionsList}

Task:
Extract all distinct audit questions, compliance checkpoints, and criteria.
Preserve exact wording and requirement references.
For each extracted item, identify:
1. question: Exact audit question or requirement statement.
2. section: Best matching section from the target list above.
3. buyer: The buyer name (e.g., "${buyerName || 'Buyer'}").
4. source: "Buyer" (or "ISO 9001" or "Factory SOP" if explicitly stated).
5. buyerClause: Clause number or item ID if present.
6. isoClause: Applicable ISO 9001:2015 clause.
7. acceptanceCriteria: Specific technical acceptance threshold.
8. verificationMethod: "Physical Inspection" | "Document Verification" | "Record Review" | "Personnel Interview" | "Test Measurement".
9. evidenceRequired: Specific records or observations needed.
10. riskLevel: "Critical" | "Major" | "Minor".
11. isCritical: boolean (true if broken needle, child safety, pull test failure, lack of metal detector, or banned substance).
12. sourceRowOrPage: Page or row number where found in the document.

Output format must be a strictly valid JSON object matching this schema:
{
  "buyerName": "${buyerName || 'Extracted Buyer'}",
  "version": "1.0",
  "totalExtracted": number,
  "summary": "Brief 2-3 sentence overview of the extracted checklist scope and focus areas",
  "items": [
    {
      "question": "string",
      "section": "string",
      "buyer": "string",
      "source": "Buyer",
      "buyerClause": "string",
      "isoClause": "string",
      "acceptanceCriteria": "string",
      "verificationMethod": "string",
      "evidenceRequired": "string",
      "riskLevel": "Critical" | "Major" | "Minor",
      "isCritical": boolean,
      "sourceRowOrPage": "string"
    }
  ]
}

Document Content snippet/sample:
${typeof fileContent === 'string' ? fileContent.slice(0, 30000) : JSON.stringify(fileContent).slice(0, 30000)}`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const responseText = response.text || '{}';
    const parsed = JSON.parse(responseText);

    return res.json({
      success: true,
      data: parsed,
    });
  } catch (error: any) {
    console.error('Gemini extraction error:', error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Failed to process checklist with Gemini API',
    });
  }
});

// API: Parse Spreadsheet (XLSX, XLS, CSV)
app.post('/api/parse-spreadsheet', requireAuth, async (req, res) => {
  try {
    const { base64Data, fileName } = req.body || {};
    if (!base64Data) {
      return res.status(400).json({ error: 'No spreadsheet data provided' });
    }

    const buffer = Buffer.from(base64Data, 'base64');
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheetNames = workbook.SheetNames;
    const allRows: any[] = [];

    sheetNames.forEach((sheetName) => {
      const sheet = workbook.Sheets[sheetName];
      const json = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as any[][];
      allRows.push({
        sheetName,
        rows: json.slice(0, 150),
      });
    });

    return res.json({
      success: true,
      fileName,
      sheetNames,
      sheets: allRows,
    });
  } catch (err: any) {
    console.error('Spreadsheet parse error:', err);
    return res.status(500).json({ error: 'Failed to parse spreadsheet.' });
  }
});

// -------------------------------------------------------------
// API: SAVE / RETRIEVE AUDITS (Permission & Multi-Factory Scoped)
// -------------------------------------------------------------
app.get('/api/audits', requirePermission('audits', 'view'), (req, res) => {
  const session = (req as any).authSession as SessionRecord;
  const user = serverUsers.find((u) => u.id === session.user.id);
  const requestedFactoryId = typeof req.query.factoryId === 'string' ? req.query.factoryId.trim() : '';

  if (session.isGuestShare) {
    const ownerId = resolveEffectiveOwnerId(session);
    const profile = getProfileForUser(ownerId);
    const guestAudits = serverAudits
      .filter((a) => a.ownerUserId === ownerId)
      .map((a) =>
        profile
          ? {
              ...a,
              factoryName: profile.factoryName,
              factoryLocation: profile.factoryAddress || a.factoryLocation,
            }
          : a
      );
    return res.json({ success: true, audits: guestAudits });
  }

  const isSA = isSuperAdminRole(session.user.role);
  const userAudits = serverAudits
    .filter((a) => {
      const aOwner = a.ownerUserId || '';
      if (requestedFactoryId) {
        if (aOwner !== requestedFactoryId) return false;
        return isSA || (user ? canUserAccessFactory(user, requestedFactoryId) : aOwner === session.user.id);
      }
      if (isSA) return aOwner === session.user.id || (req.query.scope === 'all');
      return user ? canUserAccessFactory(user, aOwner) : aOwner === session.user.id;
    })
    .map((a) => {
      const profile = getProfileForUser(a.ownerUserId);
      return profile
        ? {
            ...a,
            factoryName: profile.factoryName,
            factoryLocation: profile.factoryAddress || a.factoryLocation,
          }
        : a;
    });
  res.json({ success: true, audits: userAudits });
});

app.post('/api/audits', requireAuth, (req, res) => {
  const session = (req as any).authSession as SessionRecord;
  if (session.isGuestShare) {
    return res.status(403).json({ success: false, error: 'Guest share sessions cannot modify audit records.' });
  }

  const user = serverUsers.find((u) => u.id === session.user.id);
  const audit = req.body;
  if (!audit || typeof audit !== 'object' || Array.isArray(audit)) {
    return res.status(400).json({ success: false, error: 'Invalid audit payload.' });
  }

  const userId = session.user.id;
  if (!audit.id || typeof audit.id !== 'string') {
    audit.id = 'AUD-' + Date.now();
  }

  const index = serverAudits.findIndex((a) => a.id === audit.id);
  const requiredAction: PermissionAction = index >= 0 ? 'edit' : 'create';
  if (!user || !hasUserPermission(user, 'audits', requiredAction)) {
    return res.status(403).json({
      success: false,
      error: `Permission denied: your role cannot ${requiredAction} audit records.`,
    });
  }

  const existingOwner = index >= 0 ? serverAudits[index].ownerUserId : undefined;
  if (existingOwner && !canUserAccessFactory(user, existingOwner)) {
    return res.status(403).json({
      success: false,
      error: 'Access denied. You can only modify authorized factory audit records.',
    });
  }

  const ownerId = existingOwner || userId;
  // Server-authoritative ownership and dynamic factory branding
  const profile = getProfileForUser(ownerId);
  const sanitizedAudit = {
    ...audit,
    ownerUserId: ownerId,
    factoryName: profile?.factoryName || sanitizeText(audit.factoryName, 160),
    factoryLocation: profile?.factoryAddress || sanitizeText(audit.factoryLocation, 300),
    updatedAt: new Date().toISOString(),
  };

  if (index >= 0) {
    serverAudits[index] = sanitizedAudit;
  } else {
    serverAudits.unshift(sanitizedAudit);
  }
  saveAuditsToDisk(serverAudits);
  res.json({ success: true, audit: sanitizedAudit });
});

app.delete('/api/audits/:id', requirePermission('audits', 'delete'), (req, res) => {
  const session = (req as any).authSession as SessionRecord;
  const user = serverUsers.find((u) => u.id === session.user.id);
  const idx = serverAudits.findIndex((a) => a.id === req.params.id);
  if (idx < 0) {
    return res.status(404).json({ success: false, error: 'Audit record not found.' });
  }
  if (!user || !canUserAccessFactory(user, serverAudits[idx].ownerUserId || '')) {
    return res.status(403).json({ success: false, error: 'Access denied.' });
  }
  serverAudits.splice(idx, 1);
  saveAuditsToDisk(serverAudits);
  res.json({ success: true });
});

// -------------------------------------------------------------
// API: SUPER ADMIN CONTROL PANEL, RBAC & GOOGLE SHEETS SYNC
// -------------------------------------------------------------
function buildRoleCounts() {
  const counts = new Map<string, number>();
  for (const u of serverUsers) {
    const r = u.role || 'Unassigned';
    counts.set(r, (counts.get(r) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([role, count]) => ({ role, count }))
    .sort((a, b) => b.count - a.count);
}

app.get('/api/super-admin/overview', requireSuperAdmin, (_req, res) => {
  const totalRegistered = serverUsers.length;
  const activeUsers = serverUsers.filter((u) => u.status === 'Active').length;
  const inactiveUsers = serverUsers.filter((u) => u.status === 'Inactive').length;
  const suspendedUsers = serverUsers.filter((u) => u.status === 'Suspended').length;
  const pendingApproval = serverUsers.filter(
    (u) => u.approvalStatus === 'Pending' || (u.emailVerified && u.status === 'Pending')
  ).length;
  const approvedUsers = serverUsers.filter((u) => u.approvalStatus === 'Approved').length;
  const rejectedUsers = serverUsers.filter(
    (u) => u.approvalStatus === 'Rejected' || u.status === 'Rejected'
  ).length;
  const registeredFactories = Object.values(serverFactoryProfiles).filter(
    (p: any) => p && typeof p.factoryName === 'string' && p.factoryName.trim().length > 0
  ).length;
  const totalSuperAdmins = serverUsers.filter((u) => isSuperAdminRole(u.role)).length;
  const qStats = getSheetsQueueStats();

  res.json({
    success: true,
    overview: {
      totalRegistered,
      activeUsers,
      inactiveUsers,
      suspendedUsers,
      pendingApproval,
      approvedUsers,
      rejectedUsers,
      registeredFactories,
      totalSuperAdmins,
      roleDistribution: buildRoleCounts(),
      pendingSyncCount: qStats.pendingSyncCount,
      failedSyncCount: qStats.failedSyncCount,
      syncedCount: qStats.syncedCount,
      emailConfigured: isEmailServiceConfigured(),
      emailService: getActiveEmailProvider(),
      smtpConfigured: isSmtpConfigured(),
    },
  });
});

app.get('/api/super-admin/users', requireSuperAdmin, (req, res) => {
  const search = String(req.query.search || '').trim().toLowerCase();
  const roleFilter = String(req.query.role || '').trim().toLowerCase();
  const statusFilter = String(req.query.status || '').trim().toLowerCase();
  const approvalFilter = String(req.query.approval || '').trim().toLowerCase();
  const factoryFilter = String(req.query.factory || '').trim().toLowerCase();

  let list = serverUsers.map((u) => {
    const clean = sanitizeUserForClient(u);
    const resolvedFactory = resolveFactoryNameForUser(u);
    return {
      ...clean,
      requestedFactoryName: resolvedFactory || clean.requestedFactoryName,
    };
  });

  if (search) {
    list = list.filter(
      (u) =>
        u.fullName.toLowerCase().includes(search) ||
        u.username.toLowerCase().includes(search) ||
        u.email.toLowerCase().includes(search) ||
        (u.requestedFactoryName || '').toLowerCase().includes(search) ||
        (u.registrationId || '').toLowerCase().includes(search) ||
        u.role.toLowerCase().includes(search)
    );
  }
  if (roleFilter && roleFilter !== 'all') {
    list = list.filter((u) => u.role.toLowerCase() === roleFilter);
  }
  if (statusFilter && statusFilter !== 'all') {
    list = list.filter((u) => u.status.toLowerCase() === statusFilter);
  }
  if (approvalFilter && approvalFilter !== 'all') {
    list = list.filter((u) => (u.approvalStatus || '').toLowerCase() === approvalFilter);
  }
  if (factoryFilter && factoryFilter !== 'all') {
    list = list.filter((u) => (u.requestedFactoryName || '').toLowerCase().includes(factoryFilter));
  }

  // Never expose passwordHash, salt, totpSecretEnc, or OTP codes
  res.json({ success: true, users: list });
});

app.post('/api/super-admin/users/:id/approve', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const user = serverUsers.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

  const { role, assignedFactoryIds, factoryName } = req.body || {};
  const requestedAssignRole = String(role || user.requestedRole || user.role || 'Executive / Officer').trim();

  if (isReservedAdminRoleName(requestedAssignRole)) {
    return res.status(403).json({
      success: false,
      error: 'Only one Primary Super Admin is allowed. Please assign Manager, Executive / Officer, or Top Management.',
    });
  }

  const matchedRole = findRoleByName(requestedAssignRole);
  if (!matchedRole) {
    return res.status(400).json({ success: false, error: `Role "${requestedAssignRole}" does not exist.` });
  }

  user.role = matchedRole.name;
  user.status = 'Active';
  user.approvalStatus = 'Approved';
  user.emailVerified = true;
  user.emailVerifiedAt = user.emailVerifiedAt || new Date().toISOString();
  user.approvedBy = actor.user.fullName || actor.user.username;
  user.approvedAt = new Date().toISOString();
  user.rejectedBy = undefined;
  user.rejectedAt = undefined;
  user.rejectionReason = undefined;
  user.statusReason = undefined;
  user.updatedAt = new Date().toISOString();

  if (Array.isArray(assignedFactoryIds)) {
    user.assignedFactoryIds = assignedFactoryIds
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .slice(0, 50);
  }
  if (typeof factoryName === 'string' && factoryName.trim()) {
    user.requestedFactoryName = sanitizeText(factoryName, 160);
  }

  saveUsersToDisk(serverUsers);

  const queueItem = enqueueUserForSheetsSync({
    user,
    action: 'approved',
    factoryName: resolveFactoryNameForUser(user),
  });

  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'registration_approved',
    targetUserId: user.id,
    targetUsername: user.username,
    details: `Approved registration ${user.registrationId || user.id} with role "${user.role}" and queued for Google Sheets sync.`,
    ip: getClientIp(req),
  });

  return res.json({
    success: true,
    message: `${user.fullName} approved as ${user.role}.`,
    user: sanitizeUserForClient(user),
    queueItem,
  });
});

app.post('/api/super-admin/users/:id/reject', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const user = serverUsers.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

  if (user.id === actor.user.id || (user.isPrimarySuperAdmin && isSuperAdminRole(user.role))) {
    return res.status(400).json({ success: false, error: 'Cannot reject your own or primary Super Admin account.' });
  }

  const reason = sanitizeText(req.body?.reason, 300);
  user.approvalStatus = 'Rejected';
  user.status = 'Rejected';
  user.rejectedBy = actor.user.fullName || actor.user.username;
  user.rejectedAt = new Date().toISOString();
  user.rejectionReason = reason || undefined;
  user.updatedAt = new Date().toISOString();
  saveUsersToDisk(serverUsers);
  revokeAllSessionsForUser(user.id);

  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'registration_rejected',
    targetUserId: user.id,
    targetUsername: user.username,
    details: `Rejected registration ${user.registrationId || user.id}${reason ? `: ${reason}` : ''}`,
    ip: getClientIp(req),
  });

  return res.json({
    success: true,
    message: `Registration request for ${user.fullName} rejected.`,
    user: sanitizeUserForClient(user),
  });
});

app.put('/api/super-admin/users/:id/role', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const user = serverUsers.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

  const requestedRole = String(req.body?.role || '').trim();
  if (isReservedAdminRoleName(requestedRole)) {
    return res.status(403).json({
      success: false,
      error: 'Only one Primary Super Admin is allowed. No additional Super Admin accounts can be assigned.',
    });
  }
  const matched = findRoleByName(requestedRole);
  if (!matched) {
    return res.status(400).json({ success: false, error: `Role "${requestedRole}" does not exist.` });
  }
  const nextRole = matched.name;

  if (isSuperAdminRole(user.role) || user.isPrimarySuperAdmin) {
    return res.status(403).json({
      success: false,
      error: 'The Primary Super Admin account role is permanently protected.',
    });
  }

  const prevRole = user.role;
  user.role = nextRole;
  user.updatedAt = new Date().toISOString();
  saveUsersToDisk(serverUsers);

  let queueItem = undefined;
  if (user.approvalStatus === 'Approved') {
    queueItem = enqueueUserForSheetsSync({
      user,
      action: 'role_changed',
      factoryName: resolveFactoryNameForUser(user),
    });
  }

  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'user_role_changed',
    targetUserId: user.id,
    targetUsername: user.username,
    details: `Changed role from "${prevRole}" to "${nextRole}".`,
    ip: getClientIp(req),
  });

  return res.json({
    success: true,
    message: `Updated role for ${user.fullName} to ${nextRole}.`,
    user: sanitizeUserForClient(user),
    queueItem,
  });
});

app.put('/api/super-admin/users/:id/permissions', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const user = serverUsers.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

  if (isSuperAdminRole(user.role)) {
    return res.status(400).json({
      success: false,
      error: 'Super Admins always hold full system permissions.',
    });
  }

  const cleanOverrides = sanitizePartialPermissionMatrix(req.body?.permissionOverrides);
  user.permissionOverrides = cleanOverrides;
  user.updatedAt = new Date().toISOString();
  saveUsersToDisk(serverUsers);

  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'user_permissions_updated',
    targetUserId: user.id,
    targetUsername: user.username,
    details: `Updated individual permission overrides (${Object.keys(cleanOverrides).join(', ') || 'reset to role defaults'}).`,
    ip: getClientIp(req),
  });

  return res.json({
    success: true,
    message: `Updated permissions for ${user.fullName}. Changes take effect immediately.`,
    user: sanitizeUserForClient(user),
  });
});

app.put('/api/super-admin/users/:id/factories', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const user = serverUsers.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

  const ids = Array.isArray(req.body?.assignedFactoryIds)
    ? req.body.assignedFactoryIds
        .filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
        .slice(0, 50)
    : [];
  user.assignedFactoryIds = ids;
  if (typeof req.body?.factoryName === 'string') {
    user.requestedFactoryName = sanitizeText(req.body.factoryName, 160);
  }
  user.updatedAt = new Date().toISOString();
  saveUsersToDisk(serverUsers);

  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'user_factories_updated',
    targetUserId: user.id,
    targetUsername: user.username,
    details: `Assigned ${ids.length} permitted factory profile(s).`,
    ip: getClientIp(req),
  });

  return res.json({
    success: true,
    message: `Updated factory assignments for ${user.fullName}.`,
    user: sanitizeUserForClient(user),
  });
});

app.put('/api/super-admin/users/:id/status', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const user = serverUsers.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ success: false, error: 'User not found.' });

  const nextStatus = String(req.body?.status || '').trim();
  const reason = sanitizeText(req.body?.reason, 240);
  const allowedStatuses = ['Active', 'Inactive', 'Suspended', 'Pending', 'Rejected'];
  if (!allowedStatuses.includes(nextStatus)) {
    return res.status(400).json({ success: false, error: 'Invalid account status.' });
  }

  if (isSuperAdminRole(user.role) && nextStatus !== 'Active') {
    if (user.id === actor.user.id) {
      return res.status(400).json({ success: false, error: 'You cannot suspend or disable your own Super Admin account.' });
    }
    if (countActiveSuperAdmins() <= 1) {
      return res.status(400).json({
        success: false,
        error: 'Cannot deactivate the last remaining active Super Admin account.',
      });
    }
  }

  const prevStatus = user.status;
  user.status = nextStatus as StoredUserRecord['status'];
  user.statusReason = reason || undefined;
  user.updatedAt = new Date().toISOString();

  if (nextStatus !== 'Active') {
    revokeAllSessionsForUser(user.id);
  }
  saveUsersToDisk(serverUsers);

  let queueItem = undefined;
  if (user.approvalStatus === 'Approved') {
    queueItem = enqueueUserForSheetsSync({
      user,
      action: 'status_changed',
      factoryName: resolveFactoryNameForUser(user),
    });
  }

  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'user_account_status_changed',
    targetUserId: user.id,
    targetUsername: user.username,
    details: `Changed account status from "${prevStatus}" to "${nextStatus}"${reason ? ` (${reason})` : ''}.`,
    ip: getClientIp(req),
  });

  return res.json({
    success: true,
    message: `Account status for ${user.fullName} set to ${nextStatus}.`,
    user: sanitizeUserForClient(user),
    queueItem,
  });
});

// Permanently disabled: System enforces exactly ONE Primary Super Admin (Robin Hossain)
app.post('/api/super-admin/appoint-super-admin', requireSuperAdmin, (_req, res) => {
  return res.status(403).json({
    success: false,
    error: 'Only one Primary Super Admin is permitted on this system. Additional Super Admin accounts cannot be created.',
  });
});

// Role Management CRUD
app.get('/api/super-admin/roles', requireSuperAdmin, (_req, res) => {
  const roles = loadRoles().map((r) => ({
    ...r,
    userCount: serverUsers.filter((u) => {
      if (r.name === 'Super Admin') return isSuperAdminRole(u.role);
      return u.role.toLowerCase() === r.name.toLowerCase();
    }).length,
  }));
  res.json({ success: true, roles });
});

app.post('/api/super-admin/roles', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const result = createCustomRole(req.body || {});
  if (!result.ok || !result.role) {
    return res.status(400).json({ success: false, error: result.error });
  }
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'role_created',
    details: `Created custom role "${result.role.name}".`,
    ip: getClientIp(req),
  });
  return res.status(201).json({ success: true, role: { ...result.role, userCount: 0 } });
});

app.put('/api/super-admin/roles/:id', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const result = updateRole(req.params.id, req.body || {}, serverUsers);
  if (!result.ok || !result.role) {
    return res.status(400).json({ success: false, error: result.error });
  }
  if (result.updatedUsersCount && result.updatedUsersCount > 0) {
    saveUsersToDisk(serverUsers);
  }
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'role_updated',
    details: `Updated role "${result.role.name}"${result.oldName && result.oldName !== result.role.name ? ` (renamed from "${result.oldName}")` : ''}.`,
    ip: getClientIp(req),
  });
  return res.json({ success: true, role: result.role, message: 'Role permissions updated.' });
});

app.delete('/api/super-admin/roles/:id', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const result = deleteCustomRole(req.params.id, serverUsers);
  if (!result.ok) {
    return res.status(400).json({ success: false, error: result.error });
  }
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'role_deleted',
    details: `Deleted custom role "${result.deletedName}".`,
    ip: getClientIp(req),
  });
  return res.json({ success: true, message: `Deleted role "${result.deletedName}".` });
});

// Factory Profiles Management Overview
app.get('/api/super-admin/factories', requireSuperAdmin, (_req, res) => {
  const factories = Object.entries(serverFactoryProfiles)
    .filter(([, p]: [string, any]) => p && typeof p.factoryName === 'string' && p.factoryName.trim())
    .map(([ownerUserId, p]: [string, any]) => {
      const owner = serverUsers.find((u) => u.id === ownerUserId);
      const assignedUsersCount = serverUsers.filter(
        (u) => u.id === ownerUserId || (Array.isArray(u.assignedFactoryIds) && u.assignedFactoryIds.includes(ownerUserId))
      ).length;
      const auditsCount = serverAudits.filter((a) => a.ownerUserId === ownerUserId).length;
      return {
        ownerUserId,
        ownerName: owner?.fullName || 'Unknown Owner',
        ownerEmail: owner?.email || '',
        ownerRole: owner?.role || '',
        factoryName: p.factoryName,
        companyName: p.companyName || '',
        factoryLogo: p.factoryLogo || '',
        factoryAddress: p.factoryAddress || '',
        contactPerson: p.contactPerson || '',
        contactEmail: p.contactEmail || '',
        contactPhone: p.contactPhone || '',
        department: p.department || '',
        registrationNumber: p.registrationNumber || '',
        isoCertifications: p.isoCertifications || '',
        updatedAt: p.updatedAt || '',
        assignedUsersCount,
        auditsCount,
      };
    });
  res.json({ success: true, factories });
});

// Activity & Administrative Audit Trail
app.get('/api/super-admin/activity', requireSuperAdmin, (_req, res) => {
  res.json({
    success: true,
    logs: getSecurityLogs(200),
    loginHistory: getLoginHistory(200),
    alerts: getSecurityAlerts(100),
  });
});

// Google Sheets Synchronization Queue & Config
app.get('/api/super-admin/sheets-queue', requireSuperAdmin, (_req, res) => {
  res.json({
    success: true,
    headers: SHEETS_HEADER_ROW,
    config: getSheetsConfig(),
    stats: getSheetsQueueStats(),
    items: getSheetsSyncQueue(),
  });
});

app.post('/api/super-admin/sheets-config', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const updated = updateSheetsConfig(req.body || {});
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'sheets_config_updated',
    details: updated.spreadsheetId
      ? `Connected Google Sheet "${updated.spreadsheetTitle || updated.spreadsheetId}".`
      : 'Disconnected Google Sheet binding.',
    ip: getClientIp(req),
  });
  res.json({ success: true, config: updated });
});

app.post('/api/super-admin/sheets-queue/enqueue-all', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const approved = serverUsers.filter((u) => u.approvalStatus === 'Approved');
  for (const u of approved) {
    enqueueUserForSheetsSync({
      user: u,
      action: 'manual_sync',
      factoryName: resolveFactoryNameForUser(u),
    });
  }
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'sheets_queue_populated',
    details: `Queued ${approved.length} approved user record(s) for Google Sheets synchronization.`,
    ip: getClientIp(req),
  });
  res.json({
    success: true,
    message: `Queued ${approved.length} approved user record(s) for sync.`,
    stats: getSheetsQueueStats(),
    items: getSheetsSyncQueue(),
  });
});

app.post('/api/super-admin/sheets-queue/ack', requireSuperAdmin, (req, res) => {
  const results = Array.isArray(req.body?.results) ? req.body.results : [];
  const items = acknowledgeSheetsSyncItems(results);
  res.json({
    success: true,
    config: getSheetsConfig(),
    stats: getSheetsQueueStats(),
    items,
  });
});

// -------------------------------------------------------------
// QMS JOBS MODULE (Public published read, Primary Super Admin CRUD)
// -------------------------------------------------------------
app.get('/api/jobs', (_req, res) => {
  res.json({
    success: true,
    jobs: listPublishedJobs(),
  });
});

app.get('/api/super-admin/jobs', requireSuperAdmin, (_req, res) => {
  res.json({
    success: true,
    jobs: listAllJobs(),
  });
});

app.post('/api/super-admin/jobs', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const validated = validateJobPayload(req.body || {}, true);
  if (!validated.ok || !validated.data) {
    return res.status(400).json({ success: false, error: validated.error || 'Invalid job data.' });
  }
  const job = createJobPosting(validated.data, {
    id: actor.user.id,
    fullName: actor.user.fullName,
  });
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'qms_job_created',
    details: `Created QMS job posting "${job.title}" (${job.status}).`,
    ip: getClientIp(req),
  });
  return res.status(201).json({ success: true, job });
});

app.put('/api/super-admin/jobs/:id', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const result = updateJobPosting(String(req.params.id || ''), req.body || {});
  if (!result.ok || !result.job) {
    return res.status(result.error === 'Job posting not found.' ? 404 : 400).json({
      success: false,
      error: result.error || 'Could not update job posting.',
    });
  }
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'qms_job_updated',
    details: `Updated QMS job posting "${result.job.title}".`,
    ip: getClientIp(req),
  });
  return res.json({ success: true, job: result.job });
});

app.put('/api/super-admin/jobs/:id/status', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const nextStatus = req.body?.status === 'published' ? 'published' : req.body?.status === 'draft' ? 'draft' : null;
  if (!nextStatus) {
    return res.status(400).json({ success: false, error: 'Status must be "published" or "draft".' });
  }
  const result = setJobPostingStatus(String(req.params.id || ''), nextStatus);
  if (!result.ok || !result.job) {
    return res.status(404).json({ success: false, error: result.error || 'Job posting not found.' });
  }
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: nextStatus === 'published' ? 'qms_job_published' : 'qms_job_unpublished',
    details: `${nextStatus === 'published' ? 'Published' : 'Unpublished'} QMS job posting "${result.job.title}".`,
    ip: getClientIp(req),
  });
  return res.json({ success: true, job: result.job });
});

app.delete('/api/super-admin/jobs/:id', requireSuperAdmin, (req, res) => {
  const actor = (req as any).authSession as SessionRecord;
  const result = deleteJobPosting(String(req.params.id || ''));
  if (!result.ok || !result.removed) {
    return res.status(404).json({ success: false, error: result.error || 'Job posting not found.' });
  }
  recordSecurityLog({
    actorId: actor.user.id,
    actorUsername: actor.user.username,
    actorRole: actor.user.role,
    action: 'qms_job_deleted',
    details: `Deleted QMS job posting "${result.removed.title}".`,
    ip: getClientIp(req),
  });
  return res.json({ success: true, message: 'Job posting deleted.' });
});

// -------------------------------------------------------------
// VITE DEV SERVER OR PRODUCTION STATIC SERVING
// -------------------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running at http://0.0.0.0:${port}`);
  });
}

startServer();
