import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendEmailVerification,
  updateProfile,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  deleteUser as deleteFirebaseAuthUser,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  getDocs,
  limit,
  runTransaction,
  addDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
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
  PermissionMatrix,
} from '../types/audit';
import { DEFAULT_FACTORY_SETTINGS } from '../data/defaultSettings';
import {
  getFirebaseAuth,
  getFirebaseDb,
  getFirebaseFunctions,
  ensureFirestoreOnline,
  isFirestoreOfflineError,
  isFirestoreDatabaseMissingError,
  isFirebaseConfigReady,
  resolvedFirebaseConfig,
  DEFAULT_FIRESTORE_DATABASE_ID,
  mapFirebaseAuthError,
  sendFirebasePasswordReset,
  handleFirestoreError,
  OperationType,
} from './firebaseClient';

// Trusted initial Primary Super Admin email (enforced strictly alongside token email_verified == true in firestore.rules)
const BOOTSTRAPPED_ADMIN_EMAIL = 'robin.hossain.ok@gmail.com';

// Prevents onAuthStateChanged from reading users/{uid} before registration transaction finishes writing it
let registrationInProgress = false;

const STORAGE_KEYS = {
  LEGACY_AUTH_TOKEN: 'sweater_audit_auth_token_v2',
  LEGACY_AUTH_USER: 'sweater_audit_auth_user_v2',
  LEGACY_SETTINGS: 'sweater_audit_factory_settings_v2',
  LEGACY_AUDITS: 'sweater_audit_records_v2',
  PROFILE_PREFIX: 'total_qms_profile_',
};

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

export function clearUserScopedProfileCache(userId?: string) {
  try {
    localStorage.removeItem(STORAGE_KEYS.LEGACY_SETTINGS);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_AUDITS);
    if (userId) {
      localStorage.removeItem(`${STORAGE_KEYS.PROFILE_PREFIX}${userId}`);
    }
  } catch {
    // Ignore storage errors
  }
}

export function validateUsernameFormat(username: string): string | null {
  const clean = username.trim().toLowerCase();
  if (clean.length < 3 || clean.length > 32) {
    return 'Username must be between 3 and 32 characters.';
  }
  if (!/^[a-z0-9._-]+$/.test(clean)) {
    return 'Username may only contain lowercase letters, numbers, dots (.), underscores (_), and hyphens (-).';
  }
  return null;
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one number.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character (e.g. @, #, !, $).';
  }
  return null;
}

export function buildDefaultPermissionsForRole(role: string): PermissionMatrix {
  const r = (role || '').trim().toLowerCase();
  const none = { view: false, create: false, edit: false, delete: false, approve: false, export: false };
  const full = { view: true, create: true, edit: true, delete: true, approve: true, export: true };

  if (r === 'super admin') {
    return {
      dashboard: full,
      audits: full,
      checklists: full,
      capa: full,
      iso: full,
      reports: full,
      factories: full,
      users: full,
      roles: full,
      system: full,
    };
  }
  if (r === 'manager') {
    const manage = { view: true, create: true, edit: true, delete: false, approve: true, export: true };
    return {
      dashboard: manage,
      audits: manage,
      checklists: manage,
      capa: manage,
      iso: manage,
      reports: manage,
      factories: { view: true, create: false, edit: true, delete: false, approve: false, export: true },
      users: none,
      roles: none,
      system: none,
    };
  }
  if (r === 'top management') {
    const viewExport = { view: true, create: false, edit: false, delete: false, approve: false, export: true };
    return {
      dashboard: viewExport,
      audits: viewExport,
      checklists: { view: true, create: false, edit: false, delete: false, approve: false, export: false },
      capa: viewExport,
      iso: viewExport,
      reports: viewExport,
      factories: { view: true, create: false, edit: false, delete: false, approve: false, export: false },
      users: none,
      roles: none,
      system: none,
    };
  }
  // Executive / Officer default
  const exec = { view: true, create: true, edit: true, delete: false, approve: false, export: true };
  return {
    dashboard: { view: true, create: false, edit: false, delete: false, approve: false, export: false },
    audits: exec,
    checklists: exec,
    capa: exec,
    iso: { view: true, create: false, edit: false, delete: false, approve: false, export: false },
    reports: { view: true, create: false, edit: false, delete: false, approve: false, export: true },
    factories: { view: true, create: false, edit: false, delete: false, approve: false, export: false },
    users: none,
    roles: none,
    system: none,
  };
}

