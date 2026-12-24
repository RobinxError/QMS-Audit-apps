import {
  AuditRecord,
  FactorySettings,
  UserAccount,
  SharedAccessLink,
  AuthSession,
  AccessRole,
  ApprovalStatus,
  LoginHistoryEntry,
  SecurityAlert,
  SecurityActivityLog,
  SecuritySystemStatus,
} from '../types/audit';
import { DEFAULT_FACTORY_SETTINGS } from '../data/defaultSettings';
import { buildApiUrl } from './apiBase';
import { sendFirebasePasswordReset } from './firebaseClient';

const STORAGE_KEYS = {
  LEGACY_AUTH_TOKEN: 'sweater_audit_auth_token_v2',
  LEGACY_AUTH_USER: 'sweater_audit_auth_user_v2',
  LEGACY_SETTINGS: 'sweater_audit_factory_settings_v2',
  LEGACY_AUDITS: 'sweater_audit_records_v2',
  PROFILE_PREFIX: 'total_qms_profile_',
};

// Clear any legacy localStorage auth tokens immediately so sessions rely strictly on HttpOnly cookies
export function clearLegacyAuthStorage() {
  try {
    localStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_USER);
    sessionStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_TOKEN);
    sessionStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_USER);
  } catch {
    // Ignore storage errors
  }
}

clearLegacyAuthStorage();

