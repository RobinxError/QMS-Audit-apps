import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ShieldCheck,
  Users,
  UserCheck,
  UserX,
  UserPlus,
  Clock,
  Building2,
  KeyRound,
  Lock,
  Activity,
  FileSpreadsheet,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Plus,
  Trash2,
  Edit3,
  ExternalLink,
  SlidersHorizontal,
  Shield,
  Crown,
  Check,
  X,
  Loader2,
  LogOut,
  AlertCircle,
} from 'lucide-react';
import type {
  AuthSession,
  UserAccount,
  RoleDefinition,
  SuperAdminOverview,
  FactoryProfileSummary,
  SheetSyncQueueItem,
  SheetSyncConfig,
  AppModule,
  PermissionAction,
  PermissionMatrix,
  PartialPermissionMatrix,
  AccountStatus,
  SecurityActivityLog,
  LoginHistoryEntry,
  SecurityAlert,
} from '../types/audit';
import {
  APP_MODULE_LABELS,
  PERMISSION_ACTIONS,
  isSuperAdminRole,
} from '../services/permissions';
import {
  fetchSuperAdminOverview,
  fetchSuperAdminUsers,
  approveUserRegistration,
  rejectUserRegistration,
  updateUserRole,
  updateUserPermissions,
  updateUserFactories,
  updateUserAccountStatus,
  fetchRoles,
  createRoleApi,
  updateRoleApi,
  deleteRoleApi,
  fetchSuperAdminFactories,
  fetchSuperAdminActivity,
  fetchSheetsQueueState,
  saveSheetsConfig,
  enqueueAllApprovedForSheets,
  acknowledgeSheetsQueueResults,
} from '../services/superAdminService';
import {
  getGoogleSheetsConnectionState,
  connectGoogleSheetsAccount,
  disconnectGoogleSheetsAccount,
  createApprovedUsersSpreadsheet,
  getSpreadsheetMetadata,
  syncQueueItemsToGoogleSheet,
  SHEETS_HEADERS,
} from '../services/googleSheetsService';

type AdminTab =
  | 'overview'
  | 'requests'
  | 'users'
  | 'roles'
  | 'permissions'
  | 'factories'
  | 'status'
  | 'activity'
  | 'sheets';

interface SuperAdminDashboardViewProps {
  session: AuthSession;
  language: 'EN' | 'BN';
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'primary' | 'danger' | 'success';
  onConfirm: () => Promise<void> | void;
}

const EMPTY_MATRIX = (): PermissionMatrix => {
  const m = {} as PermissionMatrix;
  for (const mod of APP_MODULE_LABELS) {
    m[mod.id] = {
      view: false,
      create: false,
      edit: false,
      delete: false,
      approve: false,
      export: false,
    };
  }
  return m;
};

const STATUS_BADGE: Record<string, string> = {
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Pending: 'bg-amber-50 text-amber-800 border-amber-200',
  Inactive: 'bg-slate-100 text-slate-700 border-slate-300',
  Suspended: 'bg-orange-50 text-orange-800 border-orange-200',
  Rejected: 'bg-red-50 text-red-700 border-red-200',
  synced: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
};

