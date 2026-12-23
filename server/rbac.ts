import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { StoredUserRecord } from './security.ts';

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
}

export const ALL_MODULES: AppModule[] = [
  'dashboard',
  'audits',
  'checklists',
  'capa',
  'iso',
  'reports',
  'factories',
  'users',
  'roles',
  'system',
];

export const ALL_ACTIONS: PermissionAction[] = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'export',
];

export const SUPER_ADMIN_ROLE_NAME = 'Super Admin';
export const PUBLIC_REGISTRATION_ROLES = [
  'Manager',
  'Executive / Officer',
  'Top Management',
] as const;

export const LEGACY_SYSTEM_ROLE_NAMES = new Set([
  'qms manager',
  'qms executive',
  'qms management bor',
  'qms executive / auditor',
  'department head',
  'capa responsible person',
  'management viewer',
  'auditor',
  'viewer',
  'admin',
  'super administrator',
]);

export const RESERVED_ADMIN_ROLE_NAMES = new Set([
  'super admin',
  'admin',
  'super administrator',
  'primary super admin',
]);

const DATA_DIR = path.resolve('data');
const ROLES_FILE = path.join(DATA_DIR, 'roles.json');

function makeMatrix(config: Partial<Record<AppModule, Partial<ModulePermissions>>>): PermissionMatrix {
  const matrix = {} as PermissionMatrix;
  for (const mod of ALL_MODULES) {
    const partial = config[mod] || {};
    matrix[mod] = {
      view: Boolean(partial.view),
      create: Boolean(partial.create),
      edit: Boolean(partial.edit),
      delete: Boolean(partial.delete),
      approve: Boolean(partial.approve),
      export: Boolean(partial.export),
    };
  }
  return matrix;
}

function makeFullMatrix(): PermissionMatrix {
  const matrix = {} as PermissionMatrix;
  for (const mod of ALL_MODULES) {
    matrix[mod] = {
      view: true,
      create: true,
      edit: true,
      delete: true,
      approve: true,
      export: true,
    };
  }
  return matrix;
}

/**
 * Strictly checks if a role is the single Primary Super Admin role.
 * Legacy 'Admin' is NO longer treated as Super Admin.
 */
export function isSuperAdminRole(role?: string | null): boolean {
  if (!role) return false;
  return role.trim().toLowerCase() === 'super admin';
}

export function isReservedAdminRoleName(role?: string | null): boolean {
  if (!role) return false;
  return RESERVED_ADMIN_ROLE_NAMES.has(role.trim().toLowerCase());
}

/**
 * Maps legacy/outdated non-Primary role names to the new 3-role structure.
 */
export function migrateLegacyRoleName(role?: string | null): string {
  if (!role) return 'Executive / Officer';
  const normalized = role.trim().toLowerCase();
  if (normalized === 'super admin') return 'Super Admin';
  if (normalized === 'manager' || normalized === 'qms manager' || normalized === 'admin' || normalized === 'super administrator' || normalized === 'department head') {
    return 'Manager';
  }
  if (
    normalized === 'executive / officer' ||
    normalized === 'qms executive' ||
    normalized === 'qms executive / auditor' ||
    normalized === 'auditor' ||
    normalized === 'capa responsible person'
  ) {
    return 'Executive / Officer';
  }
  if (
    normalized === 'top management' ||
    normalized === 'qms management bor' ||
    normalized === 'viewer' ||
    normalized === 'management viewer'
  ) {
    return 'Top Management';
  }
  return role.trim();
}