// Keep a short helper for JSON API calls with HttpOnly cookies
async function apiFetch<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(buildApiUrl(url), {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  let data: any = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  return { ok: res.ok, status: res.status, data };
}

// -------------------------------------------------------------
// USER-SCOPED FACTORY PROFILE & AUDIT CLIENT SERVICES
// -------------------------------------------------------------
function getUserProfileCacheKey(userId: string) {
  return `${STORAGE_KEYS.PROFILE_PREFIX}${userId}`;
}

export function clearUserScopedProfileCache(userId?: string) {
  try {
    localStorage.removeItem(STORAGE_KEYS.LEGACY_SETTINGS);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_AUDITS);
    if (userId) {
      localStorage.removeItem(getUserProfileCacheKey(userId));
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadLocalFactorySettings(userId?: string): FactorySettings {
  if (!userId) return { ...DEFAULT_FACTORY_SETTINGS };
  try {
    const raw = localStorage.getItem(getUserProfileCacheKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.ownerUserId === userId && parsed.factoryName) {
        return { ...DEFAULT_FACTORY_SETTINGS, ...parsed };
      }
    }
  } catch {
    // Fallback to clean empty settings
  }
  return { ...DEFAULT_FACTORY_SETTINGS };
}

export function saveLocalFactorySettings(settings: FactorySettings, userId?: string) {
  const ownerId = userId || settings.ownerUserId;
  if (!ownerId) return;
  try {
    localStorage.setItem(
      getUserProfileCacheKey(ownerId),
      JSON.stringify({ ...settings, ownerUserId: ownerId })
    );
  } catch {
    // Ignore storage errors
  }
}

export async function fetchUserFactoryProfile(): Promise<{
  exists: boolean;
  profile: FactorySettings | null;
  error?: string;
}> {
  try {
    const { ok, data } = await apiFetch('/api/factory-profile');
    if (ok && data.success) {
      if (data.exists && data.profile) {
        saveLocalFactorySettings(data.profile, data.profile.ownerUserId);
        return { exists: true, profile: { ...DEFAULT_FACTORY_SETTINGS, ...data.profile } };
      }
      return { exists: false, profile: null };
    }
    return { exists: false, profile: null, error: data.error };
  } catch (err: any) {
    return { exists: false, profile: null, error: err.message || 'Network error loading factory profile.' };
  }
}

export async function saveUserFactoryProfile(
  profile: FactorySettings
): Promise<{ success: boolean; error?: string; profile?: FactorySettings }> {
  try {
    const { ok, data } = await apiFetch('/api/factory-profile', {
      method: 'POST',
      body: JSON.stringify(profile),
    });
    if (ok && data.success && data.profile) {
      saveLocalFactorySettings(data.profile, data.profile.ownerUserId);
      return { success: true, profile: { ...DEFAULT_FACTORY_SETTINGS, ...data.profile } };
    }
    return { success: false, error: data.error || 'Failed to save factory profile.' };
  } catch (err: any) {
    return { success: false, error: err.message || 'Network error saving factory profile.' };
  }
}

export async function fetchServerFactorySettings(): Promise<FactorySettings> {
  try {
    const { ok, data } = await apiFetch('/api/settings');
    if (ok && data.success && data.settings) {
      if (data.hasProfile && data.settings.ownerUserId) {
        saveLocalFactorySettings(data.settings, data.settings.ownerUserId);
      }
      return { ...DEFAULT_FACTORY_SETTINGS, ...data.settings };
    }
  } catch {
    // Fallback to clean empty settings
  }
  return { ...DEFAULT_FACTORY_SETTINGS };
}

export async function updateServerFactorySettings(
  settings: FactorySettings
): Promise<{ success: boolean; error?: string; settings?: FactorySettings }> {
  const res = await saveUserFactoryProfile(settings);
  if (res.success && res.profile) {
    return { success: true, settings: res.profile };
  }
  return { success: false, error: res.error || 'Failed to save factory settings.' };
}

export async function fetchUserAudits(): Promise<AuditRecord[]> {
  try {
    const { ok, data } = await apiFetch('/api/audits');
    if (ok && data.success && Array.isArray(data.audits)) {
      return data.audits;
    }
  } catch {
    // Ignore network error
  }
  return [];
}

export async function saveUserAudit(
  audit: AuditRecord
): Promise<{ success: boolean; audit?: AuditRecord; error?: string }> {
  try {
    const { ok, data } = await apiFetch('/api/audits', {
      method: 'POST',
      body: JSON.stringify(audit),
    });
    if (ok && data.success && data.audit) {
      return { success: true, audit: data.audit };
    }
    return { success: false, error: data.error || 'Failed to save audit record.' };
  } catch (err: any) {
    return { success: false, error: err.message || 'Network error saving audit record.' };
  }
}

export async function deleteUserAudit(
  auditId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { ok, data } = await apiFetch(`/api/audits/${encodeURIComponent(auditId)}`, {
      method: 'DELETE',
    });
    return { success: ok && !!data.success, error: data.error };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to delete audit record.' };
  }
}

// -------------------------------------------------------------
// AUTHENTICATION, OTP, 2FA & SESSION MANAGEMENT
// -------------------------------------------------------------
export interface LoginFlowResponse {
  success: boolean;
  session?: AuthSession;
  requiresEmailVerification?: boolean;
  requiresLoginOtp?: boolean;
  requires2FA?: boolean;
  needs2FASetup?: boolean;
  twoFactorMethod?: 'none' | 'totp' | 'email';
  approvalPending?: boolean;
  preAuthToken?: string;
  maskedEmail?: string;
  otpSent?: boolean;
  smtpConfigured?: boolean;
  emailConfigured?: boolean;
  emailService?: 'emailjs' | 'smtp' | 'none';
  expiresInSeconds?: number;
  message?: string;
  error?: string;
  remainingSeconds?: number;
}

export async function fetchAuthStatus(): Promise<SecuritySystemStatus> {
  try {
    const { ok, data } = await apiFetch('/api/auth/status');
    if (ok && data.success) {
      const emailConfigured =
        typeof data.emailConfigured === 'boolean' ? data.emailConfigured : !!data.smtpConfigured;
      return {
        smtpConfigured: !!data.smtpConfigured,
        emailConfigured,
        emailService: data.emailService || (emailConfigured ? 'emailjs' : 'none'),
        requireAdminApproval: !!data.requireAdminApproval,
        requireEmailVerification: !!data.requireEmailVerification,
        enforceAdmin2FA: !!data.enforceAdmin2FA,
        hasAnyAdmin: data.hasAnyAdmin !== false,
        bootstrapRequired: !!data.bootstrapRequired,
        bootstrapCompleted: !!data.bootstrapCompleted,
        bootstrapRequiresToken: !!data.bootstrapRequiresToken,
      };
    }
  } catch {
    // Fallback
  }
  return {
    smtpConfigured: false,
    emailConfigured: false,
    emailService: 'none',
    requireAdminApproval: false,
    requireEmailVerification: true,
    enforceAdmin2FA: false,
    hasAnyAdmin: true,
    bootstrapRequired: false,
    bootstrapCompleted: true,
    bootstrapRequiresToken: false,
  };
}

export async function checkActiveSession(): Promise<AuthSession | null> {
  try {
    const { ok, data } = await apiFetch('/api/auth/me');
    if (ok && data.success && data.user) {
      return {
        user: data.user,
        expiresAt: data.expiresAt || new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
        isGuestShare: !!data.isGuestShare,
      };
    }
  } catch {
    // Not signed in or offline
  }
  return null;
}

export async function bootstrapInitNewSuperAdmin(payload: {
  fullName: string;
  username: string;
  email: string;
  password: string;
  factoryName?: string;
  department?: string;
  bootstrapToken?: string;
}): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/bootstrap/init', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      success: ok && !!data.success,
      requiresEmailVerification: !!data.requiresEmailVerification,
      preAuthToken: data.preAuthToken,
      maskedEmail: data.maskedEmail,
      otpSent: !!data.otpSent,
      smtpConfigured: data.smtpConfigured,
      expiresInSeconds: data.expiresInSeconds,
      message: data.message,
      error: data.error,
      remainingSeconds: data.remainingSeconds,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Network error.' };
  }
}

