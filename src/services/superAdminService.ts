import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  limit,
  addDoc,
} from 'firebase/firestore';
import type {
  UserAccount,
  RoleDefinition,
  SuperAdminOverview,
  FactoryProfileSummary,
  SheetSyncQueueItem,
  SheetSyncConfig,
  PartialPermissionMatrix,
  LoginHistoryEntry,
  SecurityActivityLog,
  SecurityAlert,
  AccountStatus,
} from '../types/audit';
import { getFirebaseAuth, getFirebaseDb } from './firebaseClient';
import { buildDefaultPermissionsForRole } from './authService';

const DEFAULT_ROLES: RoleDefinition[] = [
  {
    id: 'super-admin',
    name: 'Super Admin',
    description: 'Full control over users, roles, approvals, jobs, and compliance data.',
    isSystem: true,
    isProtected: true,
    permissions: buildDefaultPermissionsForRole('Super Admin'),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'manager',
    name: 'Manager',
    description: 'Manage audits, checklists, CAPA approvals, reports, and factory profile updates.',
    isSystem: true,
    isProtected: true,
    permissions: buildDefaultPermissionsForRole('Manager'),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'executive-officer',
    name: 'Executive / Officer',
    description: 'Conduct audits, update checklists, and manage CAPA records.',
    isSystem: true,
    isProtected: true,
    permissions: buildDefaultPermissionsForRole('Executive / Officer'),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'top-management',
    name: 'Top Management',
    description: 'Read-only executive dashboard access with report export privileges.',
    isSystem: true,
    isProtected: true,
    permissions: buildDefaultPermissionsForRole('Top Management'),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

function docToUser(data: any): UserAccount {
  return {
    id: data.uid,
    username: data.username || '',
    email: data.email || '',
    fullName: data.fullName || '',
    role: data.role || 'Executive / Officer',
    requestedRole: data.requestedRole || data.role || 'Executive / Officer',
    department: data.department || '',
    designation: data.designation || '',
    requestedFactoryName: data.factoryName || '',
    assignedFactoryIds: Array.isArray(data.assignedFactoryIds) ? data.assignedFactoryIds : [],
    permissionOverrides: data.permissionOverrides,
    effectivePermissions: buildDefaultPermissionsForRole(data.role || 'Executive / Officer'),
    status: data.status || 'Pending',
    statusReason: data.statusReason,
    emailVerified: Boolean(data.emailVerified),
    approvalStatus: data.approvalStatus || 'Pending',
    isPrimarySuperAdmin: Boolean(data.isPrimarySuperAdmin),
    createdAt: data.createdAt,
    lastLoginAt: data.lastLoginAt,
  };
}

async function writeAdminLog(action: string, targetUserId: string | undefined, details: string) {
  try {
    const auth = getFirebaseAuth();
    const db = getFirebaseDb();
    await addDoc(collection(db, 'securityLogs'), {
      actorId: auth.currentUser?.uid || '',
      actorUsername: auth.currentUser?.email || 'super-admin',
      actorRole: 'Super Admin',
      action,
      targetUserId: targetUserId || '',
      details: details.slice(0, 500),
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Ignore non-fatal log errors
  }
}

export async function fetchSuperAdminUsers(params?: {
  search?: string;
  role?: string;
  status?: string;
  approval?: string;
  factory?: string;
}): Promise<UserAccount[]> {
  const db = getFirebaseDb();
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(200)));
    let users = snap.docs.map((d) => docToUser(d.data()));
    if (params?.search) {
      const q = params.search.trim().toLowerCase();
      users = users.filter(
        (u) =>
          u.fullName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.requestedFactoryName || '').toLowerCase().includes(q)
      );
    }
    if (params?.role && params.role !== 'all') {
      users = users.filter((u) => u.role === params.role);
    }
    if (params?.status && params.status !== 'all') {
      users = users.filter((u) => u.status === params.status);
    }
    if (params?.approval && params.approval !== 'all') {
      users = users.filter((u) => u.approvalStatus === params.approval);
    }
    if (params?.factory && params.factory !== 'all') {
      users = users.filter((u) => (u.requestedFactoryName || '') === params.factory);
    }
    return users;
  } catch {
    return [];
  }
}

