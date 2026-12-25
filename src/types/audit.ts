export type AuditResult = 'Compliant' | 'Non-Compliant' | 'Partially Compliant' | 'Not Applicable' | 'Not Verified';

export type RiskLevel = 'Minor' | 'Major' | 'Critical';

export type RequirementSource = 'Buyer' | 'ISO 9001' | 'Factory SOP' | 'Legal Requirement' | 'Internal QMS';

export type VerificationMethod = 
  | 'Physical Inspection' 
  | 'Document Verification' 
  | 'Record Review' 
  | 'Personnel Interview' 
  | 'Test Measurement';

export type CAPAStatus = 
  | 'Open' 
  | 'In Progress' 
  | 'Submitted for Verification' 
  | 'Verified & Closed' 
  | 'Rejected';

export type UserRole =
  | 'Super Admin'
  | 'Manager'
  | 'Executive / Officer'
  | 'Top Management';

export interface PhotoAttachment {
  id: string;
  url: string; // base64 or blob URL
  caption: string;
  evidenceNotes?: string;
  type: 'Before' | 'After' | 'Observation';
  questionId: string;
  findingId?: string;
  sectionName: string;
  auditorName: string;
  timestamp: string;
}

export interface ChecklistItem {
  id: string;
  question: string;
  questionBn?: string;
  sectionId: string;
  sectionName: string;
  buyer: string;
  source: RequirementSource;
  buyerClause?: string;
  isoClause?: string;
  acceptanceCriteria: string;
  verificationMethod: VerificationMethod;
  evidenceRequired: string;
  weight?: number; // 1 (normal), 2 (high risk), 3 (critical)
  isCritical: boolean; // Product safety, broken needle, pull test, child safety, etc.
  mandatoryPhoto?: boolean;
  sourceDocument?: string;
  sourceRowOrPage?: string;
  version?: string;
  approvalStatus?: 'Draft' | 'Approved' | 'Archived';
}

export interface AuditItemFinding {
  itemId: string;
  result: AuditResult;
  findingDescription: string;
  riskLevel: RiskLevel;
  naJustification?: string;
  photos: PhotoAttachment[];
  correctiveAction?: string;
  rootCause?: string;
  fiveWhys?: string[];
  preventiveAction?: string;
  responsiblePerson?: string;
  responsibleDepartment?: string;
  targetCompletionDate?: string;
  capaStatus: CAPAStatus;
  auditorRemarks?: string;
  verifiedBy?: string;
  verificationDate?: string;
  verificationNotes?: string;
  updatedAt: string;
}

export interface AuditSection {
  id: string;
  name: string;
  nameBn: string;
  description: string;
  defaultWeight: number;
  order: number;
  isMandatory: boolean;
}

export interface SectionScore {
  sectionId: string;
  sectionName: string;
  totalQuestions: number;
  applicableQuestions: number;
  assessedQuestions: number;
  compliantCount: number;
  partialCount: number;
  nonCompliantCount: number;
  naCount: number;
  notVerifiedCount: number;
  criticalCount: number;
  totalPointsEarned: number;
  maxApplicablePoints: number;
  scorePercentage: number | null; // null if Not Assessed
  status: 'RED' | 'YELLOW' | 'GREEN' | 'NOT_ASSESSED';
}

export interface AuditRecord {
  id: string;
  title: string;
  factoryName: string;
  factoryLocation: string;
  auditType: 'Internal QMS Audit' | 'Buyer Compliance Audit' | 'Pre-Shipment Audit' | 'Process Quality Audit';
  buyerName: string;
  checklistVersion: string;
  auditDate: string;
  auditTime: string;
  floor: string;
  module: string;
  line: string;
  orderOrPoNumber?: string;
  styleNumber?: string;
  yarnLotNumber?: string;
  leadAuditor: string;
  coAuditor?: string;
  auditedDepartments: string[];
  status: 'In Progress' | 'Completed' | 'Submitted for Review' | 'Approved & Published';
  overallScore: number | null;
  overallStatus: 'RED' | 'YELLOW' | 'GREEN' | 'NOT_ASSESSED';
  criticalFindingsCount: number;
  sectionScores: Record<string, SectionScore>;
  findings: Record<string, AuditItemFinding>; // keyed by itemId
  generalRemarks?: string;
  createdAt: string;
  updatedAt: string;
  ownerUserId?: string;
  approvedBy?: string;
  approvalDate?: string;
  reportVersions?: ReportVersion[];
}

export interface ReportVersion {
  id: string;
  versionNumber: string;
  generatedAt: string;
  generatedBy: string;
  filename: string;
  overallScore: number | null;
  overallStatus: 'RED' | 'YELLOW' | 'GREEN' | 'NOT_ASSESSED';
  criticalFindingsCount: number;
  openCapaCount: number;
  approvalStatus: 'Draft' | 'Submitted for Review' | 'Approved & Signed';
  fileSizeEstimate: string;
  notes?: string;
}

export interface ISOClauseInfo {
  clauseNumber: string;
  title: string;
  description: string;
  sweaterIndustryApplication: string;
}

export type AccessRole =
  | 'Super Admin'
  | 'Manager'
  | 'Executive / Officer'
  | 'Top Management'
  | string;

export type AppModule =
  | 'dashboard'
  | 'audits'
  | 'checklists'
  | 'capa'
  | 'iso'
  | 'reports'
  | 'factories'
  | 'users'
  | 'roles'
  | 'system';

export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export';

export interface ModulePermissions {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
  approve: boolean;
  export: boolean;
}