export async function bootstrapVerifyOtp(
  preAuthToken: string,
  code: string
): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/bootstrap/verify', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken, code }),
    });
    if (ok && data.success && data.user) {
      return {
        success: true,
        session: {
          user: data.user,
          expiresAt: data.expiresAt || new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
        },
      };
    }
    return { success: false, error: data.error || 'Verification failed.' };
  } catch (err: any) {
    return { success: false, error: err.message || 'Verification failed.' };
  }
}

export async function bootstrapResendOtp(
  preAuthToken: string
): Promise<{ success: boolean; message?: string; error?: string; expiresInSeconds?: number; retryAfterSeconds?: number }> {
  try {
    const { ok, data } = await apiFetch('/api/auth/bootstrap/resend', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken }),
    });
    return {
      success: ok && !!data.success,
      message: data.message,
      error: data.error,
      expiresInSeconds: data.expiresInSeconds,
      retryAfterSeconds: data.retryAfterSeconds,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to resend code.' };
  }
}

export async function bootstrapPromoteExistingUser(payload: {
  usernameOrEmail: string;
  password: string;
  bootstrapToken?: string;
}): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/bootstrap/promote-existing', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (ok && data.success && data.user) {
      return {
        success: true,
        session: {
          user: data.user,
          expiresAt: data.expiresAt || new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
        },
      };
    }
    return {
      success: false,
      error: data.error || 'Failed to promote account.',
      remainingSeconds: data.remainingSeconds,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Network error.' };
  }
}

export async function registerUserAccount(payload: {
  fullName: string;
  username: string;
  email: string;
  department: string;
  designation?: string;
  factoryName?: string;
  requestedRole?: string;
  password: string;
}): Promise<LoginFlowResponse> {
  try {
    const { data } = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      success: !!data.success,
      requiresEmailVerification: !!data.requiresEmailVerification,
      preAuthToken: data.preAuthToken,
      maskedEmail: data.maskedEmail,
      otpSent: !!data.otpSent,
      smtpConfigured: data.smtpConfigured,
      emailConfigured: data.emailConfigured,
      emailService: data.emailService,
      expiresInSeconds: data.expiresInSeconds,
      approvalPending: !!data.approvalRequired,
      message: data.message,
      error: data.error,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Registration service unreachable.' };
  }
}