interface FirestoreUserDoc {
  uid: string;
  fullName: string;
  username: string;
  factoryName: string;
  department?: string;
  designation?: string;
  email: string;
  role: string;
  requestedRole?: string;
  status: 'Active' | 'Pending' | 'Inactive' | 'Suspended' | 'Rejected';
  approvalStatus: ApprovalStatus;
  isPrimarySuperAdmin: boolean;
  emailVerified: boolean;
  assignedFactoryIds?: string[];
  permissionOverrides?: Record<string, any>;
  statusReason?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

function mapDocToUserAccount(data: FirestoreUserDoc): UserAccount {
  return {
    id: data.uid,
    username: data.username,
    email: data.email,
    fullName: data.fullName,
    role: data.role,
    requestedRole: data.requestedRole || data.role,
    department: data.department || '',
    designation: data.designation || '',
    requestedFactoryName: data.factoryName || '',
    assignedFactoryIds: Array.isArray(data.assignedFactoryIds) ? data.assignedFactoryIds : [],
    permissionOverrides: data.permissionOverrides,
    effectivePermissions: buildDefaultPermissionsForRole(data.role),
    status: data.status,
    statusReason: data.statusReason,
    emailVerified: Boolean(data.emailVerified),
    approvalStatus: data.approvalStatus,
    isPrimarySuperAdmin: Boolean(data.isPrimarySuperAdmin),
    createdAt: data.createdAt,
    lastLoginAt: data.lastLoginAt,
  };
}

function buildSessionFromAccount(account: UserAccount): AuthSession {
  return {
    user: account,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    isGuestShare: false,
  };
}

async function logSecurityEvent(event: {
  actorId?: string;
  actorUsername: string;
  actorRole?: string;
  action: string;
  targetUserId?: string;
  targetUsername?: string;
  details: string;
}) {
  try {
    const db = getFirebaseDb();
    await addDoc(collection(db, 'securityLogs'), {
      ...event,
      details: event.details.slice(0, 500),
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Non-blocking audit log write
  }
}

export interface LoginFlowResponse {
  success: boolean;
  session?: AuthSession;
  requiresEmailVerification?: boolean;
  approvalPending?: boolean;
  accountBlocked?: boolean;
  maskedEmail?: string;
  emailVerified?: boolean;
  message?: string;
  error?: string;
  needsCloudFunction?: boolean;
}

export async function fetchAuthStatus(): Promise<SecuritySystemStatus> {
  const ready = isFirebaseConfigReady();
  return {
    smtpConfigured: ready,
    emailConfigured: ready,
    emailService: ready ? 'none' : 'none',
    apiUnreachable: !ready,
    requireAdminApproval: true,
    requireEmailVerification: true,
    enforceAdmin2FA: false,
    hasAnyAdmin: true,
    bootstrapRequired: false,
    bootstrapCompleted: true,
    bootstrapRequiresToken: false,
  };
}

/**
 * Loads and synchronizes the signed-in Firebase user's Firestore profile.
 * Handles email verification syncing and trusted admin email bootstrap strictly after email verification.
 */
async function loadAndResolveUserSession(fbUser: FirebaseUser): Promise<{
  session?: AuthSession;
  account?: UserAccount;
  requiresEmailVerification?: boolean;
  approvalPending?: boolean;
  accountBlocked?: boolean;
  error?: string;
}> {
  const auth = getFirebaseAuth();
  if (!auth.currentUser || auth.currentUser.uid !== fbUser.uid) {
    return {};
  }

  const db = getFirebaseDb();
  const userRef = doc(db, 'users', fbUser.uid);

  let snap;
  try {
    await ensureFirestoreOnline(db);
    snap = await getDoc(userRef);
  } catch (error) {
    if (isFirestoreDatabaseMissingError(error)) {
      const activeDb = resolvedFirebaseConfig.firestoreDatabaseId || DEFAULT_FIRESTORE_DATABASE_ID;
      return {
        error:
          `The Firestore database (${activeDb}) could not be found for this Firebase project. Please verify it exists in Firebase Console and deploy firestore.rules.`,
      };
    }
    if (isFirestoreOfflineError(error)) {
      // Single retry from server after re-enabling network to recover from transient iframe/proxy drops
      try {
        await new Promise((r) => setTimeout(r, 600));
        await ensureFirestoreOnline(db);
        snap = await getDocFromServer(userRef);
      } catch (retryError) {
        if (isFirestoreDatabaseMissingError(retryError)) {
          const activeDb = resolvedFirebaseConfig.firestoreDatabaseId || DEFAULT_FIRESTORE_DATABASE_ID;
          return {
            error:
              `The Firestore database (${activeDb}) could not be found for this Firebase project. Please verify it exists in Firebase Console and deploy firestore.rules.`,
          };
        }
        if (isFirestoreOfflineError(retryError)) {
          return {
            error:
              'Unable to reach Firebase Firestore right now. Please check your internet connection (or disable strict ad/tracker blockers) and try again.',
          };
        }
        handleFirestoreError(retryError, OperationType.GET, `users/${fbUser.uid}`);
      }
    } else {
      handleFirestoreError(error, OperationType.GET, `users/${fbUser.uid}`);
    }
  }

  const email = (fbUser.email || '').trim().toLowerCase();
  const isBootstrappedAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL && fbUser.emailVerified === true;
  const now = new Date().toISOString();

  if (!snap.exists()) {
    if (isBootstrappedAdmin) {
      const adminUsername = (email.split('@')[0] || 'superadmin').replace(/[^a-z0-9._-]/g, '').slice(0, 32) || 'superadmin';
      const newAdminDoc: FirestoreUserDoc = {
        uid: fbUser.uid,
        fullName: fbUser.displayName || 'Primary Super Admin',
        username: adminUsername,
        factoryName: 'Total QMS Head Office',
        department: 'Quality Assurance / QMS',
        designation: 'Primary Super Admin',
        email,
        role: 'Super Admin',
        requestedRole: 'Super Admin',
        status: 'Active',
        approvalStatus: 'Approved',
        isPrimarySuperAdmin: true,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      };
      try {
        await setDoc(userRef, newAdminDoc);
        const unameRef = doc(db, 'usernames', adminUsername);
        const unameSnap = await getDoc(unameRef);
        if (!unameSnap.exists()) {
          await setDoc(unameRef, { uid: fbUser.uid, username: adminUsername, createdAt: now });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}`);
      }
      const account = mapDocToUserAccount(newAdminDoc);
      return { session: buildSessionFromAccount(account), account };
    }

    return {
      error: 'Your user profile record was not found in Firestore. Please complete registration or contact the administrator.',
    };
  }

  let data = snap.data() as FirestoreUserDoc;

  // Enforce email verification before allowing workspace access
  if (!fbUser.emailVerified) {
    return {
      requiresEmailVerification: true,
      account: mapDocToUserAccount(data),
    };
  }

  // Upgrade bootstrapped owner email strictly when Firebase Auth confirms email_verified == true
  if (isBootstrappedAdmin && (data.role !== 'Super Admin' || !data.isPrimarySuperAdmin || data.status !== 'Active' || data.approvalStatus !== 'Approved')) {
    await fbUser.getIdToken(true).catch(() => {});
    const patch = {
      role: 'Super Admin',
      isPrimarySuperAdmin: true,
      status: 'Active' as const,
      approvalStatus: 'Approved' as const,
      emailVerified: true,
      updatedAt: now,
      lastLoginAt: now,
    };
    try {
      await updateDoc(userRef, patch);
      data = { ...data, ...patch };
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${fbUser.uid}`);
    }
  } else if (!data.emailVerified && fbUser.emailVerified) {
    // Sync verified email flag from Firebase Auth token into Firestore (refresh JWT so rules see email_verified == true)
    try {
      await fbUser.getIdToken(true);
      await updateDoc(userRef, {
        emailVerified: true,
        updatedAt: now,
        lastLoginAt: now,
      });
      data = { ...data, emailVerified: true, updatedAt: now, lastLoginAt: now };
    } catch (err) {
      console.warn('Could not sync emailVerified flag:', err);
    }
  } else {
    // Best-effort lastLoginAt update (non-blocking)
    updateDoc(userRef, { lastLoginAt: now, updatedAt: now }).catch(() => {});
  }

  const account = mapDocToUserAccount(data);

  if (data.status === 'Suspended' || data.status === 'Inactive' || data.status === 'Rejected' || data.approvalStatus === 'Rejected') {
    return {
      accountBlocked: true,
      account,
      error:
        data.statusReason ||
        `Your account is currently ${data.status}. Please contact the administrator.`,
    };
  }

  if (data.approvalStatus !== 'Approved' || data.status !== 'Active') {
    return {
      approvalPending: true,
      account,
    };
  }

  return {
    session: buildSessionFromAccount(account),
    account,
  };
}

/**
 * Restores active session on initial load / page refresh using Firebase Auth persistence.
 */
export async function checkActiveSession(): Promise<AuthSession | null> {
  const auth = getFirebaseAuth();
  const fbUser = await new Promise<FirebaseUser | null>((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      unsub();
      resolve(user);
    });
  });
  if (!fbUser) return null;
  try {
    await fbUser.reload();
    const resolved = await loadAndResolveUserSession(fbUser);
    return resolved.session || null;
  } catch {
    return null;
  }
}

export function subscribeToAuthState(
  onChange: (state: {
    session: AuthSession | null;
    pendingVerificationEmail: string | null;
    pendingApprovalUser: UserAccount | null;
    blockedReason: string | null;
    loading: boolean;
  }) => void
): () => void {
  const auth = getFirebaseAuth();
  return onAuthStateChanged(auth, async (fbUser) => {
    if (registrationInProgress) return;

    if (!fbUser) {
      onChange({
        session: null,
        pendingVerificationEmail: null,
        pendingApprovalUser: null,
        blockedReason: null,
        loading: false,
      });
      return;
    }

    try {
      await fbUser.reload();
      if (!auth.currentUser || auth.currentUser.uid !== fbUser.uid || registrationInProgress) {
        return;
      }
      const resolved = await loadAndResolveUserSession(fbUser);
      if (resolved.session) {
        onChange({
          session: resolved.session,
          pendingVerificationEmail: null,
          pendingApprovalUser: null,
          blockedReason: null,
          loading: false,
        });
      } else if (resolved.requiresEmailVerification) {
        onChange({
          session: null,
          pendingVerificationEmail: fbUser.email || '',
          pendingApprovalUser: null,
          blockedReason: null,
          loading: false,
        });
      } else if (resolved.approvalPending && resolved.account) {
        onChange({
          session: null,
          pendingVerificationEmail: null,
          pendingApprovalUser: resolved.account,
          blockedReason: null,
          loading: false,
        });
      } else if (resolved.accountBlocked) {
        onChange({
          session: null,
          pendingVerificationEmail: null,
          pendingApprovalUser: null,
          blockedReason: resolved.error || 'Account access is restricted.',
          loading: false,
        });
      } else {
        onChange({
          session: null,
          pendingVerificationEmail: null,
          pendingApprovalUser: null,
          blockedReason: resolved.error || null,
          loading: false,
        });
      }
    } catch (err) {
      const activeDb = resolvedFirebaseConfig.firestoreDatabaseId || DEFAULT_FIRESTORE_DATABASE_ID;
      const msg = isFirestoreDatabaseMissingError(err)
        ? `The Firestore database (${activeDb}) could not be found for this Firebase project. Please verify it exists in Firebase Console and deploy firestore.rules.`
        : isFirestoreOfflineError(err)
          ? 'Unable to reach Firebase Firestore right now. Please check your internet connection (or disable strict ad/tracker blockers) and try again.'
          : mapFirebaseAuthError(err);
      onChange({
        session: null,
        pendingVerificationEmail: null,
        pendingApprovalUser: null,
        blockedReason: msg,
        loading: false,
      });
    }
  });
}

/**
 * Checks username availability via the secure Firebase Cloud Function if deployed.
 * Never queries private user collections directly when unauthenticated.
 */
export async function checkUsernameAvailability(
  username: string
): Promise<{ checked: boolean; available?: boolean; error?: string }> {
  const clean = username.trim().toLowerCase();
  const formatErr = validateUsernameFormat(clean);
  if (formatErr) {
    return { checked: true, available: false, error: formatErr };
  }
  try {
    const functions = getFirebaseFunctions();
    const checkFn = httpsCallable<{ username: string }, { available: boolean }>(
      functions,
      'checkUsernameAvailability'
    );
    const res = await checkFn({ username: clean });
    return { checked: true, available: Boolean(res.data?.available) };
  } catch {
    // Cloud Function may not be deployed yet — atomic Firestore transaction still enforces uniqueness on submit
    return { checked: false };
  }
}

/**
 * Registers a new user with Firebase Auth, atomically claims a unique username in Firestore,
 * creates their non-admin Pending profile under users/{uid}, and sends an email verification link.
 */
export async function registerUserAccount(
  payload: {
    fullName: string;
    username: string;
    email: string;
    factoryName: string;
    department?: string;
    designation?: string;
    requestedRole?: string;
    password: string;
  },
  language: 'EN' | 'BN' = 'EN'
): Promise<LoginFlowResponse> {
  const fullName = payload.fullName.trim();
  const username = payload.username.trim().toLowerCase();
  const email = payload.email.trim().toLowerCase();
  const factoryName = payload.factoryName.trim();
  const department = (payload.department || '').trim().slice(0, 120);
  const designation = (payload.designation || '').trim().slice(0, 120);
  const allowedRoles = ['Manager', 'Executive / Officer', 'Top Management'];
  const requestedRole = allowedRoles.includes(payload.requestedRole || '')
    ? (payload.requestedRole as string)
    : 'Executive / Officer';

  if (fullName.length < 2 || fullName.length > 120) {
    return { success: false, error: 'Full Name must be between 2 and 120 characters.' };
  }
  const usernameErr = validateUsernameFormat(username);
  if (usernameErr) {
    return { success: false, error: usernameErr };
  }
  if (!factoryName || factoryName.length > 160) {
    return { success: false, error: 'Factory Name is required (max 160 characters).' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { success: false, error: 'Please enter a valid email address.' };
  }
  const passErr = validatePasswordStrength(payload.password);
  if (passErr) {
    return { success: false, error: passErr };
  }

  const auth = getFirebaseAuth();
  const db = getFirebaseDb();
  let createdFbUser: FirebaseUser | null = null;

  registrationInProgress = true;
  try {
    await setPersistence(auth, browserSessionPersistence);
    const cred = await createUserWithEmailAndPassword(auth, email, payload.password);
    createdFbUser = cred.user;

    const now = new Date().toISOString();
    const userDoc: FirestoreUserDoc = {
      uid: cred.user.uid,
      fullName,
      username,
      factoryName,
      department,
      designation,
      email,
      role: requestedRole,
      requestedRole,
      status: 'Pending',
      approvalStatus: 'Pending',
      isPrimarySuperAdmin: false,
      emailVerified: false,
      createdAt: now,
      updatedAt: now,
    };

    const usernameRef = doc(db, 'usernames', username);
    const userRef = doc(db, 'users', cred.user.uid);

    await ensureFirestoreOnline(db);

    // Atomic username uniqueness reservation + user profile creation
    await runTransaction(db, async (tx) => {
      const existingUsername = await tx.get(usernameRef);
      if (existingUsername.exists()) {
        throw new Error('USERNAME_TAKEN');
      }
      tx.set(usernameRef, {
        uid: cred.user.uid,
        username,
        createdAt: now,
      });
      tx.set(userRef, userDoc);
    });

    // Save display name in Firebase Auth profile
    await updateProfile(cred.user, { displayName: fullName }).catch(() => {});

    // Send Firebase Auth email verification link
    await sendEmailVerification(cred.user);

    await logSecurityEvent({
      actorId: cred.user.uid,
      actorUsername: username,
      actorRole: requestedRole,
      action: 'USER_REGISTERED',
      targetUserId: cred.user.uid,
      targetUsername: username,
      details: `New account registered for ${factoryName}. Verification email sent; pending Super Admin approval.`,
    });

    return {
      success: true,
      requiresEmailVerification: true,
      maskedEmail: email,
      message:
        language === 'BN'
          ? 'রেজিস্ট্রেশন সফল হয়েছে! আপনার ইমেইলে একটি ভেরিফিকেশন লিংক পাঠানো হয়েছে। অনুগ্রহ করে ইমেইলটি ভেরিফাই করুন এবং অ্যাডমিন অনুমোদনের জন্য অপেক্ষা করুন।'
          : 'Registration successful! A verification link has been sent to your email address. Please verify your email and then wait for Super Admin approval.',
    };
  } catch (err: any) {
    if (err?.message === 'USERNAME_TAKEN') {
      // Roll back the Firebase Auth user so the email isn't left orphaned
      if (createdFbUser) {
        await deleteFirebaseAuthUser(createdFbUser).catch(() => signOut(auth).catch(() => {}));
      }
      return {
        success: false,
        error:
          language === 'BN'
            ? 'এই ইউজারনেমটি ইতিমধ্যেই ব্যবহৃত হচ্ছে। অনুগ্রহ করে অন্য একটি ইউজারনেম বেছে নিন।'
            : 'That username is already taken. Please choose a different username.',
      };
    }

    // If profile creation failed after Auth signup, clean up orphaned Auth user if possible
    if (createdFbUser && !String(err?.code || '').startsWith('auth/')) {
      await deleteFirebaseAuthUser(createdFbUser).catch(() => signOut(auth).catch(() => {}));
    }

    return {
      success: false,
      error: mapFirebaseAuthError(err, language),
    };
  } finally {
    registrationInProgress = false;
  }
}

/**
 * Signs in using Email + Password directly via Firebase Auth,
 * or Username + Password via the secure server-side Cloud Function `resolveUsernameForLogin`.
 */
export async function loginWithCredentials(
  usernameOrEmail: string,
  password: string,
  rememberMe: boolean = false,
  language: 'EN' | 'BN' = 'EN'
): Promise<LoginFlowResponse> {
  const rawIdentifier = usernameOrEmail.trim();
  if (!rawIdentifier || !password) {
    return {
      success: false,
      error:
        language === 'BN'
          ? 'অনুগ্রহ করে ইমেইল/ইউজারনেম এবং পাসওয়ার্ড লিখুন।'
          : 'Please enter both your email/username and password.',
    };
  }

  let targetEmail = rawIdentifier.toLowerCase();

  // If caller provided a username (no '@'), resolve it strictly server-side via Cloud Function
  if (!targetEmail.includes('@')) {
    const formatErr = validateUsernameFormat(targetEmail);
    if (formatErr) {
      return {
        success: false,
        error:
          language === 'BN'
            ? 'অনুগ্রহ করে সঠিক ইমেইল অথবা ইউজারনেম লিখুন।'
            : 'Please enter a valid email address or username.',
      };
    }

    try {
      const functions = getFirebaseFunctions();
      const resolveFn = httpsCallable<{ username: string }, { email: string }>(
        functions,
        'resolveUsernameForLogin'
      );
      const result = await resolveFn({ username: targetEmail });
      if (!result.data?.email) {
        return {
          success: false,
          error:
            language === 'BN'
              ? 'ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়।'
              : 'Invalid username or password.',
        };
      }
      targetEmail = result.data.email.trim().toLowerCase();
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'functions/not-found' || code === 'functions/unauthenticated' || code === 'functions/invalid-argument') {
        return {
          success: false,
          error:
            language === 'BN'
              ? 'ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়।'
              : 'Invalid username or password.',
        };
      }
      if (code === 'functions/resource-exhausted') {
        return {
          success: false,
          error:
            language === 'BN'
              ? 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'
              : 'Too many login attempts. Please wait a few minutes and try again.',
        };
      }
      // Cloud Function not deployed / unavailable: be honest, NEVER expose private user lookup data publicly
      return {
        success: false,
        needsCloudFunction: true,
        error:
          language === 'BN'
            ? 'ইউজারনেম লগইনের জন্য Firebase Cloud Function (resolveUsernameForLogin) এখনো ডিপ্লয় করা হয়নি। অনুগ্রহ করে আপাতত আপনার ইমেইল ঠিকানা দিয়ে লগইন করুন।'
            : 'Username sign-in requires the Firebase Cloud Function (resolveUsernameForLogin) to be deployed. Please sign in using your email address for now.',
      };
    }
  }

  const auth = getFirebaseAuth();
  try {
    await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
    const cred = await signInWithEmailAndPassword(auth, targetEmail, password);
    await cred.user.reload();

    const resolved = await loadAndResolveUserSession(cred.user);

    if (resolved.requiresEmailVerification) {
      return {
        success: false,
        requiresEmailVerification: true,
        maskedEmail: cred.user.email || targetEmail,
        message:
          language === 'BN'
            ? 'লগইন করার আগে অনুগ্রহ করে আপনার ইমেইল ঠিকানাটি ভেরিফাই করুন। আপনার ইনবক্সের ভেরিফিকেশন লিংকে ক্লিক করুন।'
            : 'Please verify your email address before signing in. Open the verification link sent to your inbox, then click Refresh Status.',
      };
    }

    if (resolved.accountBlocked) {
      await signOut(auth).catch(() => {});
      return {
        success: false,
        accountBlocked: true,
        error: resolved.error || 'Your account access has been restricted. Please contact the administrator.',
      };
    }

    if (resolved.approvalPending) {
      return {
        success: false,
        approvalPending: true,
        emailVerified: true,
        maskedEmail: cred.user.email || targetEmail,
        message:
          language === 'BN'
            ? 'আপনার ইমেইল ভেরিফাই হয়েছে! অ্যাকাউন্টটি বর্তমানে সুপার অ্যাডমিনের অনুমোদনের অপেক্ষায় রয়েছে।'
            : 'Your email is verified! Your account is currently pending Super Admin approval before workspace access is granted.',
      };
    }

    if (resolved.session) {
      await logSecurityEvent({
        actorId: cred.user.uid,
        actorUsername: resolved.session.user.username,
        actorRole: resolved.session.user.role,
        action: 'LOGIN_SUCCESS',
        details: 'Signed in via Firebase Authentication.',
      });
      return {
        success: true,
        session: resolved.session,
      };
    }

    return {
      success: false,
      error: resolved.error || 'Could not load your user profile.',
    };
  } catch (err) {
    return {
      success: false,
      error: mapFirebaseAuthError(err, language),
    };
  }
}

export async function resendVerificationEmail(
  language: 'EN' | 'BN' = 'EN'
): Promise<{ success: boolean; message?: string; error?: string }> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) {
    return {
      success: false,
      error:
        language === 'BN'
          ? 'পুনরায় ভেরিফিকেশন লিংক পাঠাতে অনুগ্রহ করে আবার সাইন ইন করুন।'
          : 'Please sign in first to resend your verification email.',
    };
  }
  try {
    await sendEmailVerification(user);
    return {
      success: true,
      message:
        language === 'BN'
          ? 'নতুন ভেরিফিকেশন লিংক আপনার ইমেইলে পাঠানো হয়েছে।'
          : 'A fresh verification link has been sent to your email address. Please check your inbox and spam folder.',
    };
  } catch (err) {
    return {
      success: false,
      error: mapFirebaseAuthError(err, language),
    };
  }
}

