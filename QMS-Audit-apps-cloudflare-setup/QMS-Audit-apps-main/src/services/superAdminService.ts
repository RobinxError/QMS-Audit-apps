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

async function apiJson<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(url, {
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

export async function fetchSuperAdminOverview(): Promise<SuperAdminOverview | null> {
  const { ok, data } = await apiJson('/api/super-admin/overview');
  return ok && data.success ? data.overview : null;
}

export async function fetchSuperAdminUsers(params?: {
  search?: string;
  role?: string;
  status?: string;
  approval?: string;
  factory?: string;
}): Promise<UserAccount[]> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set('search', params.search);
  if (params?.role && params.role !== 'all') qs.set('role', params.role);
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (params?.approval && params.approval !== 'all') qs.set('approval', params.approval);
  if (params?.factory && params.factory !== 'all') qs.set('factory', params.factory);
  const { ok, data } = await apiJson(`/api/super-admin/users${qs.toString() ? `?${qs}` : ''}`);
  return ok && data.success ? data.users || [] : [];
}

export async function approveUserRegistration(
  userId: string,
  payload: { role: string; assignedFactoryIds?: string[]; factoryName?: string }
): Promise<{ success: boolean; user?: UserAccount; queueItem?: SheetSyncQueueItem; message?: string; error?: string }> {
  const { ok, data } = await apiJson(`/api/super-admin/users/${encodeURIComponent(userId)}/approve`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return { success: ok && !!data.success, ...data };
}

export async function rejectUserRegistration(
  userId: string,
  reason?: string
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  const { ok, data } = await apiJson(`/api/super-admin/users/${encodeURIComponent(userId)}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  return { success: ok && !!data.success, ...data };
}

export async function updateUserRole(
  userId: string,
  role: string
): Promise<{ success: boolean; user?: UserAccount; queueItem?: SheetSyncQueueItem; message?: string; error?: string }> {
  const { ok, data } = await apiJson(`/api/super-admin/users/${encodeURIComponent(userId)}/role`, {
    method: 'PUT',
    body: JSON.stringify({ role }),
  });
  return { success: ok && !!data.success, ...data };
}

export async function updateUserPermissions(
  userId: string,
  permissionOverrides: PartialPermissionMatrix
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  const { ok, data } = await apiJson(`/api/super-admin/users/${encodeURIComponent(userId)}/permissions`, {
    method: 'PUT',
    body: JSON.stringify({ permissionOverrides }),
  });
  return { success: ok && !!data.success, ...data };
}

export async function updateUserFactories(
  userId: string,
  assignedFactoryIds: string[],
  factoryName?: string
): Promise<{ success: boolean; user?: UserAccount; message?: string; error?: string }> {
  const { ok, data } = await apiJson(`/api/super-admin/users/${encodeURIComponent(userId)}/factories`, {
    method: 'PUT',
    body: JSON.stringify({ assignedFactoryIds, factoryName }),
  });
  return { success: ok && !!data.success, ...data };
}

export async function updateUserAccountStatus(
  userId: string,
  status: AccountStatus,
  reason?: string
): Promise<{ success: boolean; user?: UserAccount; queueItem?: SheetSyncQueueItem; message?: string; error?: string }> {
  const { ok, data } = await apiJson(`/api/super-admin/users/${encodeURIComponent(userId)}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status, reason }),
  });
  return { success: ok && !!data.success, ...data };
}

export async function fetchRoles(): Promise<RoleDefinition[]> {
  const { ok, data } = await apiJson('/api/super-admin/roles');
  return ok && data.success ? data.roles || [] : [];
}

export async function createRoleApi(payload: {
  name: string;
  description?: string;
  permissions: RoleDefinition['permissions'];
}): Promise<{ success: boolean; role?: RoleDefinition; error?: string }> {
  const { ok, data } = await apiJson('/api/super-admin/roles', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return { success: ok && !!data.success, role: data.role, error: data.error };
}

export async function updateRoleApi(
  roleId: string,
  payload: {
    name?: string;
    description?: string;
    permissions?: RoleDefinition['permissions'];
  }
): Promise<{ success: boolean; role?: RoleDefinition; message?: string; error?: string }> {
  const { ok, data } = await apiJson(`/api/super-admin/roles/${encodeURIComponent(roleId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return { success: ok && !!data.success, ...data };
}

export async function deleteRoleApi(
  roleId: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  const { ok, data } = await apiJson(`/api/super-admin/roles/${encodeURIComponent(roleId)}`, {
    method: 'DELETE',
  });
  return { success: ok && !!data.success, ...data };
}

export async function fetchSuperAdminFactories(): Promise<FactoryProfileSummary[]> {
  const { ok, data } = await apiJson('/api/super-admin/factories');
  return ok && data.success ? data.factories || [] : [];
}

export async function fetchSuperAdminActivity(): Promise<{
  logs: SecurityActivityLog[];
  loginHistory: LoginHistoryEntry[];
  alerts: SecurityAlert[];
}> {
  const { ok, data } = await apiJson('/api/super-admin/activity');
  if (ok && data.success) {
    return {
      logs: data.logs || [],
      loginHistory: data.loginHistory || [],
      alerts: data.alerts || [],
    };
  }
  return { logs: [], loginHistory: [], alerts: [] };
}

export async function fetchSheetsQueueState(): Promise<{
  headers: string[];
  config: SheetSyncConfig;
  stats: { pendingSyncCount: number; failedSyncCount: number; syncedCount: number; total: number };
  items: SheetSyncQueueItem[];
} | null> {
  const { ok, data } = await apiJson('/api/super-admin/sheets-queue');
  return ok && data.success ? data : null;
}

export async function saveSheetsConfig(partial: Partial<SheetSyncConfig>): Promise<{
  success: boolean;
  config?: SheetSyncConfig;
  error?: string;
}> {
  const { ok, data } = await apiJson('/api/super-admin/sheets-config', {
    method: 'POST',
    body: JSON.stringify(partial),
  });
  return { success: ok && !!data.success, config: data.config, error: data.error };
}

export async function enqueueAllApprovedForSheets(): Promise<{
  success: boolean;
  message?: string;
  items?: SheetSyncQueueItem[];
  stats?: { pendingSyncCount: number; failedSyncCount: number; syncedCount: number; total: number };
  error?: string;
}> {
  const { ok, data } = await apiJson('/api/super-admin/sheets-queue/enqueue-all', {
    method: 'POST',
  });
  return { success: ok && !!data.success, ...data };
}

export async function acknowledgeSheetsQueueResults(
  results: { registrationId: string; status: 'synced' | 'failed'; error?: string }[]
): Promise<{
  success: boolean;
  config?: SheetSyncConfig;
  items?: SheetSyncQueueItem[];
  stats?: { pendingSyncCount: number; failedSyncCount: number; syncedCount: number; total: number };
}> {
  const { ok, data } = await apiJson('/api/super-admin/sheets-queue/ack', {
    method: 'POST',
    body: JSON.stringify({ results }),
  });
  return { success: ok && !!data.success, ...data };
}