export const SuperAdminDashboardView: React.FC<SuperAdminDashboardViewProps> = ({
  session,
  language,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Server data
  const [overview, setOverview] = useState<SuperAdminOverview | null>(null);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [factories, setFactories] = useState<FactoryProfileSummary[]>([]);
  const [activityLogs, setActivityLogs] = useState<SecurityActivityLog[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [alerts, setAlerts] = useState<SecurityAlert[]>([]);

  // Google Sheets state
  const [sheetsConfig, setSheetsConfig] = useState<SheetSyncConfig | null>(null);
  const [sheetsQueue, setSheetsQueue] = useState<SheetSyncQueueItem[]>([]);
  const [sheetsStats, setSheetsStats] = useState({ pendingSyncCount: 0, failedSyncCount: 0, syncedCount: 0, total: 0 });
  const [sheetsConn, setSheetsConn] = useState(getGoogleSheetsConnectionState());
  const [manualSheetId, setManualSheetId] = useState('');

  // Search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [factoryFilter, setFactoryFilter] = useState('all');
  const [activitySubTab, setActivitySubTab] = useState<'logs' | 'logins' | 'alerts'>('logs');

  // Pending approvals role selections keyed by userId
  const [pendingRoleChoices, setPendingRoleChoices] = useState<Record<string, string>>({});

  // Dialog states
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [rejectModalUser, setRejectModalUser] = useState<UserAccount | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // User edit modals
  const [permUser, setPermUser] = useState<UserAccount | null>(null);
  const [permDraft, setPermDraft] = useState<PartialPermissionMatrix>({});
  const [factoryUser, setFactoryUser] = useState<UserAccount | null>(null);
  const [factoryDraftIds, setFactoryDraftIds] = useState<string[]>([]);

  // Role editor state
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [roleMatrixDraft, setRoleMatrixDraft] = useState<PermissionMatrix>(EMPTY_MATRIX());
  const [newRoleModal, setNewRoleModal] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [editingRoleMeta, setEditingRoleMeta] = useState<{ id: string; name: string; description: string } | null>(null);

  const showNotice = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setBanner({ type, text });
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, us, rl, fa, act, sq] = await Promise.all([
        fetchSuperAdminOverview(),
        fetchSuperAdminUsers(),
        fetchRoles(),
        fetchSuperAdminFactories(),
        fetchSuperAdminActivity(),
        fetchSheetsQueueState(),
      ]);
      if (ov) setOverview(ov);
      setUsers(us);
      setRoles(rl);
      setFactories(fa);
      setActivityLogs(act.logs);
      setLoginHistory(act.loginHistory);
      setAlerts(act.alerts);
      if (sq) {
        setSheetsConfig(sq.config);
        setSheetsQueue(sq.items);
        setSheetsStats(sq.stats);
        if (sq.config?.spreadsheetId) {
          setManualSheetId((prev) => prev || sq.config.spreadsheetId);
        }
      }
      setSheetsConn(getGoogleSheetsConnectionState());
      if (rl.length > 0) {
        setSelectedRoleId((prev) => {
          const exists = rl.find((r) => r.id === prev);
          const pick = exists || rl.find((r) => !r.isProtected) || rl[0];
          setRoleMatrixDraft(JSON.parse(JSON.stringify(pick.permissions)));
          return pick.id;
        });
      }
    } catch {
      showNotice('error', 'Failed to load Super Admin data.');
    } finally {
      setLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const tryAutoSyncItem = useCallback(
    async (item?: SheetSyncQueueItem) => {
      if (!item) return;
      const conn = getGoogleSheetsConnectionState();
      if (!conn.connected || !sheetsConfig?.spreadsheetId) {
        return;
      }
      const res = await syncQueueItemsToGoogleSheet({
        spreadsheetId: sheetsConfig.spreadsheetId,
        sheetTabName: sheetsConfig.sheetTabName,
        items: [item],
      });
      if (res.results.length > 0) {
        const ack = await acknowledgeSheetsQueueResults(res.results);
        if (ack.success && ack.items && ack.stats) {
          setSheetsQueue(ack.items);
          setSheetsStats(ack.stats);
          if (ack.config) setSheetsConfig(ack.config);
        }
      }
      if (res.needsReauth) {
        setSheetsConn(getGoogleSheetsConnectionState());
      }
    },
    [sheetsConfig]
  );

  const pendingUsers = useMemo(
    () =>
      users.filter(
        (u) => u.approvalStatus === 'Pending' || (u.emailVerified && u.status === 'Pending')
      ),
    [users]
  );

  const distinctFactories = useMemo(() => {
    const names = new Set<string>();
    factories.forEach((f) => {
      if (f.factoryName) names.add(f.factoryName);
    });
    users.forEach((u) => {
      if (u.requestedFactoryName) names.add(u.requestedFactoryName);
    });
    return Array.from(names).sort();
  }, [factories, users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (q) {
        const hit =
          u.fullName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.requestedFactoryName || '').toLowerCase().includes(q) ||
          (u.registrationId || '').toLowerCase().includes(q) ||
          u.role.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (roleFilter !== 'all' && u.role.toLowerCase() !== roleFilter.toLowerCase()) {
        return false;
      }
      if (statusFilter !== 'all' && u.status.toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      if (
        factoryFilter !== 'all' &&
        (u.requestedFactoryName || '').toLowerCase() !== factoryFilter.toLowerCase()
      ) {
        return false;
      }
      return true;
    });
  }, [users, searchQuery, roleFilter, statusFilter, factoryFilter]);

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) || null,
    [roles, selectedRoleId]
  );

  const handleSelectRoleForMatrix = (roleId: string) => {
    setSelectedRoleId(roleId);
    const found = roles.find((r) => r.id === roleId);
    if (found) {
      setRoleMatrixDraft(JSON.parse(JSON.stringify(found.permissions)));
    }
  };

  // --- User Actions ---
  const handleApproveUser = (user: UserAccount) => {
    const requested = user.requestedRole && !isSuperAdminRole(user.requestedRole) ? user.requestedRole : 'Executive / Officer';
    const chosenRole = pendingRoleChoices[user.id] || requested;
    setConfirmDialog({
      title: 'Approve Registration Request',
      description: `Approve ${user.fullName} (${user.email}) with the role "${chosenRole}"? They will gain access to authorized modules and be queued for Google Sheets sync.`,
      confirmLabel: 'Approve & Activate',
      tone: 'success',
      onConfirm: async () => {
        setBusy(true);
        try {
          const res = await approveUserRegistration(user.id, { role: chosenRole });
          if (res.success) {
            showNotice('success', res.message || `${user.fullName} approved.`);
            await tryAutoSyncItem(res.queueItem);
            await refreshAll();
          } else {
            showNotice('error', res.error || 'Approval failed.');
          }
        } finally {
          setBusy(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  const handleConfirmReject = async () => {
    if (!rejectModalUser) return;
    setBusy(true);
    try {
      const res = await rejectUserRegistration(rejectModalUser.id, rejectReason.trim());
      if (res.success) {
        showNotice('success', res.message || 'Registration request rejected.');
        setRejectModalUser(null);
        setRejectReason('');
        await refreshAll();
      } else {
        showNotice('error', res.error || 'Could not reject request.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleChangeRole = (user: UserAccount, nextRole: string) => {
    if (user.role === nextRole) return;
    setConfirmDialog({
      title: 'Change User Role',
      description: `Change ${user.fullName}'s role from "${user.role}" to "${nextRole}"? Permission changes apply immediately on their next request and sync to Google Sheets.`,
      confirmLabel: 'Update Role',
      tone: isSuperAdminRole(nextRole) ? 'danger' : 'primary',
      onConfirm: async () => {
        setBusy(true);
        try {
          const res = await updateUserRole(user.id, nextRole);
          if (res.success) {
            showNotice('success', res.message || 'Role updated.');
            await tryAutoSyncItem(res.queueItem);
            await refreshAll();
          } else {
            showNotice('error', res.error || 'Role update failed.');
          }
        } finally {
          setBusy(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  const handleChangeStatus = (user: UserAccount, nextStatus: AccountStatus) => {
    setConfirmDialog({
      title: `Set Account Status to ${nextStatus}`,
      description:
        nextStatus === 'Active'
          ? `Reactivate ${user.fullName} (${user.username}) so they can sign in and access authorized modules?`
          : `Change ${user.fullName}'s account status to "${nextStatus}"? Active sessions will be immediately terminated.`,
      confirmLabel: `Set ${nextStatus}`,
      tone: nextStatus === 'Active' ? 'success' : 'danger',
      onConfirm: async () => {
        setBusy(true);
        try {
          const res = await updateUserAccountStatus(user.id, nextStatus);
          if (res.success) {
            showNotice('success', res.message || 'Account status updated.');
            await tryAutoSyncItem(res.queueItem);
            await refreshAll();
          } else {
            showNotice('error', res.error || 'Status update failed.');
          }
        } finally {
          setBusy(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  const openPermissionOverrides = (user: UserAccount) => {
    setPermUser(user);
    setPermDraft(JSON.parse(JSON.stringify(user.permissionOverrides || {})));
  };

  const toggleUserOverride = (mod: AppModule, act: PermissionAction, baseValue: boolean) => {
    setPermDraft((prev) => {
      const next = { ...prev };
      const modObj = { ...(next[mod] || {}) };
      const current = typeof modObj[act] === 'boolean' ? modObj[act]! : baseValue;
      modObj[act] = !current;
      next[mod] = modObj;
      return next;
    });
  };

  const saveUserOverridePermissions = async () => {
    if (!permUser) return;
    setBusy(true);
    try {
      const res = await updateUserPermissions(permUser.id, permDraft);
      if (res.success) {
        showNotice('success', res.message || 'User permissions saved.');
        setPermUser(null);
        await refreshAll();
      } else {
        showNotice('error', res.error || 'Failed to save user permissions.');
      }
    } finally {
      setBusy(false);
    }
  };

  const openFactoryAssignment = (user: UserAccount) => {
    setFactoryUser(user);
    setFactoryDraftIds([...(user.assignedFactoryIds || [])]);
  };

  const saveFactoryAssignments = async () => {
    if (!factoryUser) return;
    setBusy(true);
    try {
      const res = await updateUserFactories(factoryUser.id, factoryDraftIds);
      if (res.success) {
        showNotice('success', res.message || 'Factory assignments saved.');
        setFactoryUser(null);
        await refreshAll();
      } else {
        showNotice('error', res.error || 'Could not update factory assignments.');
      }
    } finally {
      setBusy(false);
    }
  };

  // --- Role Actions ---
  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const base = EMPTY_MATRIX();
      base.dashboard.view = true;
      const res = await createRoleApi({
        name: newRoleName.trim(),
        description: newRoleDesc.trim(),
        permissions: base,
      });
      if (res.success && res.role) {
        showNotice('success', `Custom role "${res.role.name}" created.`);
        setNewRoleModal(false);
        setNewRoleName('');
        setNewRoleDesc('');
        await refreshAll();
        setSelectedRoleId(res.role.id);
        setRoleMatrixDraft(JSON.parse(JSON.stringify(res.role.permissions)));
      } else {
        showNotice('error', res.error || 'Failed to create role.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRolePermissions = async () => {
    if (!selectedRole || selectedRole.isProtected) return;
    setBusy(true);
    try {
      const res = await updateRoleApi(selectedRole.id, {
        permissions: roleMatrixDraft,
      });
      if (res.success) {
        showNotice('success', `Saved permissions for "${selectedRole.name}".`);
        await refreshAll();
      } else {
        showNotice('error', res.error || 'Could not save role permissions.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRoleMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRoleMeta) return;
    setBusy(true);
    try {
      const res = await updateRoleApi(editingRoleMeta.id, {
        name: editingRoleMeta.name.trim(),
        description: editingRoleMeta.description.trim(),
      });
      if (res.success) {
        showNotice('success', 'Role updated successfully.');
        setEditingRoleMeta(null);
        await refreshAll();
      } else {
        showNotice('error', res.error || 'Could not update role.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRole = (role: RoleDefinition) => {
    setConfirmDialog({
      title: 'Delete Custom Role',
      description: `Permanently delete custom role "${role.name}"? Only unused custom roles can be removed.`,
      confirmLabel: 'Delete Role',
      tone: 'danger',
      onConfirm: async () => {
        setBusy(true);
        try {
          const res = await deleteRoleApi(role.id);
          if (res.success) {
            showNotice('success', res.message || 'Role deleted.');
            await refreshAll();
          } else {
            showNotice('error', res.error || 'Could not delete role.');
          }
        } finally {
          setBusy(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  // --- Google Sheets Actions ---
  const handleConnectGoogle = async () => {
    setBusy(true);
    try {
      const res = await connectGoogleSheetsAccount();
      if (res.success) {
        setSheetsConn(getGoogleSheetsConnectionState());
        await saveSheetsConfig({
          connectedByEmail: res.email || '',
          connectedByName: res.displayName || '',
        });
        showNotice('success', `Connected Google Sheets account: ${res.email}`);
        await refreshAll();
      } else {
        showNotice('error', res.error || 'Could not connect Google Sheets.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectGoogle = () => {
    setConfirmDialog({
      title: 'Disconnect Google Sheets',
      description: 'Sign out of the connected Google Sheets session? Pending sync records will remain safely queued on the server.',
      confirmLabel: 'Disconnect',
      tone: 'danger',
      onConfirm: async () => {
        await disconnectGoogleSheetsAccount();
        setSheetsConn(getGoogleSheetsConnectionState());
        showNotice('info', 'Disconnected Google Sheets session. Queue remains intact.');
        setConfirmDialog(null);
      },
    });
  };

  const handleCreateSpreadsheet = () => {
    setConfirmDialog({
      title: 'Create Approved Users Spreadsheet',
      description: 'Create a new Google Sheet titled "Total QMS Audit Management — Approved Users" in the connected Super Admin Google account?',
      confirmLabel: 'Create Google Sheet',
      tone: 'primary',
      onConfirm: async () => {
        setBusy(true);
        try {
          const res = await createApprovedUsersSpreadsheet();
          if (res.success && res.spreadsheetId) {
            const cfgRes = await saveSheetsConfig({
              spreadsheetId: res.spreadsheetId,
              spreadsheetTitle: res.spreadsheetTitle || '',
              spreadsheetUrl: res.spreadsheetUrl || '',
              sheetTabName: res.sheetTabName || 'Approved Users',
              connectedByEmail: sheetsConn.email,
              connectedByName: sheetsConn.displayName,
              autoSyncEnabled: true,
            });
            if (cfgRes.config) setSheetsConfig(cfgRes.config);
            setManualSheetId(res.spreadsheetId);
            showNotice('success', 'Spreadsheet created and linked! You can now sync approved users.');
          } else {
            showNotice('error', res.error || 'Failed to create spreadsheet.');
            if (res.needsReauth) setSheetsConn(getGoogleSheetsConnectionState());
          }
        } finally {
          setBusy(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  const handleBindExistingSheet = async () => {
    const cleaned = manualSheetId.trim().match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] || manualSheetId.trim();
    if (!cleaned) {
      showNotice('error', 'Enter a valid Google Sheet ID or URL.');
      return;
    }
    setBusy(true);
    try {
      const meta = await getSpreadsheetMetadata(cleaned);
      if (!meta.ok) {
        showNotice('error', meta.error || 'Could not access that Google Sheet.');
        if (meta.needsReauth) setSheetsConn(getGoogleSheetsConnectionState());
        return;
      }
      const cfgRes = await saveSheetsConfig({
        spreadsheetId: cleaned,
        spreadsheetTitle: meta.title || '',
        spreadsheetUrl: meta.url || `https://docs.google.com/spreadsheets/d/${cleaned}`,
        sheetTabName: meta.firstTabName || 'Approved Users',
        connectedByEmail: sheetsConn.email,
        connectedByName: sheetsConn.displayName,
      });
      if (cfgRes.config) setSheetsConfig(cfgRes.config);
      showNotice('success', `Linked spreadsheet "${meta.title}".`);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncQueueNow = (mode: 'pending' | 'all-approved') => {
    if (!sheetsConn.connected) {
      showNotice('error', 'Connect a Super Admin Google account first to sync with Google Sheets.');
      return;
    }
    if (!sheetsConfig?.spreadsheetId) {
      showNotice('error', 'Create or link a Google Sheet first.');
      return;
    }

    setConfirmDialog({
      title: mode === 'all-approved' ? 'Sync All Approved Users' : 'Sync Pending Queue to Google Sheets',
      description:
        mode === 'all-approved'
          ? `Queue and upsert all approved user records into "${sheetsConfig.spreadsheetTitle || sheetsConfig.spreadsheetId}"? Existing rows are updated by Registration ID (no duplicates, no passwords or OTPs sent).`
          : `Push all pending and failed queue items to "${sheetsConfig.spreadsheetTitle || sheetsConfig.spreadsheetId}"? Existing rows are updated by Registration ID.`,
      confirmLabel: 'Run Sync Now',
      tone: 'primary',
      onConfirm: async () => {
        setBusy(true);
        try {
          let queueItems = sheetsQueue;
          if (mode === 'all-approved') {
            const enq = await enqueueAllApprovedForSheets();
            if (enq.items) queueItems = enq.items;
          }
          const toPush = queueItems.filter((i) => i.syncStatus !== 'synced');
          if (toPush.length === 0) {
            showNotice('info', 'All queued records are already synced.');
            setConfirmDialog(null);
            return;
          }
          const res = await syncQueueItemsToGoogleSheet({
            spreadsheetId: sheetsConfig.spreadsheetId,
            sheetTabName: sheetsConfig.sheetTabName,
            items: toPush,
          });
          if (res.results.length > 0) {
            await acknowledgeSheetsQueueResults(res.results);
          }
          const okCount = res.results.filter((r) => r.status === 'synced').length;
          const failCount = res.results.filter((r) => r.status === 'failed').length;
          if (res.needsReauth) {
            setSheetsConn(getGoogleSheetsConnectionState());
            showNotice('error', res.error || 'Google session expired. Please reconnect.');
          } else if (failCount > 0) {
            showNotice('error', `Synced ${okCount} row(s), ${failCount} failed. Check queue details.`);
          } else {
            showNotice('success', `Successfully synced ${okCount} approved user record(s) to Google Sheets.`);
          }
          await refreshAll();
        } finally {
          setBusy(false);
          setConfirmDialog(null);
        }
      },
    });
  };

  if (!isSuperAdminRole(session.user.role)) {
    return (
      <div className="bg-white rounded-2xl border border-red-200 p-8 text-center space-y-3">
        <Shield className="w-10 h-10 text-red-500 mx-auto" />
        <h2 className="text-lg font-extrabold text-slate-900">Restricted Super Admin Area</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Only the Primary Super Admin can access user approvals, role permissions, factory administration, and Google Sheets synchronization.
        </p>
      </div>
    );
  }

  const tabs: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'overview', label: 'Overview', icon: ShieldCheck },
    { id: 'requests', label: 'Requests', icon: UserPlus, badge: overview?.pendingApproval || 0 },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'roles', label: 'Roles', icon: KeyRound },
    { id: 'permissions', label: 'Permissions', icon: SlidersHorizontal },
    { id: 'factories', label: 'Factories', icon: Building2 },
    { id: 'status', label: 'Status', icon: UserCheck },
    { id: 'activity', label: 'Activity', icon: Activity },
    {
      id: 'sheets',
      label: 'Google Sheets',
      icon: FileSpreadsheet,
      badge: (sheetsStats.pendingSyncCount + sheetsStats.failedSyncCount) || 0,
    },
  ];

  const maxRoleCount = Math.max(1, ...(overview?.roleDistribution.map((r) => r.count) || [1]));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 shadow-sm border border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-start space-x-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
            <Crown className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              {language === 'EN' ? 'Super Admin Control Panel' : 'সুপার অ্যাডমিন কন্ট্রোল প্যানেল'}
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              Centralized RBAC, registration approvals, multi-factory access control, and Google Sheets sync.
            </p>
          </div>
        </div>
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={refreshAll}
            disabled={loading || busy}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold flex items-center space-x-1.5 border border-slate-700 min-h-[38px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Status Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : banner.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <div className="flex items-center space-x-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : banner.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-blue-600 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="p-1 hover:bg-black/5 rounded-lg"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex overflow-x-auto gap-1.5 pb-1 border-b border-slate-200">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 flex items-center space-x-1.5 px-3.5 py-2.5 rounded-t-xl text-xs font-bold border-b-2 transition-colors ${
                active
                  ? 'border-blue-600 bg-white text-blue-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="ml-1 px-1.5 py-0.5 text-[10px] rounded-full bg-amber-500 text-slate-950 font-black tabular-nums">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* SECTION 1: OVERVIEW */}
      {activeTab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Registered Users', value: overview.totalRegistered, icon: Users, accent: 'text-blue-600 bg-blue-50' },
              { label: 'Active Users', value: overview.activeUsers, icon: UserCheck, accent: 'text-emerald-600 bg-emerald-50' },
              { label: 'Inactive / Suspended', value: overview.inactiveUsers + overview.suspendedUsers, icon: UserX, accent: 'text-orange-600 bg-orange-50' },
              { label: 'Pending Approvals', value: overview.pendingApproval, icon: Clock, accent: 'text-amber-600 bg-amber-50' },
              { label: 'Approved Accounts', value: overview.approvedUsers, icon: CheckCircle2, accent: 'text-emerald-600 bg-emerald-50' },
              { label: 'Rejected Requests', value: overview.rejectedUsers, icon: XCircle, accent: 'text-red-600 bg-red-50' },
              { label: 'Registered Factories', value: overview.registeredFactories, icon: Building2, accent: 'text-indigo-600 bg-indigo-50' },
              { label: 'Primary Super Admin', value: overview.totalSuperAdmins, icon: Crown, accent: 'text-slate-900 bg-slate-100' },
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex items-center justify-between"
                >
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">{kpi.label}</div>
                    <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">{kpi.value}</div>
                  </div>
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${kpi.accent}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Role-wise Distribution */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-slate-900">Role-wise User Distribution</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('roles')}
                  className="text-xs font-bold text-blue-700 hover:underline"
                >
                  Manage Roles
                </button>
              </div>
              <div className="space-y-3">
                {overview.roleDistribution.map((entry) => (
                  <div key={entry.role} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">{entry.role}</span>
                      <span className="font-mono font-bold text-slate-600 tabular-nums">{entry.count} user(s)</span>
                    </div>
                    <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full transition-all"
                        style={{ width: `${Math.round((entry.count / maxRoleCount) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* System & Sync Summary */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="text-sm font-extrabold text-slate-900">Security & Integration Summary</h2>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-slate-600">Google Sheets Sync Queue</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {sheetsStats.syncedCount} Synced / {sheetsStats.pendingSyncCount} Pending / {sheetsStats.failedSyncCount} Failed
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-slate-600">Google Sheets Session</span>
                  <span className={`font-bold ${sheetsConn.connected ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {sheetsConn.connected ? `Connected (${sheetsConn.email})` : 'Not Connected'}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-slate-600">Password & OTP Protection</span>
                  <span className="font-bold text-emerald-700">Hidden from all dashboards & exports</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-slate-600">Email OTP Service (EmailJS)</span>
                  <span className={`font-bold ${overview.smtpConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {overview.smtpConfigured ? 'Configured' : 'Not Configured'}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                {overview.pendingApproval > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('requests')}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold"
                  >
                    Review {overview.pendingApproval} Pending Request(s)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('sheets')}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  Open Google Sheets Sync
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: REGISTRATION REQUESTS */}
      {activeTab === 'requests' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Pending Registration Requests</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                New users remain blocked from the operational dashboard until approved by the Primary Super Admin.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold tabular-nums">
              {pendingUsers.length} Pending
            </span>
          </div>

          {pendingUsers.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500 space-y-1">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
              <div className="font-bold text-slate-800">All registration requests are reviewed</div>
              <p className="text-xs">New verified registrations will appear here automatically.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-3 px-4">Applicant</th>
                    <th className="py-3 px-4">Factory / Dept</th>
                    <th className="py-3 px-4">Designation</th>
                    <th className="py-3 px-4">Requested Role</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Registered</th>
                    <th className="py-3 px-4">Assign Role</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{u.fullName}</div>
                        <div className="text-slate-500">@{u.username} • {u.email}</div>
                        <div className="text-[10px] font-mono text-slate-400">{u.registrationId}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{u.requestedFactoryName || '—'}</div>
                        <div className="text-slate-500">{u.department}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{u.designation || '—'}</td>
                      <td className="py-3 px-4 font-semibold text-blue-700">{u.requestedRole || u.role}</td>
                      <td className="py-3 px-4 space-y-1">
                        <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${STATUS_BADGE.Pending}`}>
                          {u.approvalStatus}
                        </span>
                        <div className="text-[10px] text-slate-500">
                          Email: {u.emailVerified ? 'Verified' : 'Unverified'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 tabular-nums">
                        {u.createdAt ? u.createdAt.slice(0, 10) : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={
                            pendingRoleChoices[u.id] ||
                            (u.requestedRole && !isSuperAdminRole(u.requestedRole) ? u.requestedRole : 'Executive / Officer')
                          }
                          onChange={(e) =>
                            setPendingRoleChoices((prev) => ({ ...prev, [u.id]: e.target.value }))
                          }
                          className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
                        >
                          {roles
                            .filter((r) => !isSuperAdminRole(r.name))
                            .map((r) => (
                              <option key={r.id} value={r.name}>
                                {r.name}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => handleApproveUser(u)}
                          disabled={busy}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectModalUser(u);
                            setRejectReason('');
                          }}
                          disabled={busy}
                          className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold"
                        >
                          Reject
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: USER MANAGEMENT */}
      {(activeTab === 'users' || activeTab === 'status') && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden space-y-4">
          <div className="p-5 border-b border-slate-200 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  {activeTab === 'status' ? 'Account Status Management' : 'All Users & Access Control'}
                </h2>
                <p className="text-xs text-slate-500">
                  Passwords, password hashes, and OTP codes are strictly excluded from all admin views.
                </p>
              </div>
              <span className="text-xs font-bold text-slate-500 tabular-nums">
                Showing {filteredUsers.length} of {users.length}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, username, email..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white"
              >
                <option value="all">All Roles</option>
                {Array.from(new Set([...roles.map((r) => r.name), ...users.map((u) => u.role)])).map((rn) => (
                  <option key={rn} value={rn}>{rn}</option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Pending">Pending</option>
                <option value="Inactive">Inactive</option>
                <option value="Suspended">Suspended</option>
                <option value="Rejected">Rejected</option>
              </select>
              <select
                value={factoryFilter}
                onChange={(e) => setFactoryFilter(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white"
              >
                <option value="all">All Factories</option>
                {distinctFactories.map((fn) => (
                  <option key={fn} value={fn}>{fn}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Factory & Dept</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Approval</th>
                  <th className="py-3 px-4 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const isSA = isSuperAdminRole(u.role);
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-1.5">
                          <span className="font-bold text-slate-900">{u.fullName}</span>
                          {u.isPrimarySuperAdmin && (
                            <Crown className="w-3.5 h-3.5 text-amber-500" />
                          )}
                        </div>
                        <div className="text-slate-500">@{u.username} • {u.email}</div>
                        <div className="text-[10px] font-mono text-slate-400">{u.registrationId}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{u.requestedFactoryName || '—'}</div>
                        <div className="text-slate-500">{u.department}{u.designation ? ` • ${u.designation}` : ''}</div>
                      </td>
                      <td className="py-3 px-4">
                        {isSA && u.isPrimarySuperAdmin ? (
                          <span
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-slate-900 text-amber-300 text-xs font-bold"
                            title="Primary Super Admin (Locked)"
                          >
                            <Crown className="w-3 h-3" />
                            <span>Super Admin</span>
                          </span>
                        ) : (
                          <select
                            value={u.role}
                            onChange={(e) => handleChangeRole(u, e.target.value)}
                            disabled={busy}
                            className="px-2 py-1 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
                          >
                            {!roles.some((r) => !isSuperAdminRole(r.name) && r.name === u.role) && (
                              <option value={u.role}>{u.role}</option>
                            )}
                            {roles
                              .filter((r) => !isSuperAdminRole(r.name))
                              .map((r) => (
                                <option key={r.id} value={r.name}>
                                  {r.name}
                                </option>
                              ))}
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${STATUS_BADGE[u.status] || 'bg-slate-100 text-slate-700'}`}>
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${STATUS_BADGE[u.approvalStatus] || 'bg-slate-100 text-slate-700'}`}>
                          {u.approvalStatus}
                        </span>
                        {u.approvedBy && (
                          <div className="text-[10px] text-slate-400 mt-0.5">by {u.approvedBy}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isSA && u.isPrimarySuperAdmin ? (
                            <span
                              className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold"
                              title="Primary Super Admin (Protected from role changes or deactivation)"
                            >
                              Primary • Protected
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openPermissionOverrides(u)}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-[11px] font-bold"
                                title="Individual Permissions"
                              >
                                Perms
                              </button>
                              <button
                                type="button"
                                onClick={() => openFactoryAssignment(u)}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-[11px] font-bold"
                                title="Assign Permitted Factories"
                              >
                                Factories
                              </button>
                              {u.status === 'Active' ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleChangeStatus(u, 'Suspended')}
                                    className="px-2 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 text-[11px] font-bold"
                                  >
                                    Suspend
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleChangeStatus(u, 'Inactive')}
                                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold"
                                  >
                                    Disable
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleChangeStatus(u, 'Active')}
                                  className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold"
                                >
                                  Activate
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 4: ROLE MANAGEMENT */}
      {activeTab === 'roles' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Role Management</h2>
              <p className="text-xs text-slate-500">
                Manage predefined system roles and create custom roles. Roles currently assigned to users cannot be deleted.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNewRoleModal(true)}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center space-x-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Create Custom Role</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {roles.map((r) => (
              <div
                key={r.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <span className="font-extrabold text-slate-900 text-sm">{r.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          r.isProtected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : r.isSystem
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {r.isProtected ? 'Protected' : r.isSystem ? 'System' : 'Custom'}
                      </span>
                    </div>
                    <span className="text-xs font-mono font-bold text-slate-500 tabular-nums">
                      {r.userCount || 0} user(s)
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{r.description}</p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectRoleForMatrix(r.id);
                      setActiveTab('permissions');
                    }}
                    className="text-xs font-bold text-blue-700 hover:underline flex items-center space-x-1"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>{r.isProtected ? 'View Permissions' : 'Edit Permissions'}</span>
                  </button>

                  {!r.isProtected && (
                    <div className="flex items-center space-x-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingRoleMeta({
                            id: r.id,
                            name: r.name,
                            description: r.description,
                          })
                        }
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                        title="Edit Role"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {!r.isSystem && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRole(r)}
                          className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700"
                          title="Delete Custom Role"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 5: PERMISSION MATRIX */}
      {activeTab === 'permissions' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Role Permission Matrix</h2>
              <p className="text-xs text-slate-500">
                Toggle module access and actions (View, Create, Edit, Delete, Approve, Export). Enforced on both frontend and backend.
              </p>
            </div>
            <div className="flex items-center space-x-2">
              <select
                value={selectedRoleId}
                onChange={(e) => handleSelectRoleForMatrix(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold bg-white"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} {r.isProtected ? '(Protected)' : ''}
                  </option>
                ))}
              </select>
              {selectedRole && !selectedRole.isProtected && (
                <button
                  type="button"
                  onClick={handleSaveRolePermissions}
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center space-x-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Save Matrix</span>
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-3 px-4">Module</th>
                  {PERMISSION_ACTIONS.map((act) => (
                    <th key={act.id} className="py-3 px-3 text-center">
                      {act.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {APP_MODULE_LABELS.map((mod) => (
                  <tr key={mod.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{mod.label}</div>
                      <div className="text-[11px] text-slate-500">{mod.description}</div>
                    </td>
                    {PERMISSION_ACTIONS.map((act) => {
                      const checked = Boolean(roleMatrixDraft[mod.id]?.[act.id]);
                      const disabled = Boolean(selectedRole?.isProtected);
                      return (
                        <td key={act.id} className="py-3 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => {
                              setRoleMatrixDraft((prev) => ({
                                ...prev,
                                [mod.id]: {
                                  ...prev[mod.id],
                                  [act.id]: !checked,
                                },
                              }));
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:cursor-not-allowed"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 6: FACTORY MANAGEMENT */}
      {activeTab === 'factories' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Registered Factory Profiles</h2>
            <p className="text-xs text-slate-500">
              Super Admins can view all factory profiles. Regular users are restricted to their authorized factories.
            </p>
          </div>
          {factories.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              No factory profiles registered yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {factories.map((f) => (
                <div key={f.ownerUserId} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-start space-x-3">
                    {f.factoryLogo ? (
                      <img
                        src={f.factoryLogo}
                        alt={f.factoryName}
                        className="w-12 h-12 rounded-xl object-contain border border-slate-200 bg-slate-50 p-1 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <Building2 className="w-6 h-6" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="font-extrabold text-slate-900 text-sm truncate">{f.factoryName}</h3>
                      {f.companyName && <div className="text-xs text-slate-600 truncate">{f.companyName}</div>}
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">{f.factoryAddress || 'Address not set'}</div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase font-bold block">Owner</span>
                      <span className="font-semibold text-slate-800">{f.ownerName}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase font-bold block">Contact</span>
                      <span className="font-semibold text-slate-800">{f.contactPerson || f.contactEmail || '—'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase font-bold block">Authorized Users</span>
                      <span className="font-bold text-blue-700 tabular-nums">{f.assignedUsersCount}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase font-bold block">Audits</span>
                      <span className="font-bold text-emerald-700 tabular-nums">{f.auditsCount}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 7: ACTIVITY OVERVIEW */}
      {activeTab === 'activity' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
            <div className="flex gap-1.5">
              {(['logs', 'logins', 'alerts'] as const).map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setActivitySubTab(sub)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    activitySubTab === sub
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {sub === 'logs'
                    ? `Admin Audit Trail (${activityLogs.length})`
                    : sub === 'logins'
                    ? `Login History (${loginHistory.length})`
                    : `Security Alerts (${alerts.length})`}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            {activitySubTab === 'logs' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] sticky top-0">
                  <tr>
                    <th className="py-2.5 px-4">Time</th>
                    <th className="py-2.5 px-4">Actor</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activityLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(l.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-800 whitespace-nowrap">
                        {l.actorUsername} <span className="text-[10px] text-slate-400">({l.actorRole})</span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-blue-700">{l.action}</td>
                      <td className="py-2.5 px-4 text-slate-600">{l.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activitySubTab === 'logins' && (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] sticky top-0">
                  <tr>
                    <th className="py-2.5 px-4">Time</th>
                    <th className="py-2.5 px-4">User</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loginHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(h.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-800">{h.username}</td>
                      <td className="py-2.5 px-4 uppercase text-[10px] font-bold text-slate-500">{h.loginType}</td>
                      <td className="py-2.5 px-4 font-bold text-slate-800">{h.status}</td>
                      <td className="py-2.5 px-4 text-slate-600">{h.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activitySubTab === 'alerts' && (
              <div className="divide-y divide-slate-100">
                {alerts.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">No security alerts recorded.</div>
                ) : (
                  alerts.map((a) => (
                    <div key={a.id} className="p-4 flex items-start justify-between gap-4">
                      <div className="space-y-0.5">
                        <div className="text-xs font-extrabold text-slate-900">{a.title}</div>
                        <div className="text-xs text-slate-600">{a.message}</div>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                        {new Date(a.timestamp).toLocaleString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 8: GOOGLE SHEETS INTEGRATION & SYNC QUEUE */}
      {activeTab === 'sheets' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-extrabold text-slate-900 flex items-center space-x-2">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                  <span>Automatic Google Sheets Integration</span>
                </h2>
                <p className="text-xs text-slate-600">
                  Approved user registrations, role updates, and account status changes are recorded automatically without duplicates. Zero passwords, hashes, OTP codes, or secrets are ever sent.
                </p>
              </div>

              {!sheetsConn.connected ? (
                <button
                  type="button"
                  onClick={handleConnectGoogle}
                  disabled={busy}
                  className="shrink-0 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 shadow-xs text-slate-800 text-xs font-bold flex items-center space-x-2.5 min-h-[42px]"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                  </svg>
                  <span>Sign in with Google</span>
                </button>
              ) : (
                <div className="flex items-center space-x-2">
                  <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                    {sheetsConn.email}
                  </div>
                  <button
                    type="button"
                    onClick={handleDisconnectGoogle}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-red-50 text-slate-700 hover:text-red-700 text-xs font-bold flex items-center space-x-1"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Disconnect</span>
                  </button>
                </div>
              )}
            </div>

            {/* Spreadsheet Binding Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">Linked Spreadsheet</div>
                {sheetsConfig?.spreadsheetId ? (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="font-bold text-slate-900">{sheetsConfig.spreadsheetTitle || 'Linked Google Sheet'}</div>
                    <div className="font-mono text-[11px] text-slate-500 break-all">
                      ID: {sheetsConfig.spreadsheetId} • Tab: {sheetsConfig.sheetTabName}
                    </div>
                    {sheetsConfig.spreadsheetUrl && (
                      <a
                        href={sheetsConfig.spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center space-x-1 text-blue-700 hover:underline font-bold pt-1"
                      >
                        <span>Open in Google Sheets</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    No spreadsheet linked yet. Connect Google Sheets and create a new sheet or paste an existing Sheet ID/URL.
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">Create or Connect Sheet</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCreateSpreadsheet}
                    disabled={!sheetsConn.connected || busy}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold"
                  >
                    + Create New Sheet
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSyncQueueNow('pending')}
                    disabled={!sheetsConn.connected || !sheetsConfig?.spreadsheetId || busy}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold"
                  >
                    Sync Pending ({sheetsStats.pendingSyncCount + sheetsStats.failedSyncCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSyncQueueNow('all-approved')}
                    disabled={!sheetsConn.connected || !sheetsConfig?.spreadsheetId || busy}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold"
                  >
                    Sync All Approved
                  </button>
                </div>
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={manualSheetId}
                    onChange={(e) => setManualSheetId(e.target.value)}
                    placeholder="Paste existing Google Sheet URL or ID"
                    className="flex-1 px-3 py-1.5 border border-slate-300 rounded-xl text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleBindExistingSheet}
                    disabled={!sheetsConn.connected || busy}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-bold"
                  >
                    Link
                  </button>
                </div>
              </div>
            </div>

            <div className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
              <strong>Columns synced:</strong> {SHEETS_HEADERS.join(' • ')}
            </div>
          </div>

          {/* Sync Queue Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-sm font-extrabold text-slate-900">Synchronization Queue</h3>
              <div className="flex items-center space-x-2 text-xs font-bold tabular-nums">
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {sheetsStats.syncedCount} Synced
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                  {sheetsStats.pendingSyncCount} Pending
                </span>
                <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                  {sheetsStats.failedSyncCount} Failed
                </span>
              </div>
            </div>

            {sheetsQueue.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No queued sync events yet. Approving a user or updating their role/status automatically adds a record here.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-4">Registration ID</th>
                      <th className="py-2.5 px-4">User</th>
                      <th className="py-2.5 px-4">Factory</th>
                      <th className="py-2.5 px-4">Role / Status</th>
                      <th className="py-2.5 px-4">Event</th>
                      <th className="py-2.5 px-4">Sync Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sheetsQueue.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 px-4 font-mono text-[11px] font-bold text-slate-800">
                          {item.registrationId}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-bold text-slate-900">{item.payload.fullName}</div>
                          <div className="text-slate-500">{item.payload.emailAddress}</div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{item.payload.factoryName || '—'}</td>
                        <td className="py-2.5 px-4">
                          <span className="font-semibold text-slate-800">{item.payload.assignedRole}</span>
                          <span className="text-slate-400"> • </span>
                          <span className="text-slate-600">{item.payload.accountStatus}</span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 capitalize">
                          {item.action.replace('_', ' ')}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${STATUS_BADGE[item.syncStatus]}`}>
                            {item.syncStatus}
                          </span>
                          {item.lastError && (
                            <div className="text-[10px] text-red-600 mt-0.5 max-w-[200px] truncate" title={item.lastError}>
                              {item.lastError}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL */}
      {confirmDialog && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">{confirmDialog.title}</h3>
            <p className="text-sm text-slate-600 leading-relaxed">{confirmDialog.description}</p>
            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => confirmDialog.onConfirm()}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold flex items-center space-x-1.5 ${
                  confirmDialog.tone === 'danger'
                    ? 'bg-red-600 hover:bg-red-700'
                    : confirmDialog.tone === 'success'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{confirmDialog.confirmLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REJECT REGISTRATION MODAL */}
      {rejectModalUser && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Reject Registration Request</h3>
            <p className="text-xs text-slate-600">
              Reject <strong>{rejectModalUser.fullName}</strong> ({rejectModalUser.email}). They will not be allowed to access the dashboard.
            </p>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Reason (optional)</label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Explain why this request was rejected..."
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-red-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setRejectModalUser(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmReject}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE CUSTOM ROLE MODAL */}
      {newRoleModal && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateRole} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Create Custom Role</h3>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Role Name *</label>
              <input
                type="text"
                required
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="e.g. Compliance Reviewer"
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={newRoleDesc}
                onChange={(e) => setNewRoleDesc(e.target.value)}
                placeholder="Briefly describe responsibilities..."
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
              />
            </div>
            <div className="flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setNewRoleModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
              >
                Create Role
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT ROLE METADATA MODAL */}
      {editingRoleMeta && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleSaveRoleMeta} className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Edit Role Details</h3>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Role Name</label>
              <input
                type="text"
                required
                disabled={roles.find((r) => r.id === editingRoleMeta.id)?.isSystem}
                value={editingRoleMeta.name}
                onChange={(e) => setEditingRoleMeta({ ...editingRoleMeta, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
              <textarea
                rows={3}
                value={editingRoleMeta.description}
                onChange={(e) => setEditingRoleMeta({ ...editingRoleMeta, description: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs"
              />
            </div>
            <div className="flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setEditingRoleMeta(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PER-USER PERMISSION OVERRIDES MODAL */}
      {permUser && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[85vh] overflow-hidden flex flex-col shadow-2xl border border-slate-200">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Individual Permissions — {permUser.fullName}
                </h3>
                <p className="text-xs text-slate-500">Base role: {permUser.role}. Overrides apply immediately on next request.</p>
              </div>
              <button
                type="button"
                onClick={() => setPermDraft({})}
                className="text-xs font-bold text-blue-700 hover:underline"
              >
                Reset to Role Defaults
              </button>
            </div>
            <div className="overflow-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] sticky top-0">
                  <tr>
                    <th className="py-2.5 px-4">Module</th>
                    {PERMISSION_ACTIONS.map((a) => (
                      <th key={a.id} className="py-2.5 px-2 text-center">{a.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {APP_MODULE_LABELS.map((mod) => (
                    <tr key={mod.id}>
                      <td className="py-2.5 px-4 font-bold text-slate-800">{mod.label}</td>
                      {PERMISSION_ACTIONS.map((act) => {
                        const baseVal = Boolean(permUser.effectivePermissions?.[mod.id]?.[act.id]);
                        const ov = permDraft[mod.id]?.[act.id];
                        const val = typeof ov === 'boolean' ? ov : baseVal;
                        return (
                          <td key={act.id} className="py-2.5 px-2 text-center">
                            <input
                              type="checkbox"
                              checked={val}
                              onChange={() => toggleUserOverride(mod.id, act.id, baseVal)}
                              className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="p-4 border-t border-slate-200 flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setPermUser(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={saveUserOverridePermissions}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
              >
                Save Overrides
              </button>
            </div>
          </div>
        </div>
      )}

      {/* USER FACTORY ASSIGNMENT MODAL */}
      {factoryUser && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              Assign Permitted Factories — {factoryUser.fullName}
            </h3>
            <p className="text-xs text-slate-500">
              Select which factory profiles this user is authorized to view or manage (in addition to their own profile).
            </p>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {factories.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">No factory profiles registered yet.</div>
              ) : (
                factories.map((f) => {
                  const checked = factoryDraftIds.includes(f.ownerUserId);
                  return (
                    <label
                      key={f.ownerUserId}
                      className="flex items-center space-x-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setFactoryDraftIds((prev) =>
                            checked ? prev.filter((id) => id !== f.ownerUserId) : [...prev, f.ownerUserId]
                          )
                        }
                        className="w-4 h-4 rounded border-slate-300 text-blue-600"
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{f.factoryName}</div>
                        <div className="text-[11px] text-slate-500 truncate">Owner: {f.ownerName}</div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
            <div className="flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setFactoryUser(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={saveFactoryAssignments}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
              >
                Save Factory Access
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