export async function refreshVerificationAndStatus(
  language: 'EN' | 'BN' = 'EN'
): Promise<LoginFlowResponse> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) {
    return {
      success: false,
      error: 'No active account found. Please sign in.',
    };
  }
  try {
    await user.reload();
    await user.getIdToken(true);
    const resolved = await loadAndResolveUserSession(user);
    if (resolved.session) {
      return { success: true, session: resolved.session };
    }
    if (resolved.requiresEmailVerification) {
      return {
        success: false,
        requiresEmailVerification: true,
        maskedEmail: user.email || '',
        error:
          language === 'BN'
            ? 'আপনার ইমেইল এখনো ভেরিফাই হয়নি। অনুগ্রহ করে ইমেইলের লিংকে ক্লিক করে আবার চেষ্টা করুন।'
            : 'Your email address is not verified yet. Please click the link in your inbox, then try again.',
      };
    }
    if (resolved.approvalPending) {
      return {
        success: false,
        approvalPending: true,
        emailVerified: true,
        maskedEmail: user.email || '',
        message:
          language === 'BN'
            ? 'ইমেইল সফলভাবে ভেরিফাই হয়েছে! আপনার অ্যাকাউন্ট এখনো সুপার অ্যাডমিনের অনুমোদনের অপেক্ষায় আছে।'
            : 'Email verified successfully! Your account is still awaiting Super Admin approval.',
      };
    }
    return {
      success: false,
      accountBlocked: resolved.accountBlocked,
      error: resolved.error || 'Could not refresh account status.',
    };
  } catch (err) {
    return { success: false, error: mapFirebaseAuthError(err, language) };
  }
}