export async function fetchSuperAdminOverview(): Promise<SuperAdminOverview | null> {
  try {
    const [users, factories] = await Promise.all([
      fetchSuperAdminUsers(),
      fetchSuperAdminFactories(),
    ]);
    const roleCounts = new Map<string, number>();
    users.forEach((u) => {
      const r = u.role || 'Executive / Officer';
      roleCounts.set(r, (roleCounts.get(r) || 0) + 1);
    });
    return {
      totalRegistered: users.length,
      activeUsers: users.filter((u) => u.status === 'Active').length,
      inactiveUsers: users.filter((u) => u.status === 'Inactive').length,
      suspendedUsers: users.filter((u) => u.status === 'Suspended').length,
      pendingApproval: users.filter((u) => u.approvalStatus === 'Pending').length,
      approvedUsers: users.filter((u) => u.approvalStatus === 'Approved').length,
      rejectedUsers: users.filter((u) => u.approvalStatus === 'Rejected' || u.status === 'Rejected').length,
      registeredFactories: factories.length,
      totalSuperAdmins: users.filter((u) => u.role === 'Super Admin').length,
      roleDistribution: Array.from(roleCounts.entries()).map(([role, count]) => ({ role, count })),
      pendingSyncCount: 0,
      failedSyncCount: 0,
      syncedCount: 0,
      smtpConfigured: true,
    };
  } catch {
    return null;
  }
}