export type PermissionMatrix = Record<AppModule, ModulePermissions>;
export type PartialPermissionMatrix = Partial<Record<AppModule, Partial<ModulePermissions>>>;

export interface RoleDefinition {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  isProtected?: boolean;
  permissions: PermissionMatrix;
  createdAt: string;
  updatedAt: string;
  userCount?: number;
}

export interface FactorySettings {
  ownerUserId?: string;
  factoryName: string; // Required
  companyName?: string;
  factoryLogo: string; // Optional Base64 Data URL or hosted image URL
  factoryAddress: string;
  contactPerson?: string;
  contactEmail: string;
  contactPhone: string; // Contact Number
  department?: string;
  additionalInfo?: string;
  registrationNumber: string;
  taxIdOrTin?: string;
  website?: string;
  headOfQMS: string;
  generalManager?: string;
  tagline?: string;
  establishedYear?: string;
  totalWorkforce?: string;
  isoCertifications?: string;
  demoModeEnabled?: boolean;
  updatedAt: string;
}

export type ApprovalStatus = 'Approved' | 'Pending' | 'Rejected';

export type AccountStatus = 'Active' | 'Inactive' | 'Suspended' | 'Pending' | 'Rejected';

export type TwoFactorMethod = 'none' | 'totp' | 'email';

export interface UserAccount {
  id: string;
  registrationId?: string;
  username: string;
  email: string;
  fullName: string;
  role: AccessRole;
  requestedRole?: string;
  department: string;
  designation?: string;
  requestedFactoryName?: string;
  assignedFactoryIds?: string[];
  permissionOverrides?: PartialPermissionMatrix;
  effectivePermissions?: PermissionMatrix;
  status: AccountStatus;
  statusReason?: string;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  approvalStatus: ApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  isPrimarySuperAdmin?: boolean;
  twoFactorEnabled?: boolean;
  twoFactorMethod?: TwoFactorMethod;
  failedLoginAttempts?: number;
  lockedUntil?: string | null;
  createdAt: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

export interface SharedAccessLink {
  id: string;
  token: string;
  name: string;
  assignedRole: AccessRole;
  isPasswordProtected: boolean;
  expiresAt: string | null; // null = Never
  maxUses?: number;
  useCount: number;
  status: 'Active' | 'Revoked' | 'Expired';
  createdBy: string;
  createdAt: string;
  lastAccessedAt?: string;
}

export interface AuthSession {
  token?: string;
  user: {
    id: string;
    registrationId?: string;
    username: string;
    email: string;
    fullName: string;
    role: AccessRole;
    department: string;
    designation?: string;
    requestedFactoryName?: string;
    assignedFactoryIds?: string[];
    isPrimarySuperAdmin?: boolean;
    effectivePermissions?: PermissionMatrix;
    emailVerified?: boolean;
    approvalStatus?: ApprovalStatus;
    twoFactorEnabled?: boolean;
    twoFactorMethod?: TwoFactorMethod;
  };
  expiresAt: string;
  isGuestShare?: boolean;
}

export interface SheetSyncRowPayload {
  registrationId: string;
  fullName: string;
  username: string;
  emailAddress: string;
  factoryName: string;
  department: string;
  designation: string;
  assignedRole: string;
  registrationDate: string;
  approvalDate: string;
  accountStatus: string;
  approvedBy: string;
}

export interface SheetSyncQueueItem {
  id: string;
  userId: string;
  registrationId: string;
  action: 'approved' | 'role_changed' | 'status_changed' | 'manual_sync';
  payload: SheetSyncRowPayload;
  syncStatus: 'pending' | 'synced' | 'failed';
  attempts: number;
  lastAttemptAt?: string;
  syncedAt?: string;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SheetSyncConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetTabName: string;
  connectedByEmail?: string;
  connectedByName?: string;
  lastSyncedAt?: string;
  autoSyncEnabled: boolean;
}

export interface SuperAdminOverview {
  totalRegistered: number;
  activeUsers: number;
  inactiveUsers: number;
  suspendedUsers: number;
  pendingApproval: number;
  approvedUsers: number;
  rejectedUsers: number;
  registeredFactories: number;
  totalSuperAdmins: number;
  roleDistribution: { role: string; count: number }[];
  pendingSyncCount: number;
  failedSyncCount: number;
  syncedCount: number;
  smtpConfigured: boolean;
}

export interface FactoryProfileSummary {
  ownerUserId: string;
  ownerName: string;
  ownerEmail: string;
  ownerRole: string;
  factoryName: string;
  companyName?: string;
  factoryLogo?: string;
  factoryAddress?: string;
  contactPerson?: string;
  contactEmail?: string;
  contactPhone?: string;
  department?: string;
  registrationNumber?: string;
  isoCertifications?: string;
  updatedAt?: string;
  assignedUsersCount: number;
  auditsCount: number;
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

export interface SecuritySystemStatus {
  smtpConfigured: boolean;
  emailConfigured?: boolean;
  emailService?: 'emailjs' | 'smtp' | 'none';
  apiUnreachable?: boolean;
  requireAdminApproval: boolean;
  requireEmailVerification: boolean;
  enforceAdmin2FA: boolean;
  hasAnyAdmin: boolean;
  bootstrapRequired: boolean;
  bootstrapCompleted: boolean;
  bootstrapRequiresToken: boolean;
}

export interface QmsJobPosting {
  id: string;
  title: string;
  companyName: string;
  location: string;
  department: string;
  experience: string;
  salary?: string;
  deadline: string;
  description: string;
  applyUrl: string;
  status: 'draft' | 'published';
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
}