export async function loginWithCredentials(
  usernameOrEmail: string,
  password: string
): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ usernameOrEmail, password }),
    });
    if (ok && data.success && data.user) {
      return {
        success: true,
        session: {
          user: data.user,
          expiresAt: data.expiresAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        },
      };
    }
    return {
      success: false,
      requiresEmailVerification: !!data.requiresEmailVerification,
      requiresLoginOtp: !!data.requiresLoginOtp,
      requires2FA: !!data.requires2FA,
      needs2FASetup: !!data.needs2FASetup,
      twoFactorMethod: data.twoFactorMethod,
      approvalPending: !!data.approvalPending,
      preAuthToken: data.preAuthToken,
      maskedEmail: data.maskedEmail,
      otpSent: data.otpSent,
      smtpConfigured: data.smtpConfigured,
      emailConfigured: data.emailConfigured,
      emailService: data.emailService,
      expiresInSeconds: data.expiresInSeconds,
      message: data.message,
      error: data.error,
      remainingSeconds: data.remainingSeconds,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Authentication service unreachable.' };
  }
}

export async function adminLoginWithCredentials(
  usernameOrEmail: string,
  password: string
): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/admin-login', {
      method: 'POST',
      body: JSON.stringify({ usernameOrEmail, password }),
    });
    if (ok && data.success && data.user) {
      return {
        success: true,
        session: {
          user: data.user,
          expiresAt: data.expiresAt || new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
        },
      };
    }
    return {
      success: false,
      requiresEmailVerification: !!data.requiresEmailVerification,
      requiresLoginOtp: !!data.requiresLoginOtp,
      requires2FA: !!data.requires2FA,
      needs2FASetup: !!data.needs2FASetup,
      twoFactorMethod: data.twoFactorMethod,
      preAuthToken: data.preAuthToken,
      maskedEmail: data.maskedEmail,
      otpSent: data.otpSent,
      smtpConfigured: data.smtpConfigured,
      emailConfigured: data.emailConfigured,
      emailService: data.emailService,
      expiresInSeconds: data.expiresInSeconds,
      message: data.message,
      error: data.error,
      remainingSeconds: data.remainingSeconds,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Admin authentication service unreachable.' };
  }
}

export async function verifyEmailOtpCode(
  preAuthToken: string,
  code: string
): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/verify-email-otp', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken, code }),
    });
    if (ok && data.success && data.user) {
      return {
        success: true,
        session: {
          user: data.user,
          expiresAt: data.expiresAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        },
      };
    }
    return {
      success: !!data.success,
      approvalPending: !!data.approvalPending,
      requires2FA: !!data.requires2FA,
      needs2FASetup: !!data.needs2FASetup,
      twoFactorMethod: data.twoFactorMethod,
      preAuthToken: data.preAuthToken,
      maskedEmail: data.maskedEmail,
      smtpConfigured: data.smtpConfigured,
      message: data.message,
      error: data.error,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Verification failed.' };
  }
}

export async function resendEmailOtpCode(
  preAuthToken: string
): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  expiresInSeconds?: number;
  retryAfterSeconds?: number;
  smtpConfigured?: boolean;
  emailConfigured?: boolean;
  emailService?: 'emailjs' | 'smtp' | 'none';
}> {
  try {
    const { ok, data } = await apiFetch('/api/auth/resend-email-otp', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken }),
    });
    return {
      success: ok && !!data.success,
      message: data.message,
      error: data.error,
      expiresInSeconds: data.expiresInSeconds,
      retryAfterSeconds: data.retryAfterSeconds,
      smtpConfigured: data.smtpConfigured,
      emailConfigured: data.emailConfigured,
      emailService: data.emailService,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to resend code.' };
  }
}