export async function approveUserRegistration(
  userId: string,
  payload: { role: string; assignedFactoryIds?: string[]; factoryName?: string }
): Promise<{ success: boolean; user?: UserAccount; queueItem?: SheetSyncQueueItem; message?: string; error?: string }> {
  const db = getFirebaseDb();
  const ref = doc(db, 'users', userId);
  try {
    const now = new Date().toISOString();
    await updateDoc(ref, {
      role: payload.role,
      approvalStatus: 'Approved',
      status: 'Active',
      ...(payload.assignedFactoryIds ? { assignedFactoryIds: payload.assignedFactoryIds } : {}),
      ...(payload.factoryName ? { factoryName: payload.factoryName } : {}),
      updatedAt: now,
    });
    const updated = await getDoc(ref);
    await writeAdminLog('USER_APPROVED', userId, `Approved user with role ${payload.role}.`);
    return {
      success: true,
      user: updated.exists() ? docToUser(updated.data()) : undefined,
      message: 'User approved successfully.',
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Approval failed.' };
  }
}

export async function rejectUserRegistration(
  userId: string,
  reason?: string
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  const db = getFirebaseDb();
  const ref = doc(db, 'users', userId);
  try {
    await updateDoc(ref, {
      approvalStatus: 'Rejected',
      status: 'Rejected',
      statusReason: (reason || 'Registration declined by administrator.').slice(0, 300),
      updatedAt: new Date().toISOString(),
    });
    const updated = await getDoc(ref);
    await writeAdminLog('USER_REJECTED', userId, reason || 'Registration rejected.');
    return {
      success: true,
      user: updated.exists() ? docToUser(updated.data()) : undefined,
      message: 'User registration rejected.',
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Rejection failed.' };
  }
}

export async function updateUserRole(
  userId: string,
  role: string
): Promise<{ success: boolean; user?: UserAccount; queueItem?: SheetSyncQueueItem; message?: string; error?: string }> {
  const db = getFirebaseDb();
  const ref = doc(db, 'users', userId);
  try {
    await updateDoc(ref, { role, updatedAt: new Date().toISOString() });
    const updated = await getDoc(ref);
    await writeAdminLog('ROLE_UPDATED', userId, `Updated user role to ${role}.`);
    return {
      success: true,
      user: updated.exists() ? docToUser(updated.data()) : undefined,
      message: 'User role updated.',
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update role.' };
  }
}

export async function updateUserPermissions(
  userId: string,
  permissionOverrides: PartialPermissionMatrix
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  const db = getFirebaseDb();
  const ref = doc(db, 'users', userId);
  try {
    await updateDoc(ref, { permissionOverrides, updatedAt: new Date().toISOString() });
    const updated = await getDoc(ref);
    await writeAdminLog('PERMISSIONS_UPDATED', userId, 'Updated user permission overrides.');
    return {
      success: true,
      user: updated.exists() ? docToUser(updated.data()) : undefined,
      message: 'Permissions updated.',
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update permissions.' };
  }
}

export async function updateUserFactories(
  userId: string,
  assignedFactoryIds: string[],
  factoryName?: string
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  const db = getFirebaseDb();
  const ref = doc(db, 'users', userId);
  try {
    await updateDoc(ref, {
      assignedFactoryIds: assignedFactoryIds.slice(0, 20),
      ...(factoryName ? { factoryName: factoryName.slice(0, 160) } : {}),
      updatedAt: new Date().toISOString(),
    });
    const updated = await getDoc(ref);
    return {
      success: true,
      user: updated.exists() ? docToUser(updated.data()) : undefined,
      message: 'Factory assignments updated.',
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update factories.' };
  }
}

export async function updateUserAccountStatus(
  userId: string,
  status: AccountStatus,
  reason?: string
): Promise<{ success: boolean; user?: UserAccount; queueItem?: SheetSyncQueueItem; message?: string; error?: string }> {
  const db = getFirebaseDb();
  const ref = doc(db, 'users', userId);
  try {
    await updateDoc(ref, {
      status,
      ...(status === 'Active'
        ? { approvalStatus: 'Approved' }
        : status === 'Rejected'
          ? { approvalStatus: 'Rejected' }
          : {}),
      ...(reason ? { statusReason: reason.slice(0, 300) } : {}),
      updatedAt: new Date().toISOString(),
    });
    const updated = await getDoc(ref);
    await writeAdminLog('STATUS_UPDATED', userId, `Updated user status to ${status}.`);
    return {
      success: true,
      user: updated.exists() ? docToUser(updated.data()) : undefined,
      message: `Account status updated to ${status}.`,
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to update status.' };
  }
}

export async function fetchRoles(): Promise<RoleDefinition[]> {
  const db = getFirebaseDb();
  try {
    const snap = await getDocs(query(collection(db, 'roles'), limit(50)));
    if (snap.empty) return DEFAULT_ROLES;
    return snap.docs.map((d) => d.data() as RoleDefinition);
  } catch {
    return DEFAULT_ROLES;
  }
}

export async function createRoleApi(payload: {
  name: string;
  description?: string;
  permissions: RoleDefinition['permissions'];
}): Promise<{ success: boolean; role?: RoleDefinition; error?: string }> {
  const db = getFirebaseDb();
  const id = payload.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64) || `role-${Date.now()}`;
  const now = new Date().toISOString();
  const role: RoleDefinition = {
    id,
    name: payload.name.trim().slice(0, 80),
    description: (payload.description || '').trim().slice(0, 300),
    isSystem: false,
    isProtected: false,
    permissions: payload.permissions,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'roles', id), role);
    return { success: true, role };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Could not create role.' };
  }
}

export async function updateRoleApi(
  roleId: string,
  payload: {
    name?: string;
    description?: string;
    permissions?: RoleDefinition['permissions'];
  }
): Promise<{ success: boolean; role?: RoleDefinition; message?: string; error?: string }> {
  const db = getFirebaseDb();
  const ref = doc(db, 'roles', roleId);
  try {
    await updateDoc(ref, {
      ...(payload.name ? { name: payload.name.trim().slice(0, 80) } : {}),
      ...(payload.description !== undefined ? { description: payload.description.trim().slice(0, 300) } : {}),
      ...(payload.permissions ? { permissions: payload.permissions } : {}),
      updatedAt: new Date().toISOString(),
    });
    const updated = await getDoc(ref);
    return { success: true, role: updated.data() as RoleDefinition, message: 'Role updated.' };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Could not update role.' };
  }
}

export async function deleteRoleApi(
  roleId: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  const db = getFirebaseDb();
  try {
    await deleteDoc(doc(db, 'roles', roleId));
    return { success: true, message: 'Role deleted.' };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Could not delete role.' };
  }
}

export async function fetchSuperAdminFactories(): Promise<FactoryProfileSummary[]> {
  const db = getFirebaseDb();
  try {
    const snap = await getDocs(query(collection(db, 'factoryProfiles'), limit(100)));
    return snap.docs.map((d) => {
      const f = d.data() as any;
      return {
        ownerUserId: f.ownerUserId || d.id,
        ownerName: f.contactPerson || 'Factory Owner',
        ownerEmail: f.contactEmail || '',
        ownerRole: 'Manager',
        factoryName: f.factoryName || 'Unnamed Factory',
        companyName: f.companyName || '',
        factoryLogo: f.factoryLogo || '',
        factoryAddress: f.factoryAddress || '',
        contactPerson: f.contactPerson || '',
        contactEmail: f.contactEmail || '',
        contactPhone: f.contactPhone || '',
        department: f.department || '',
        registrationNumber: f.registrationNumber || '',
        isoCertifications: f.isoCertifications || '',
        updatedAt: f.updatedAt || '',
        assignedUsersCount: 0,
        auditsCount: 0,
      };
    });
  } catch {
    return [];
  }
}

export async function fetchSuperAdminActivity(): Promise<{
  logs: SecurityActivityLog[];
  loginHistory: LoginHistoryEntry[];
  alerts: SecurityAlert[];
}> {
  const db = getFirebaseDb();
  try {
    const snap = await getDocs(query(collection(db, 'securityLogs'), limit(100)));
    const logs = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SecurityActivityLog, 'id'>) }))
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
    return { logs, loginHistory: [], alerts: [] };
  } catch {
    return { logs: [], loginHistory: [], alerts: [] };
  }
}