export function getDefaultSystemRoles(): RoleDefinition[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'role-super-admin',
      name: 'Super Admin',
      description:
        'Exclusive to the single Primary Super Admin (Robin Hossain). Complete control over users, roles, permissions, factories, audits, and Google Sheets sync.',
      isSystem: true,
      isProtected: true,
      permissions: makeFullMatrix(),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-manager',
      name: 'Manager',
      description:
        'Manages authorized audit activities, monitors findings, reviews audit reports, manages assigned team members, monitors CAPAs, and accesses authorized reports & exports.',
      isSystem: true,
      permissions: makeMatrix({
        dashboard: { view: true, export: true },
        audits: { view: true, create: true, edit: true, delete: false, approve: true, export: true },
        checklists: { view: true, create: true, edit: true, delete: false, approve: true, export: true },
        capa: { view: true, create: true, edit: true, delete: false, approve: true, export: true },
        iso: { view: true, export: true },
        reports: { view: true, create: true, edit: true, delete: false, approve: true, export: true },
        factories: { view: true, edit: true },
        users: { view: false },
        roles: { view: false },
        system: { view: false },
      }),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-executive-officer',
      name: 'Executive / Officer',
      description:
        'Creates audit records, submits observations, updates assigned findings, uploads supporting documents, updates CAPA status, and views assigned audit information.',
      isSystem: true,
      permissions: makeMatrix({
        dashboard: { view: true },
        audits: { view: true, create: true, edit: true, export: true },
        checklists: { view: true, create: true, edit: true },
        capa: { view: true, create: true, edit: true },
        iso: { view: true },
        reports: { view: true, export: true },
        factories: { view: true },
        users: { view: false },
        roles: { view: false },
        system: { view: false },
      }),
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'role-top-management',
      name: 'Top Management',
      description:
        'Accesses management-level dashboards, views audit summaries and reports, monitors factory performance, reviews findings & compliance status, and exports authorized reports.',
      isSystem: true,
      permissions: makeMatrix({
        dashboard: { view: true, export: true },
        audits: { view: true, export: true },
        checklists: { view: true },
        capa: { view: true, export: true },
        iso: { view: true, export: true },
        reports: { view: true, export: true },
        factories: { view: true },
        users: { view: false },
        roles: { view: false },
        system: { view: false },
      }),
      createdAt: now,
      updatedAt: now,
    },
  ];
}

let cachedRoles: RoleDefinition[] | null = null;

export function loadRoles(): RoleDefinition[] {
  if (cachedRoles) return cachedRoles;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(ROLES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ROLES_FILE, 'utf-8'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        const defaults = getDefaultSystemRoles();
        let changed = false;

        // Remove all outdated predefined legacy roles while preserving Super Admin and any genuinely custom non-legacy roles
        const filtered: RoleDefinition[] = [];
        for (const r of parsed) {
          const rawName = String(r.name || '').trim();
          const low = rawName.toLowerCase();
          if (LEGACY_SYSTEM_ROLE_NAMES.has(low)) {
            changed = true;
            continue;
          }
          if (!rawName) {
            changed = true;
            continue;
          }
          filtered.push({
            id: String(r.id || 'role-' + crypto.randomBytes(4).toString('hex')),
            name: rawName,
            description: String(r.description || ''),
            isSystem: defaults.some((d) => d.name.toLowerCase() === low),
            isProtected: low === 'super admin',
            permissions: low === 'super admin' ? makeFullMatrix() : makeMatrix(r.permissions || {}),
            createdAt: r.createdAt || new Date().toISOString(),
            updatedAt: r.updatedAt || new Date().toISOString(),
          });
        }

        // Ensure all 4 required system roles exist in canonical order
        const finalRoles: RoleDefinition[] = [];
        for (const def of defaults) {
          const existing = filtered.find((r) => r.name.toLowerCase() === def.name.toLowerCase());
          if (existing) {
            finalRoles.push({ ...existing, isSystem: true, isProtected: def.isProtected });
          } else {
            finalRoles.push(def);
            changed = true;
          }
        }
        // Append any custom non-system roles
        for (const r of filtered) {
          if (!defaults.some((d) => d.name.toLowerCase() === r.name.toLowerCase())) {
            finalRoles.push(r);
          }
        }

        cachedRoles = finalRoles;
        if (changed) saveRoles(finalRoles);
        return cachedRoles;
      }
    }
  } catch (err) {
    console.error('Failed loading roles from disk:', err);
  }
  const initial = getDefaultSystemRoles();
  cachedRoles = initial;
  saveRoles(initial);
  return cachedRoles;
}

export function saveRoles(roles: RoleDefinition[]): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(ROLES_FILE, JSON.stringify(roles, null, 2), 'utf-8');
    cachedRoles = roles;
  } catch (err) {
    console.error('Failed writing roles to disk:', err);
  }
}

export function findRoleByName(roleName: string, roles?: RoleDefinition[]): RoleDefinition | undefined {
  const list = roles || loadRoles();
  const normalized = (roleName || '').trim().toLowerCase();
  return list.find((r) => r.name.toLowerCase() === normalized);
}

