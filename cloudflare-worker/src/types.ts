export interface Env {
  DB: D1Database;
  APP_NAME?: string;
  ALLOWED_ORIGINS?: string;
  EMAILJS_SERVICE_ID?: string;
  EMAILJS_TEMPLATE_ID?: string;
  EMAILJS_PUBLIC_KEY?: string;
  EMAILJS_PRIVATE_KEY?: string;
  OTP_HMAC_SECRET?: string;
  SESSION_SECRET?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_DATABASE_ID?: string;
  FIREBASE_WEB_API_KEY?: string;
  BOOTSTRAP_SETUP_TOKEN?: string;
  OTP_EXPIRY_MINUTES?: string;
  OTP_RESEND_COOLDOWN_SECONDS?: string;
  OTP_MAX_VERIFY_ATTEMPTS?: string;
  OTP_MAX_SENDS_PER_WINDOW?: string;
  SEND_LOGIN_NOTIFICATION?: string;
}

export type OtpPurpose = 'email_verify' | 'login_verify' | 'password_reset';

export type AccessRole =
  | 'Super Admin'
  | 'Manager'
  | 'Executive / Officer'
  | 'Top Management';

export interface DbUserRow {
  id: string;
  registration_id: string | null;
  firebase_uid: string | null;
  username: string;
  email: string;
  full_name: string;
  role: string;
  requested_role: string | null;
  department: string;
  designation: string;
  requested_factory_name: string;
  assigned_factory_ids_json: string;
  password_hash: string;
  salt: string;
  hash_algorithm: string;
  status: 'Active' | 'Inactive' | 'Suspended' | 'Pending' | 'Rejected';
  status_reason: string | null;
  email_verified: number;
  email_verified_at: string | null;
  approval_status: 'Approved' | 'Pending' | 'Rejected';
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  is_primary_super_admin: number;
  failed_login_attempts: number;
  locked_until: number | null;
  created_at: string;
  updated_at: string | null;
  last_login_at: string | null;
}

export interface ClientUser {
  id: string;
  registrationId: string;
  firebaseUid?: string;
  username: string;
  email: string;
  fullName: string;
  role: string;
  requestedRole?: string;
  department: string;
  designation: string;
  requestedFactoryName: string;
  assignedFactoryIds: string[];
  status: 'Active' | 'Inactive' | 'Suspended' | 'Pending' | 'Rejected';
  emailVerified: boolean;
  emailVerifiedAt?: string;
  approvalStatus: 'Approved' | 'Pending' | 'Rejected';
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  isPrimarySuperAdmin: boolean;
  twoFactorEnabled: boolean;
  twoFactorMethod: 'none' | 'totp' | 'email';
  createdAt: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

export const PUBLIC_REGISTRATION_ROLES = [
  'Manager',
  'Executive / Officer',
  'Top Management',
] as const;

export const ALLOWED_ROLES = [
  'Super Admin',
  'Manager',
  'Executive / Officer',
  'Top Management',
] as const;