export async function fetchSheetsQueueState(): Promise<{
  headers: string[];
  config: SheetSyncConfig;
  stats: { pendingSyncCount: number; failedSyncCount: number; syncedCount: number; total: number };
  items: SheetSyncQueueItem[];
} | null> {
  const db = getFirebaseDb();
  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'googleSheetsSync'));
    const config: SheetSyncConfig = snap.exists()
      ? (snap.data() as SheetSyncConfig)
      : {
          spreadsheetId: '',
          spreadsheetTitle: '',
          spreadsheetUrl: '',
          sheetTabName: 'Approved Users',
          autoSyncEnabled: false,
        };
    return {
      headers: [],
      config,
      stats: { pendingSyncCount: 0, failedSyncCount: 0, syncedCount: 0, total: 0 },
      items: [],
    };
  } catch {
    return null;
  }
}

export async function saveSheetsConfig(partial: Partial<SheetSyncConfig>): Promise<{
  success: boolean;
  config?: SheetSyncConfig;
  error?: string;
}> {
  const db = getFirebaseDb();
  try {
    await setDoc(doc(db, 'systemConfig', 'googleSheetsSync'), partial, { merge: true });
    const snap = await getDoc(doc(db, 'systemConfig', 'googleSheetsSync'));
    return { success: true, config: snap.data() as SheetSyncConfig };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to save Sheets config.' };
  }
}

export async function enqueueAllApprovedForSheets(): Promise<{
  success: boolean;
  message?: string;
  items?: SheetSyncQueueItem[];
  stats?: { pendingSyncCount: number; failedSyncCount: number; syncedCount: number; total: number };
  error?: string;
}> {
  return {
    success: true,
    message: 'Approved users are synced directly from Firebase Firestore.',
    items: [],
    stats: { pendingSyncCount: 0, failedSyncCount: 0, syncedCount: 0, total: 0 },
  };
}

export async function acknowledgeSheetsQueueResults(
  _results: { registrationId: string; status: 'synced' | 'failed'; error?: string }[]
): Promise<{
  success: boolean;
  config?: SheetSyncConfig;
  items?: SheetSyncQueueItem[];
  stats?: { pendingSyncCount: number; failedSyncCount: number; syncedCount: number; total: number };
}> {
  return {
    success: true,
    items: [],
    stats: { pendingSyncCount: 0, failedSyncCount: 0, syncedCount: 0, total: 0 },
  };
}