export function getRolePermissions(roleName: string, roles?: RoleDefinition[]): PermissionMatrix {
  const list = roles || loadRoles();
  if (isSuperAdminRole(roleName)) {
    return makeFullMatrix();
  }
  const found = findRoleByName(roleName, list);
  if (!found) {
    return makeMatrix({});
  }
  return makeMatrix(found.permissions);
}

export function computeEffectivePermissions(
  user: Pick<StoredUserRecord, 'role' | 'permissionOverrides' | 'isPrimarySuperAdmin'>,
  roles?: RoleDefinition[]
): PermissionMatrix {
  if (isSuperAdminRole(user.role) && user.isPrimarySuperAdmin === true) {
    return makeFullMatrix();
  }
  const safeRole = isSuperAdminRole(user.role) ? 'Executive / Officer' : user.role;
  const base = getRolePermissions(safeRole, roles);
  const overrides = user.permissionOverrides;
  if (!overrides || typeof overrides !== 'object') {
    return base;
  }

  const merged = makeMatrix(base);
  for (const mod of ALL_MODULES) {
    const modOverride = overrides[mod];
    if (!modOverride || typeof modOverride !== 'object') continue;
    for (const act of ALL_ACTIONS) {
      if (typeof modOverride[act] === 'boolean') {
        merged[mod][act] = modOverride[act]!;
      }
    }
  }
  // Ordinary users can never be granted users/roles/system admin access
  merged.users = { view: false, create: false, edit: false, delete: false, approve: false, export: false };
  merged.roles = { view: false, create: false, edit: false, delete: false, approve: false, export: false };
  merged.system = { view: false, create: false, edit: false, delete: false, approve: false, export: false };
  return merged;
}

export function hasUserPermission(
  user: Pick<StoredUserRecord, 'role' | 'permissionOverrides' | 'isPrimarySuperAdmin'>,
  module: AppModule,
  action: PermissionAction,
  roles?: RoleDefinition[]
): boolean {
  if (isSuperAdminRole(user.role) && user.isPrimarySuperAdmin === true) return true;
  if (['users', 'roles', 'system'].includes(module)) return false;
  const effective = computeEffectivePermissions(user, roles);
  return Boolean(effective[module]?.[action]);
}

export function sanitizePermissionMatrix(input: any): PermissionMatrix {
  const matrix = makeMatrix(input && typeof input === 'object' ? input : {});
  return matrix;
}

export function sanitizePartialPermissionMatrix(input: any): PartialPermissionMatrix {
  const result: PartialPermissionMatrix = {};
  if (!input || typeof input !== 'object') return result;
  for (const mod of ALL_MODULES) {
    if (['users', 'roles', 'system'].includes(mod)) continue;
    const raw = input[mod];
    if (!raw || typeof raw !== 'object') continue;
    const modClean: Partial<ModulePermissions> = {};
    for (const act of ALL_ACTIONS) {
      if (typeof raw[act] === 'boolean') {
        modClean[act] = raw[act];
      }
    }
    if (Object.keys(modClean).length > 0) {
      result[mod] = modClean;
    }
  }
  return result;
}