export async function verifyLoginOtpCode(
  preAuthToken: string,
  code: string
): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/verify-login-otp', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken, code }),
    });
    if (ok && data.success && data.user) {
      return {
        success: true,
        session: {
          user: data.user,
          expiresAt: data.expiresAt || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        },
      };
    }
    return {
      success: false,
      error: data.error || 'Invalid or expired login verification code.',
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Login verification failed.' };
  }
}

export async function resendLoginOtpCode(
  preAuthToken: string
): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  expiresInSeconds?: number;
  retryAfterSeconds?: number;
  smtpConfigured?: boolean;
  emailConfigured?: boolean;
  emailService?: 'emailjs' | 'smtp' | 'none';
}> {
  try {
    const { ok, data } = await apiFetch('/api/auth/resend-login-otp', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken }),
    });
    return {
      success: ok && !!data.success,
      message: data.message,
      error: data.error,
      expiresInSeconds: data.expiresInSeconds,
      retryAfterSeconds: data.retryAfterSeconds,
      smtpConfigured: data.smtpConfigured,
      emailConfigured: data.emailConfigured,
      emailService: data.emailService,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to resend login code.' };
  }
}

export async function initTwoFactorSetup(preAuthToken?: string): Promise<{
  success: boolean;
  preAuthToken?: string;
  secret?: string;
  otpAuthUri?: string;
  smtpConfigured?: boolean;
  error?: string;
}> {
  try {
    const { ok, data } = await apiFetch('/api/auth/2fa/setup/init', {
      method: 'POST',
      body: JSON.stringify(preAuthToken ? { preAuthToken } : {}),
    });
    if (ok && data.success) return data;
    return { success: false, error: data.error || 'Could not initialize 2FA setup.' };
  } catch (err: any) {
    return { success: false, error: err.message || 'Network error.' };
  }
}

export async function confirmTwoFactorSetup(
  preAuthToken: string,
  code: string
): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/2fa/setup/confirm', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken, code }),
    });
    if (ok && data.success && data.user) {
      return {
        success: true,
        session: {
          user: data.user,
          expiresAt: data.expiresAt || new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
        },
        message: data.message,
      };
    }
    return {
      success: ok && !!data.success,
      message: data.message,
      error: data.error,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Verification failed.' };
  }
}

export async function enableEmailTwoFactorSetup(
  preAuthToken: string
): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/2fa/setup/email', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken }),
    });
    return {
      success: ok && !!data.success,
      requires2FA: !!data.requires2FA,
      needs2FASetup: !!data.needs2FASetup,
      twoFactorMethod: data.twoFactorMethod,
      preAuthToken: data.preAuthToken,
      maskedEmail: data.maskedEmail,
      expiresInSeconds: data.expiresInSeconds,
      smtpConfigured: data.smtpConfigured,
      message: data.message,
      error: data.error,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to enable email 2FA.' };
  }
}

export async function verifyTwoFactorCode(
  preAuthToken: string,
  code: string
): Promise<LoginFlowResponse> {
  try {
    const { ok, data } = await apiFetch('/api/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken, code }),
    });
    if (ok && data.success && data.user) {
      return {
        success: true,
        session: {
          user: data.user,
          expiresAt: data.expiresAt || new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
        },
      };
    }
    return { success: false, error: data.error || 'Invalid 2FA code.' };
  } catch (err: any) {
    return { success: false, error: err.message || '2FA verification failed.' };
  }
}