export async function requestPasswordReset(
  email: string,
  language: 'EN' | 'BN' = 'EN'
): Promise<{ success: boolean; message?: string; error?: string }> {
  const res = await sendFirebasePasswordReset(email, language);
  return { success: res.success, message: res.message, error: res.error };
}

export async function logoutUser(): Promise<void> {
  const auth = getFirebaseAuth();
  clearLegacyAuthStorage();
  try {
    await signOut(auth);
  } catch {
    // Ignore sign-out errors
  }
}

// -------------------------------------------------------------
// USER-SCOPED FACTORY PROFILE & AUDIT FIRESTORE SERVICES
// -------------------------------------------------------------
export async function fetchUserFactoryProfile(): Promise<{
  exists: boolean;
  profile: FactorySettings | null;
}> {
  const auth = getFirebaseAuth();
  const uid = auth.currentUser?.uid;
  if (!uid) return { exists: false, profile: null };
  const db = getFirebaseDb();
  const path = `factoryProfiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'factoryProfiles', uid));
    if (snap.exists()) {
      const profile = snap.data() as FactorySettings;
      localStorage.setItem(`${STORAGE_KEYS.PROFILE_PREFIX}${uid}`, JSON.stringify(profile));
      return { exists: true, profile };
    }
    return { exists: false, profile: null };
  } catch (err) {
    console.warn('Could not load factory profile:', err);
    try {
      const cached = localStorage.getItem(`${STORAGE_KEYS.PROFILE_PREFIX}${uid}`);
      if (cached) return { exists: true, profile: JSON.parse(cached) };
    } catch {
      // Ignore cache error
    }
    return { exists: false, profile: null };
  }
}

export async function saveUserFactoryProfile(
  profile: FactorySettings
): Promise<{ success: boolean; profile?: FactorySettings; error?: string }> {
  const auth = getFirebaseAuth();
  const uid = auth.currentUser?.uid;
  if (!uid) return { success: false, error: 'You must be signed in to save a factory profile.' };
  const db = getFirebaseDb();
  const now = new Date().toISOString();
  const sanitized: FactorySettings = {
    ...DEFAULT_FACTORY_SETTINGS,
    ...profile,
    ownerUserId: uid,
    factoryName: (profile.factoryName || '').trim().slice(0, 160),
    factoryAddress: (profile.factoryAddress || '').trim().slice(0, 400),
    contactPerson: (profile.contactPerson || '').trim().slice(0, 120),
    contactEmail: (profile.contactEmail || '').trim().slice(0, 160),
    contactPhone: (profile.contactPhone || '').trim().slice(0, 60),
    department: (profile.department || '').trim().slice(0, 120),
    registrationNumber: (profile.registrationNumber || '').trim().slice(0, 120),
    headOfQMS: (profile.headOfQMS || '').trim().slice(0, 120),
    isoCertifications: (profile.isoCertifications || '').trim().slice(0, 300),
    factoryLogo: (profile.factoryLogo || '').slice(0, 400000),
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'factoryProfiles', uid), sanitized, { merge: false });
    localStorage.setItem(`${STORAGE_KEYS.PROFILE_PREFIX}${uid}`, JSON.stringify(sanitized));
    return { success: true, profile: sanitized };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to save factory profile.',
    };
  }
}

export async function updateServerFactorySettings(
  settings: FactorySettings
): Promise<{ success: boolean; settings?: FactorySettings; error?: string }> {
  const res = await saveUserFactoryProfile(settings);
  return { success: res.success, settings: res.profile, error: res.error };
}

export async function fetchUserAudits(): Promise<AuditRecord[]> {
  const auth = getFirebaseAuth();
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const db = getFirebaseDb();
  try {
    const q = query(collection(db, 'audits'), where('ownerUserId', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AuditRecord);
  } catch (err) {
    console.warn('Could not fetch audits from Firestore:', err);
    return [];
  }
}

export async function saveUserAudit(
  audit: AuditRecord
): Promise<{ success: boolean; audit?: AuditRecord; error?: string }> {
  const auth = getFirebaseAuth();
  const uid = auth.currentUser?.uid;
  if (!uid) return { success: false, error: 'You must be signed in to save an audit.' };
  const db = getFirebaseDb();
  const safeId = (audit.id || `AUD-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const stamped: AuditRecord = {
    ...audit,
    id: safeId,
    ownerUserId: uid,
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'audits', safeId), stamped, { merge: true });
    return { success: true, audit: stamped };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to save audit.' };
  }
}