export function generateRegistrationId(existingIds: Set<string>): string {
  const year = new Date().getFullYear();
  for (let i = 0; i < 50; i++) {
    const code = crypto.randomInt(1000, 9999);
    const candidate = `REG-${year}-${code}`;
    if (!existingIds.has(candidate)) {
      return candidate;
    }
  }
  return `REG-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function createCustomRole(payload: {
  name: string;
  description?: string;
  permissions?: any;
}): { ok: boolean; role?: RoleDefinition; error?: string } {
  const roles = loadRoles();
  const cleanName = String(payload.name || '').trim().slice(0, 60);
  if (!cleanName || cleanName.length < 2) {
    return { ok: false, error: 'Role name must be at least 2 characters.' };
  }
  if (isReservedAdminRoleName(cleanName)) {
    return { ok: false, error: 'Cannot create another Super Admin or Admin role.' };
  }
  if (roles.some((r) => r.name.toLowerCase() === cleanName.toLowerCase())) {
    return { ok: false, error: `A role named "${cleanName}" already exists.` };
  }
  const cleanMatrix = sanitizePermissionMatrix(payload.permissions);
  // Custom roles can never grant Super Admin management modules
  cleanMatrix.users = { view: false, create: false, edit: false, delete: false, approve: false, export: false };
  cleanMatrix.roles = { view: false, create: false, edit: false, delete: false, approve: false, export: false };
  cleanMatrix.system = { view: false, create: false, edit: false, delete: false, approve: false, export: false };

  const now = new Date().toISOString();
  const newRole: RoleDefinition = {
    id: 'role-' + crypto.randomBytes(5).toString('hex'),
    name: cleanName,
    description: String(payload.description || '').trim().slice(0, 260),
    isSystem: false,
    isProtected: false,
    permissions: cleanMatrix,
    createdAt: now,
    updatedAt: now,
  };
  const updated = [...roles, newRole];
  saveRoles(updated);
  return { ok: true, role: newRole };
}

export function updateRole(
  roleId: string,
  payload: { name?: string; description?: string; permissions?: any },
  users: StoredUserRecord[]
): { ok: boolean; role?: RoleDefinition; oldName?: string; updatedUsersCount?: number; error?: string } {
  const roles = loadRoles();
  const idx = roles.findIndex((r) => r.id === roleId);
  if (idx < 0) return { ok: false, error: 'Role not found.' };

  const target = roles[idx];
  if (target.isProtected || target.name === 'Super Admin') {
    return { ok: false, error: 'The Super Admin role is protected and cannot be modified or renamed.' };
  }

  const oldName = target.name;
  let newName = target.name;
  if (payload.name !== undefined && !target.isSystem) {
    const cleanName = String(payload.name).trim().slice(0, 60);
    if (!cleanName || cleanName.length < 2) {
      return { ok: false, error: 'Role name must be at least 2 characters.' };
    }
    if (isReservedAdminRoleName(cleanName)) {
      return { ok: false, error: 'Cannot rename a role to a reserved Super Admin or Admin name.' };
    }
    if (roles.some((r) => r.id !== roleId && r.name.toLowerCase() === cleanName.toLowerCase())) {
      return { ok: false, error: `Another role named "${cleanName}" already exists.` };
    }
    newName = cleanName;
  }

  const nextPerms =
    payload.permissions !== undefined
      ? sanitizePermissionMatrix(payload.permissions)
      : makeMatrix(target.permissions);
  // Non-Super Admin roles can never manage users, roles, or system admin settings
  nextPerms.users = { view: false, create: false, edit: false, delete: false, approve: false, export: false };
  nextPerms.roles = { view: false, create: false, edit: false, delete: false, approve: false, export: false };
  nextPerms.system = { view: false, create: false, edit: false, delete: false, approve: false, export: false };

  const updatedRole: RoleDefinition = {
    ...target,
    name: newName,
    description:
      payload.description !== undefined
        ? String(payload.description).trim().slice(0, 260)
        : target.description,
    permissions: nextPerms,
    updatedAt: new Date().toISOString(),
  };

  roles[idx] = updatedRole;
  saveRoles(roles);

  let updatedUsersCount = 0;
  if (newName !== oldName) {
    for (const u of users) {
      if (u.role === oldName) {
        u.role = newName;
        updatedUsersCount++;
      }
    }
  }

  return { ok: true, role: updatedRole, oldName, updatedUsersCount };
}

export function deleteCustomRole(
  roleId: string,
  users: StoredUserRecord[]
): { ok: boolean; deletedName?: string; error?: string } {
  const roles = loadRoles();
  const idx = roles.findIndex((r) => r.id === roleId);
  if (idx < 0) return { ok: false, error: 'Role not found.' };

  const target = roles[idx];
  if (target.isSystem || target.isProtected) {
    return { ok: false, error: 'System roles cannot be deleted.' };
  }

  const inUseCount = users.filter((u) => u.role.toLowerCase() === target.name.toLowerCase()).length;
  if (inUseCount > 0) {
    return {
      ok: false,
      error: `Cannot delete "${target.name}" because ${inUseCount} user(s) are currently assigned to this role.`,
    };
  }

  const next = roles.filter((r) => r.id !== roleId);
  saveRoles(next);
  return { ok: true, deletedName: target.name };
}

export function canUserAccessFactory(
  user: Pick<StoredUserRecord, 'id' | 'role' | 'assignedFactoryIds' | 'isPrimarySuperAdmin'>,
  factoryOwnerId: string
): boolean {
  if (isSuperAdminRole(user.role) && user.isPrimarySuperAdmin === true) return true;
  if (user.id === factoryOwnerId) return true;
  if (Array.isArray(user.assignedFactoryIds) && user.assignedFactoryIds.includes(factoryOwnerId)) {
    return true;
  }
  return false;
}