export async function resendAdminTwoFactorEmail(
  preAuthToken: string
): Promise<{ success: boolean; message?: string; error?: string; retryAfterSeconds?: number }> {
  try {
    const { ok, data } = await apiFetch('/api/auth/2fa/resend-email', {
      method: 'POST',
      body: JSON.stringify({ preAuthToken }),
    });
    return {
      success: ok && !!data.success,
      message: data.message,
      error: data.error,
      retryAfterSeconds: data.retryAfterSeconds,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to resend 2FA code.' };
  }
}

export async function requestPasswordResetOtp(
  email: string
): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  maskedEmail?: string;
  smtpConfigured?: boolean;
  usedFirebaseReset?: boolean;
}> {
  try {
    // Prefer Firebase Authentication's built-in secure password-reset email first
    const fbRes = await sendFirebasePasswordReset(email);
    if (fbRes.usedFirebase) {
      return {
        success: fbRes.success,
        message: fbRes.message || undefined,
        error: fbRes.error,
        usedFirebaseReset: true,
      };
    }

    // Fallback to backend Worker/Express /api/auth/forgot-password if Firebase email/password provider isn't enabled yet
    const { ok, data } = await apiFetch('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    return {
      success: ok && !!data.success,
      message: data.message,
      error: data.error,
      maskedEmail: data.maskedEmail,
      smtpConfigured: data.smtpConfigured,
      usedFirebaseReset: false,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to request password reset.' };
  }
}

export async function confirmPasswordResetWithOtp(payload: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const { ok, data } = await apiFetch('/api/auth/reset-password-otp', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      success: ok && !!data.success,
      message: data.message,
      error: data.error,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to reset password.' };
  }
}

export async function verifyShareLink(
  token: string,
  password?: string
): Promise<{
  success: boolean;
  requiresPassword?: boolean;
  linkName?: string;
  assignedRole?: AccessRole;
  session?: AuthSession;
  error?: string;
}> {
  try {
    const { ok, data } = await apiFetch('/api/auth/verify-share', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    });

    if (ok && data.success && data.user) {
      return {
        success: true,
        session: {
          user: data.user,
          expiresAt: data.expiresAt || new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
          isGuestShare: true,
        },
      };
    }

    return {
      success: false,
      requiresPassword: !!data.requiresPassword,
      linkName: data.linkName,
      assignedRole: data.assignedRole,
      error: data.error || 'Failed to verify share invitation.',
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Verification service unreachable.' };
  }
}

export async function logoutUser() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore network error on logout
  }
  clearLegacyAuthStorage();
}

// -------------------------------------------------------------
// USER MANAGEMENT & VERIFICATION API CALLS (ADMIN ONLY)
// -------------------------------------------------------------
export async function fetchUsers(): Promise<UserAccount[]> {
  try {
    const { ok, data } = await apiFetch('/api/users');
    if (ok && data.success) return data.users || [];
  } catch {
    // Ignore
  }
  return [];
}

