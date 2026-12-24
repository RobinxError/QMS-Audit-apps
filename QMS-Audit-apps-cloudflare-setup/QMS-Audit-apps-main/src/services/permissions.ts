import {
  AppModule,
  PermissionAction,
  PermissionMatrix,
  AuthSession,
} from '../types/audit';

export const APP_MODULE_LABELS: { id: AppModule; label: string; description: string }[] = [
  { id: 'dashboard', label: 'Dashboard', description: 'Management KPIs and compliance summary' },
  { id: 'audits', label: 'Audits', description: 'Conduct audits, record observations & scores' },
  { id: 'checklists', label: 'Buyer Checklists', description: 'Manage buyer compliance checklists & uploads' },
  { id: 'capa', label: 'CAPA Management', description: 'Corrective & preventive action tracking' },
  { id: 'iso', label: 'ISO 9001 Matrix', description: 'ISO 9001:2015 clause alignment matrix' },
  { id: 'reports', label: 'Reports & Exports', description: 'Excel report center and official PDF reports' },
  { id: 'factories', label: 'Factory Profiles', description: 'Factory profile branding & configuration' },
  { id: 'users', label: 'User Management', description: 'View, approve, suspend & manage users' },
  { id: 'roles', label: 'Role & Permissions', description: 'Create roles and configure access matrices' },
  { id: 'system', label: 'System & Sync', description: 'Activity logs, overview & Google Sheets sync' },
];

export const PERMISSION_ACTIONS: { id: PermissionAction; label: string }[] = [
  { id: 'view', label: 'View' },
  { id: 'create', label: 'Create' },
  { id: 'edit', label: 'Edit' },
  { id: 'delete', label: 'Delete' },
  { id: 'approve', label: 'Approve' },
  { id: 'export', label: 'Export' },
];

export const PUBLIC_REGISTRATION_ROLES = [
  'Manager',
  'Executive / Officer',
  'Top Management',
] as const;

export function isSuperAdminRole(role?: string | null): boolean {
  if (!role) return false;
  return role.trim().toLowerCase() === 'super admin';
}

export function isUserSuperAdmin(user?: AuthSession['user'] | null): boolean {
  if (!user) return false;
  return isSuperAdminRole(user.role) && user.isPrimarySuperAdmin === true;
}

export function hasPermission(
  session: AuthSession | null | undefined,
  module: AppModule,
  action: PermissionAction
): boolean {
  if (!session?.user) return false;
  if (!session.isGuestShare && isUserSuperAdmin(session.user)) return true;

  const matrix: PermissionMatrix | undefined = session.user.effectivePermissions;
  if (matrix && matrix[module]) {
    return Boolean(matrix[module][action]);
  }

  // Safe fallback aligned strictly to the new 3 ordinary roles
  const r = (session.user.role || '').trim().toLowerCase();
  if (r === 'top management') {
    if (['users', 'roles', 'system'].includes(module)) return false;
    if (module === 'factories') return action === 'view';
    if (module === 'checklists') return action === 'view';
    return action === 'view' || action === 'export';
  }
  if (r === 'executive / officer') {
    if (['users', 'roles', 'system'].includes(module)) return false;
    if (module === 'factories' || module === 'iso' || module === 'dashboard') return action === 'view';
    if (module === 'reports') return action === 'view' || action === 'export';
    return action !== 'delete' && action !== 'approve';
  }
  if (r === 'manager') {
    if (['users', 'roles', 'system'].includes(module)) return false;
    if (module === 'factories') return action === 'view' || action === 'edit';
    return action !== 'delete';
  }
  return false;
}

export const canView = (session: AuthSession | null | undefined, module: AppModule) =>
  hasPermission(session, module, 'view');
export const canCreate = (session: AuthSession | null | undefined, module: AppModule) =>
  hasPermission(session, module, 'create');
export const canEdit = (session: AuthSession | null | undefined, module: AppModule) =>
  hasPermission(session, module, 'edit');
export const canDelete = (session: AuthSession | null | undefined, module: AppModule) =>
  hasPermission(session, module, 'delete');
export const canApprove = (session: AuthSession | null | undefined, module: AppModule) =>
  hasPermission(session, module, 'approve');
export const canExport = (session: AuthSession | null | undefined, module: AppModule) =>
  hasPermission(session, module, 'export');