export async function deleteUserAudit(auditId: string): Promise<{ success: boolean; error?: string }> {
  const db = getFirebaseDb();
  try {
    await deleteDoc(doc(db, 'audits', auditId));
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to delete audit.' };
  }
}

// -------------------------------------------------------------
// IMAGE / LOGO VALIDATION UTILITY (Preserved)
// -------------------------------------------------------------
export function validateAndProcessLogoFile(file: File): Promise<{
  valid: boolean;
  dataUrl?: string;
  error?: string;
  sizeKb?: number;
  dimensions?: { width: number; height: number };
}> {
  return new Promise((resolve) => {
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      resolve({ valid: false, error: 'Please upload a PNG, JPG, or WEBP image file.' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      resolve({ valid: false, error: 'Logo file size must be under 2 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => resolve({ valid: false, error: 'Failed to read image file.' });
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve({ valid: false, error: 'Invalid image file.' });
      img.onload = () => {
        const maxDim = 400;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ valid: false, error: 'Unable to process image in browser.' });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/png', 0.9);
        const sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
        resolve({ valid: true, dataUrl, sizeKb, dimensions: { width, height } });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// -------------------------------------------------------------
// ADMIN / ACCESS MANAGEMENT HELPERS (Firestore-Backed)
// -------------------------------------------------------------
export interface SecurityOverview {
  totalUsers: number;
  verifiedCount: number;
  pendingVerifyCount: number;
  activeUsers: number;
  inactiveCount: number;
  suspendedUsers: number;
  pendingApprovalUsers: number;
  lockedCount: number;
  unackAlertsCount: number;
  smtpConfigured: boolean;
  config: {
    requireEmailVerification: boolean;
    requireAdminApproval: boolean;
    enforceAdmin2FA: boolean;
    demoModeEnabled: boolean;
  };
}

export async function fetchUsers(): Promise<UserAccount[]> {
  const db = getFirebaseDb();
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs.map((d) => mapDocToUserAccount(d.data() as FirestoreUserDoc));
  } catch {
    return [];
  }
}

export async function createUser(_payload: any): Promise<{ success: boolean; user?: UserAccount; error?: string }> {
  return {
    success: false,
    error: 'New accounts should register via the Firebase Registration page so they verify their own email and choose their own password.',
  };
}

export async function resetUserPassword(
  emailOrId: string,
  _newPassword?: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  if (emailOrId.includes('@')) {
    return requestPasswordReset(emailOrId);
  }
  return {
    success: false,
    error: 'Password resets are sent via Firebase Authentication email links. Please trigger reset using the user email address.',
  };
}

export async function toggleUserStatus(
  userId: string,
  statusOrActive: boolean | string
): Promise<{ success: boolean; user?: UserAccount; error?: string }> {
  const db = getFirebaseDb();
  const nextStatus =
    typeof statusOrActive === 'boolean'
      ? statusOrActive
        ? 'Active'
        : 'Suspended'
      : statusOrActive;
  try {
    await updateDoc(doc(db, 'users', userId), {
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
    const updated = await getDoc(doc(db, 'users', userId));
    return {
      success: true,
      user: updated.exists() ? mapDocToUserAccount(updated.data() as FirestoreUserDoc) : undefined,
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update status.' };
  }
}

export async function deleteUser(userId: string): Promise<{ success: boolean; error?: string }> {
  const db = getFirebaseDb();
  try {
    await deleteDoc(doc(db, 'users', userId));
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to delete user profile.' };
  }
}

export async function adminSendVerificationOtp(_userId: string): Promise<{ success: boolean; message?: string; error?: string; smtpConfigured?: boolean }> {
  return {
    success: false,
    smtpConfigured: true,
    error: 'Email verification uses Firebase Authentication links. Ask the user to sign in and click "Resend Verification Email".',
  };
}

export async function adminSetUserVerification(
  userId: string,
  verified: boolean
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  const db = getFirebaseDb();
  try {
    await updateDoc(doc(db, 'users', userId), { emailVerified: verified, updatedAt: new Date().toISOString() });
    const updated = await getDoc(doc(db, 'users', userId));
    return {
      success: true,
      user: updated.exists() ? mapDocToUserAccount(updated.data() as FirestoreUserDoc) : undefined,
      message: verified ? 'User marked as email verified.' : 'User marked as unverified.',
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update verification state.' };
  }
}

export async function adminSetUserApproval(
  userId: string,
  approvalStatus: ApprovalStatus
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  const db = getFirebaseDb();
  try {
    await updateDoc(doc(db, 'users', userId), {
      approvalStatus,
      status: approvalStatus === 'Approved' ? 'Active' : approvalStatus === 'Rejected' ? 'Rejected' : 'Pending',
      updatedAt: new Date().toISOString(),
    });
    const updated = await getDoc(doc(db, 'users', userId));
    return {
      success: true,
      user: updated.exists() ? mapDocToUserAccount(updated.data() as FirestoreUserDoc) : undefined,
      message: `Approval status updated to ${approvalStatus}.`,
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update approval.' };
  }
}

export async function adminUnlockUser(userId: string): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  const res = await toggleUserStatus(userId, true);
  return { ...res, message: res.success ? 'User account unlocked and set Active.' : undefined };
}

export async function fetchSecurityOverview(): Promise<SecurityOverview | null> {
  const users = await fetchUsers();
  return {
    totalUsers: users.length,
    verifiedCount: users.filter((u) => u.emailVerified).length,
    pendingVerifyCount: users.filter((u) => !u.emailVerified).length,
    activeUsers: users.filter((u) => u.status === 'Active').length,
    inactiveCount: users.filter((u) => u.status === 'Suspended' || u.status === 'Inactive').length,
    suspendedUsers: users.filter((u) => u.status === 'Suspended').length,
    pendingApprovalUsers: users.filter((u) => u.approvalStatus === 'Pending').length,
    lockedCount: 0,
    unackAlertsCount: 0,
    smtpConfigured: isFirebaseConfigReady(),
    config: {
      requireEmailVerification: true,
      requireAdminApproval: true,
      enforceAdmin2FA: false,
      demoModeEnabled: false,
    },
  };
}

export async function fetchLoginHistory(): Promise<LoginHistoryEntry[]> {
  return [];
}

export async function fetchSecurityAlerts(): Promise<SecurityAlert[]> {
  return [];
}

export async function acknowledgeAlert(_alertId: string): Promise<{ success: boolean }> {
  return { success: true };
}

export async function fetchSecurityLogs(): Promise<SecurityActivityLog[]> {
  const db = getFirebaseDb();
  try {
    const snap = await getDocs(query(collection(db, 'securityLogs'), limit(100)));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SecurityActivityLog, 'id'>) }))
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  } catch {
    return [];
  }
}

export async function updateSecurityPolicy(partial: any): Promise<{
  success: boolean;
  config?: SecurityOverview['config'];
  error?: string;
}> {
  return {
    success: true,
    config: {
      requireEmailVerification: true,
      requireAdminApproval: Boolean(partial?.requireAdminApproval ?? true),
      enforceAdmin2FA: false,
      demoModeEnabled: false,
    },
  };
}

export async function fetchShareLinks(): Promise<SharedAccessLink[]> {
  return [];
}

export async function createShareLink(_payload: any): Promise<{
  success: boolean;
  error?: string;
  share?: SharedAccessLink;
}> {
  return {
    success: false,
    error: 'Guest share links are disabled in Firebase Auth mode. Ask colleagues to register with their verified email.',
  };
}

export async function toggleShareLinkRevoke(_shareId: string): Promise<{ success: boolean; error?: string }> {
  return { success: false, error: 'Share links are disabled in Firebase Auth mode.' };
}

export async function deleteShareLink(_shareId: string): Promise<{ success: boolean; error?: string }> {
  return { success: false, error: 'Share links are disabled in Firebase Auth mode.' };
}

export async function verifyShareLink(_token: string, _passcode?: string): Promise<LoginFlowResponse> {
  return { success: false, error: 'Guest share links are disabled. Please sign in with your Firebase account.' };
}