export async function createUser(userData: {
  username: string;
  email: string;
  fullName: string;
  role: AccessRole;
  department: string;
  password: string;
  requireVerification?: boolean;
}): Promise<{ success: boolean; user?: UserAccount; error?: string }> {
  try {
    const { ok, data } = await apiFetch('/api/users', {
      method: 'POST',
      body: JSON.stringify(userData),
    });
    if (ok && data.success) return { success: true, user: data.user };
    return { success: false, error: data.error || 'Failed to create user' };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function resetUserPassword(
  userId: string,
  newPassword: string
): Promise<{ success: boolean; error?: string; message?: string }> {
  try {
    const { ok, data } = await apiFetch('/api/users/reset-password', {
      method: 'POST',
      body: JSON.stringify({ userId, newPassword }),
    });
    if (ok && data.success) return { success: true, message: data.message };
    return { success: false, error: data.error || 'Failed to reset password' };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function toggleUserStatus(
  userId: string,
  status: 'Active' | 'Suspended',
  role?: AccessRole
): Promise<{ success: boolean; user?: UserAccount; error?: string }> {
  try {
    const { ok, data } = await apiFetch('/api/users/status', {
      method: 'POST',
      body: JSON.stringify({ userId, status, role }),
    });
    return { success: ok && !!data.success, user: data.user, error: data.error };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function deleteUser(userId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { ok, data } = await apiFetch(`/api/users/${userId}`, { method: 'DELETE' });
    return { success: ok && !!data.success, error: data.error };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function adminSendVerificationOtp(
  userId: string
): Promise<{ success: boolean; message?: string; error?: string; smtpConfigured?: boolean }> {
  try {
    const { ok, data } = await apiFetch(`/api/users/${userId}/send-verification`, {
      method: 'POST',
    });
    return {
      success: ok && !!data.success,
      message: data.message,
      error: data.error,
      smtpConfigured: data.smtpConfigured,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function adminSetUserVerification(
  userId: string,
  emailVerified: boolean
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  try {
    const { ok, data } = await apiFetch(`/api/users/${userId}/verification`, {
      method: 'POST',
      body: JSON.stringify({ emailVerified }),
    });
    return {
      success: ok && !!data.success,
      user: data.user,
      message: data.message,
      error: data.error,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function adminSetUserApproval(
  userId: string,
  approvalStatus: ApprovalStatus
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  try {
    const { ok, data } = await apiFetch(`/api/users/${userId}/approval`, {
      method: 'POST',
      body: JSON.stringify({ approvalStatus }),
    });
    return {
      success: ok && !!data.success,
      user: data.user,
      message: data.message,
      error: data.error,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function adminUnlockUser(
  userId: string
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  try {
    const { ok, data } = await apiFetch(`/api/users/${userId}/unlock`, {
      method: 'POST',
    });
    return {
      success: ok && !!data.success,
      user: data.user,
      message: data.message,
      error: data.error,
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

// -------------------------------------------------------------
// ADMIN SECURITY CENTER API CALLS
// -------------------------------------------------------------
export interface SecurityOverview {
  totalUsers: number;
  verifiedCount: number;
  pendingVerifyCount: number;
  pendingApprovalCount?: number;
  inactiveCount: number;
  lockedCount: number;
  unackAlertsCount: number;
  smtpConfigured: boolean;
  config: {
    requireEmailVerification: boolean;
    requireAdminApproval?: boolean;
    enforceAdmin2FA?: boolean;
  };
}

export async function fetchSecurityOverview(): Promise<SecurityOverview | null> {
  try {
    const { ok, data } = await apiFetch('/api/admin/security/overview');
    if (ok && data.success) return data.overview;
  } catch {
    // Ignore
  }
  return null;
}

export async function fetchLoginHistory(): Promise<LoginHistoryEntry[]> {
  try {
    const { ok, data } = await apiFetch('/api/admin/security/history');
    if (ok && data.success) return data.history || [];
  } catch {
    // Ignore
  }
  return [];
}

export async function fetchSecurityAlerts(): Promise<SecurityAlert[]> {
  try {
    const { ok, data } = await apiFetch('/api/admin/security/alerts');
    if (ok && data.success) return data.alerts || [];
  } catch {
    // Ignore
  }
  return [];
}

export async function acknowledgeAlert(alertId: string): Promise<boolean> {
  try {
    const { ok, data } = await apiFetch(`/api/admin/security/alerts/${alertId}/ack`, {
      method: 'POST',
    });
    return ok && !!data.success;
  } catch {
    return false;
  }
}

export async function fetchSecurityLogs(): Promise<SecurityActivityLog[]> {
  try {
    const { ok, data } = await apiFetch('/api/admin/security/logs');
    if (ok && data.success) return data.logs || [];
  } catch {
    // Ignore
  }
  return [];
}

export async function updateSecurityPolicy(partial: {
  requireEmailVerification?: boolean;
  requireAdminApproval?: boolean;
  enforceAdmin2FA?: boolean;
}): Promise<{ success: boolean; config?: SecurityOverview['config']; error?: string }> {
  try {
    const { ok, data } = await apiFetch('/api/admin/security/config', {
      method: 'POST',
      body: JSON.stringify(partial),
    });
    return { success: ok && !!data.success, config: data.config, error: data.error };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

// -------------------------------------------------------------
// SHARED ACCESS LINKS API CALLS
// -------------------------------------------------------------
export async function fetchShareLinks(): Promise<SharedAccessLink[]> {
  try {
    const { ok, data } = await apiFetch('/api/shares');
    if (ok && data.success) return data.shares || [];
  } catch {
    // Ignore
  }
  return [];
}

export async function createShareLink(payload: {
  name: string;
  assignedRole: AccessRole;
  isPasswordProtected: boolean;
  password?: string;
  expiresDuration: '24h' | '3d' | '7d' | '30d' | 'never';
  maxUses?: number;
  createdBy: string;
}): Promise<{ success: boolean; share?: SharedAccessLink; error?: string }> {
  try {
    const { ok, data } = await apiFetch('/api/shares', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (ok && data.success) return { success: true, share: data.share };
    return { success: false, error: data.error || 'Failed to create share link' };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function toggleShareLinkRevoke(
  shareId: string
): Promise<{ success: boolean; status?: string; error?: string }> {
  try {
    const { ok, data } = await apiFetch(`/api/shares/${shareId}/revoke`, { method: 'POST' });
    if (ok && data.success) return { success: true, status: data.status };
    return { success: false, error: data.error };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function deleteShareLink(shareId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { ok, data } = await apiFetch(`/api/shares/${shareId}`, { method: 'DELETE' });
    return { success: ok && !!data.success, error: data.error };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

// -------------------------------------------------------------
// LOGO VALIDATOR & PROCESSOR
// -------------------------------------------------------------
export function validateAndProcessLogoFile(file: File): Promise<{
  valid: boolean;
  error?: string;
  dataUrl?: string;
  dimensions?: { width: number; height: number };
  sizeKb?: number;
}> {
  return new Promise((resolve) => {
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      return resolve({
        valid: false,
        error: 'Unsupported image format. Please upload PNG, JPG, SVG, or WebP.',
      });
    }

    const maxBytes = 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      return resolve({
        valid: false,
        error: `File size (${(file.size / 1024 / 1024).toFixed(1)}MB) exceeds the 5MB maximum limit.`,
      });
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (file.type === 'image/svg+xml') {
        try {
          const commaIdx = dataUrl.indexOf(',');
          const payload = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
          const decoded = /;base64,/i.test(dataUrl) ? atob(payload) : decodeURIComponent(payload);
          if (/<script\b|\bon[a-z]+\s*=|javascript:|<foreignObject\b/i.test(decoded)) {
            return resolve({
              valid: false,
              error: 'SVG logo contains disallowed active content. Please upload a clean SVG, PNG, JPG, or WebP image.',
            });
          }
        } catch {
          return resolve({
            valid: false,
            error: 'Could not validate SVG image file.',
          });
        }
        resolve({
          valid: true,
          dataUrl,
          sizeKb: Math.round(file.size / 1024),
          dimensions: { width: 240, height: 60 },
        });
      } else {
        const img = new Image();
        img.onload = () => {
          resolve({
            valid: true,
            dataUrl,
            sizeKb: Math.round(file.size / 1024),
            dimensions: { width: img.naturalWidth, height: img.naturalHeight },
          });
        };
        img.onerror = () => {
          resolve({ valid: false, error: 'Failed to render image preview.' });
        };
        img.src = dataUrl;
      }
    };
    reader.onerror = () => {
      resolve({ valid: false, error: 'Could not read image file.' });
    };
    reader.readAsDataURL(file);
  });
}

// Legacy stubs (kept disabled for safety)
export interface DemoAccountInfo {
  username: string;
  role: AccessRole;
  label: string;
  department: string;
}

export async function toggleDemoMode(): Promise<{ success: boolean; error?: string }> {
  return { success: false, error: 'Demo mode has been disabled for production security.' };
}
