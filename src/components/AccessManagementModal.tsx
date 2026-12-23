import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Share2,
  Users,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Trash2,
  Plus,
  UserPlus,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Ban,
  MailCheck,
  Send,
  History,
  Unlock,
  Search,
  CheckCheck,
  Activity,
  Bell,
} from 'lucide-react';
import {
  UserAccount,
  SharedAccessLink,
  AccessRole,
  UserRole,
  LoginHistoryEntry,
  SecurityAlert,
  SecurityActivityLog,
} from '../types/audit';
import {
  fetchUsers,
  createUser,
  resetUserPassword,
  toggleUserStatus,
  deleteUser,
  fetchShareLinks,
  createShareLink,
  toggleShareLinkRevoke,
  deleteShareLink,
  adminSendVerificationOtp,
  adminSetUserVerification,
  adminSetUserApproval,
  adminUnlockUser,
  fetchSecurityOverview,
  fetchLoginHistory,
  fetchSecurityAlerts,
  acknowledgeAlert,
  fetchSecurityLogs,
  updateSecurityPolicy,
  SecurityOverview,
} from '../services/authService';
import { PasswordInput } from './PasswordInput';

interface AccessManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserRole: UserRole;
  language: 'EN' | 'BN';
  factoryName: string;
}

type ModalTab = 'share' | 'users' | 'verification' | 'security-logs';
type VerificationFilter = 'all' | 'verified' | 'unverified' | 'inactive' | 'locked';

export const AccessManagementModal: React.FC<AccessManagementModalProps> = ({
  isOpen,
  onClose,
  currentUserRole,
  language,
  factoryName,
}) => {
  const isAdmin = currentUserRole === 'Super Admin';

  const [activeTab, setActiveTab] = useState<ModalTab>(isAdmin ? 'verification' : 'share');

  // Shared Links State
  const [shares, setShares] = useState<SharedAccessLink[]>([]);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // New Link Form State
  const [isCreatingLink, setIsCreatingLink] = useState(false);
  const [linkName, setLinkName] = useState('');
  const [linkRole, setLinkRole] = useState<AccessRole>('Top Management');
  const [isPasswordProtected, setIsPasswordProtected] = useState(true);
  const [linkPassword, setLinkPassword] = useState('');
  const [linkExpiry, setLinkExpiry] = useState<'24h' | '3d' | '7d' | '30d' | 'never'>('7d');
  const [linkMaxUses, setLinkMaxUses] = useState<string>('25');
  const [linkError, setLinkError] = useState('');
  const [linkSuccess, setLinkSuccess] = useState('');

  // Users State
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [isCreatingUser, setIsCreatingUser] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newUserRole, setNewUserRole] = useState<AccessRole>('Executive / Officer');
  const [newUserDept, setNewUserDept] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRequireVerify, setNewUserRequireVerify] = useState(true);
  const [userError, setUserError] = useState('');
  const [userSuccess, setUserSuccess] = useState('');

  // Reset Password Dialog State
  const [resettingUser, setResettingUser] = useState<UserAccount | null>(null);
  const [resetNewPass, setResetNewPass] = useState('');

  // Verification & Security Center State
  const [overview, setOverview] = useState<SecurityOverview | null>(null);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);
  const [alerts, setAlerts] = useState<SecurityAlert[]>([]);
  const [activityLogs, setActivityLogs] = useState<SecurityActivityLog[]>([]);
  const [verifyFilter, setVerifyFilter] = useState<VerificationFilter>('all');
  const [verifySearch, setVerifySearch] = useState('');
  const [securityNotice, setSecurityNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [logSubTab, setLogSubTab] = useState<'alerts' | 'history' | 'activity'>('alerts');

  const [isLoading, setIsLoading] = useState(false);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<UserAccount | null>(null);
  const [confirmDeleteShare, setConfirmDeleteShare] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && isAdmin) {
      loadAllData();
    }
  }, [isOpen, isAdmin]);

  const loadAllData = async () => {
    setIsLoading(true);
    try {
      const [sharesData, usersData, ov, hist, al, logs] = await Promise.all([
        fetchShareLinks(),
        fetchUsers(),
        fetchSecurityOverview(),
        fetchLoginHistory(),
        fetchSecurityAlerts(),
        fetchSecurityLogs(),
      ]);
      setShares(sharesData);
      setUsers(usersData);
      if (ov) setOverview(ov);
      setLoginHistory(hist);
      setAlerts(al);
      setActivityLogs(logs);
    } finally {
      setIsLoading(false);
    }
  };

  const filteredVerificationUsers = useMemo(() => {
    const q = verifySearch.trim().toLowerCase();
    return users.filter((u) => {
      if (q) {
        const hit =
          u.fullName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (verifyFilter === 'verified') return u.emailVerified;
      if (verifyFilter === 'unverified') return !u.emailVerified;
      if (verifyFilter === 'inactive') return u.status === 'Suspended';
      if (verifyFilter === 'locked') return !!u.lockedUntil;
      return true;
    });
  }, [users, verifyFilter, verifySearch]);

  if (!isOpen) return null;

  const getFullShareUrl = (token: string) => `${window.location.origin}/?invite=${token}`;

  const handleCopyLink = (token: string) => {
    navigator.clipboard.writeText(getFullShareUrl(token));
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2500);
  };

  const handleCreateShareLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError('');
    setLinkSuccess('');
    if (!linkName.trim()) {
      setLinkError('Please provide a name or recipient for this link.');
      return;
    }
    if (isPasswordProtected && linkPassword.length < 6) {
      setLinkError('Passcode must be at least 6 characters long.');
      return;
    }
    const res = await createShareLink({
      name: linkName,
      assignedRole: linkRole === 'Super Admin' ? 'Top Management' : linkRole,
      isPasswordProtected,
      password: isPasswordProtected ? linkPassword : undefined,
      expiresDuration: linkExpiry,
      maxUses: linkMaxUses ? parseInt(linkMaxUses, 10) : undefined,
      createdBy: `${currentUserRole}`,
    });
    if (res.success && res.share) {
      setShares([res.share, ...shares]);
      setLinkSuccess(`Share link created for "${res.share.name}".`);
      setIsCreatingLink(false);
      setLinkName('');
      setLinkPassword('');
    } else {
      setLinkError(res.error || 'Failed to create share link.');
    }
  };

  const handleToggleRevokeShare = async (id: string) => {
    const res = await toggleShareLinkRevoke(id);
    if (res.success) {
      setShares(
        shares.map((s) =>
          s.id === id ? { ...s, status: s.status === 'Revoked' ? 'Active' : 'Revoked' } : s
        )
      );
    }
  };

  const handleDeleteShare = async (id: string) => {
    const res = await deleteShareLink(id);
    if (res.success) {
      setShares(shares.filter((s) => s.id !== id));
      setConfirmDeleteShare(null);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError('');
    setUserSuccess('');
    if (!newUsername || !newEmail || !newFullName || !newUserPassword) {
      setUserError('Please fill in all mandatory fields.');
      return;
    }
    if (newUserPassword.length < 8) {
      setUserError('Password must be at least 8 characters and include letters and numbers.');
      return;
    }
    const res = await createUser({
      username: newUsername,
      email: newEmail,
      fullName: newFullName,
      role: newUserRole,
      department: newUserDept || 'Operations',
      password: newUserPassword,
      requireVerification: newUserRequireVerify,
    });
    if (res.success && res.user) {
      setUsers([...users, res.user]);
      setUserSuccess(`User account created for ${res.user.fullName}.`);
      setIsCreatingUser(false);
      setNewUsername('');
      setNewEmail('');
      setNewFullName('');
      setNewUserDept('');
      setNewUserPassword('');
      loadAllData();
    } else {
      setUserError(res.error || 'Failed to create user.');
    }
  };

  const handleToggleUserStatus = async (user: UserAccount) => {
    const nextStatus = user.status === 'Active' ? 'Suspended' : 'Active';
    setBusyUserId(user.id);
    setSecurityNotice(null);
    try {
      const res = await toggleUserStatus(user.id, nextStatus);
      if (res.success) {
        const label = nextStatus === 'Suspended' ? 'Deactivated' : 'Activated';
        setUsers(users.map((u) => (u.id === user.id ? { ...u, status: nextStatus } : u)));
        setUserSuccess(`${user.fullName} is now ${label}.`);
        setSecurityNotice({ type: 'ok', text: `${user.fullName} has been ${label.toLowerCase()}.` });
        loadAllData();
      } else {
        setUserError(res.error || 'Failed to update status.');
        setSecurityNotice({ type: 'err', text: res.error || 'Failed to update account status.' });
      }
    } finally {
      setBusyUserId(null);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError('');
    setUserSuccess('');
    if (!resettingUser || resetNewPass.length < 8) {
      setUserError('Password must be at least 8 characters with letters and numbers.');
      return;
    }
    const res = await resetUserPassword(resettingUser.id, resetNewPass);
    if (res.success) {
      setUserSuccess(res.message || 'Password updated securely.');
      setResettingUser(null);
      setResetNewPass('');
      loadAllData();
    } else {
      setUserError(res.error || 'Failed to reset password.');
    }
  };

  const handleDeleteUserConfirm = async (user: UserAccount) => {
    const res = await deleteUser(user.id);
    if (res.success) {
      setUsers(users.filter((u) => u.id !== user.id));
      setConfirmDeleteUser(null);
      setUserSuccess(`Deleted account for ${user.fullName}.`);
      loadAllData();
    } else {
      setUserError(res.error || 'Failed to delete user.');
      setConfirmDeleteUser(null);
    }
  };

  const handleSendOtpToUser = async (user: UserAccount) => {
    setBusyUserId(user.id);
    setSecurityNotice(null);
    try {
      const res = await adminSendVerificationOtp(user.id);
      if (res.success) {
        setSecurityNotice({ type: 'ok', text: res.message || `Verification code emailed to ${user.email}.` });
      } else {
        setSecurityNotice({ type: 'err', text: res.error || 'Failed to send verification code.' });
      }
      loadAllData();
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleVerification = async (user: UserAccount) => {
    setBusyUserId(user.id);
    setSecurityNotice(null);
    try {
      const res = await adminSetUserVerification(user.id, !user.emailVerified);
      if (res.success && res.user) {
        setUsers(users.map((u) => (u.id === user.id ? res.user! : u)));
        setSecurityNotice({ type: 'ok', text: res.message || 'Verification status updated.' });
        loadAllData();
      } else {
        setSecurityNotice({ type: 'err', text: res.error || 'Could not update verification status.' });
      }
    } finally {
      setBusyUserId(null);
    }
  };

  const handleSetApproval = async (user: UserAccount, status: 'Approved' | 'Pending' | 'Rejected') => {
    setBusyUserId(user.id);
    setSecurityNotice(null);
    try {
      const res = await adminSetUserApproval(user.id, status);
      if (res.success && res.user) {
        setUsers(users.map((u) => (u.id === user.id ? res.user! : u)));
        setSecurityNotice({ type: 'ok', text: res.message || 'Activation status updated.' });
        loadAllData();
      } else {
        setSecurityNotice({ type: 'err', text: res.error || 'Could not update activation status.' });
      }
    } finally {
      setBusyUserId(null);
    }
  };

  const handleUnlockUser = async (user: UserAccount) => {
    setBusyUserId(user.id);
    setSecurityNotice(null);
    try {
      const res = await adminUnlockUser(user.id);
      if (res.success && res.user) {
        setUsers(users.map((u) => (u.id === user.id ? res.user! : u)));
        setSecurityNotice({ type: 'ok', text: res.message || 'Lockout cleared.' });
        loadAllData();
      } else {
        setSecurityNotice({ type: 'err', text: res.error || 'Could not unlock account.' });
      }
    } finally {
      setBusyUserId(null);
    }
  };

  const handlePolicyToggle = async (
    field: 'requireEmailVerification' | 'requireAdminApproval' | 'enforceAdmin2FA'
  ) => {
    if (!overview) return;
    setSecurityNotice(null);
    const res = await updateSecurityPolicy({ [field]: !overview.config[field] });
    if (res.success && res.config) {
      setOverview({ ...overview, config: res.config });
      setSecurityNotice({ type: 'ok', text: 'Security policy updated.' });
    } else {
      setSecurityNotice({ type: 'err', text: res.error || 'Failed to update policy.' });
    }
  };

  const handleAckAlert = async (alertId: string) => {
    const ok = await acknowledgeAlert(alertId);
    if (ok) {
      setAlerts(alerts.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a)));
      setOverview((prev) =>
        prev ? { ...prev, unackAlertsCount: Math.max(0, prev.unackAlertsCount - 1) } : prev
      );
    }
  };

  const unackCount = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-5xl w-full p-5 sm:p-7 shadow-2xl border border-slate-200 my-4 max-h-[93vh] overflow-y-auto flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-slate-200">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-slate-900 text-white flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {language === 'EN' ? 'Access & Security Control Center' : 'অ্যাক্সেস ও নিরাপত্তা নিয়ন্ত্রণ কেন্দ্র'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {factoryName} • Registration Email Verification, User Status &amp; Audit Logs
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1.5">
            {isAdmin && (
              <button
                onClick={loadAllData}
                disabled={isLoading}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-xl hover:bg-slate-100 transition-colors"
                title="Refresh"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Non-Admin Notice */}
        {!isAdmin ? (
          <div className="py-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">Administrator Access Required</h3>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Only authorized administrators can manage user accounts, email verification statuses, share links, and security logs.
            </p>
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div className="flex border-b border-slate-200 mt-3 mb-5 overflow-x-auto">
              <button
                onClick={() => setActiveTab('verification')}
                className={`flex items-center space-x-2 py-3 px-4 font-bold text-xs border-b-2 transition-all -mb-[1px] whitespace-nowrap shrink-0 ${
                  activeTab === 'verification'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <MailCheck className="w-4 h-4" />
                <span>{language === 'EN' ? 'Email Verification' : 'ইমেইল যাচাইকরণ'}</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  {overview ? `${overview.pendingVerifyCount}` : '0'}
                </span>
              </button>

              <button
                onClick={() => setActiveTab('users')}
                className={`flex items-center space-x-2 py-3 px-4 font-bold text-xs border-b-2 transition-all -mb-[1px] whitespace-nowrap shrink-0 ${
                  activeTab === 'users'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>{language === 'EN' ? 'Users & Roles' : 'ব্যবহারকারী'}</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">{users.length}</span>
              </button>

              <button
                onClick={() => setActiveTab('security-logs')}
                className={`flex items-center space-x-2 py-3 px-4 font-bold text-xs border-b-2 transition-all -mb-[1px] whitespace-nowrap shrink-0 ${
                  activeTab === 'security-logs'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <History className="w-4 h-4" />
                <span>{language === 'EN' ? 'Alerts & Logs' : 'সতর্কতা ও লগ'}</span>
                {unackCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px] text-red-700 font-extrabold">
                    {unackCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => setActiveTab('share')}
                className={`flex items-center space-x-2 py-3 px-4 font-bold text-xs border-b-2 transition-all -mb-[1px] whitespace-nowrap shrink-0 ${
                  activeTab === 'share'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <Share2 className="w-4 h-4" />
                <span>{language === 'EN' ? 'Share Links' : 'শেয়ার লিঙ্ক'}</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">{shares.length}</span>
              </button>
            </div>

            {/* TAB: EMAIL VERIFICATION CONTROL */}
            {activeTab === 'verification' && (
              <div className="space-y-5">
                {/* Summary KPI Row */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                    <div className="text-[11px] font-semibold text-slate-500">Total Users</div>
                    <div className="text-xl font-extrabold text-slate-900 font-mono tabular-nums mt-0.5">
                      {overview?.totalUsers ?? users.length}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                    <div className="text-[11px] font-semibold text-emerald-700">Verified</div>
                    <div className="text-xl font-extrabold text-emerald-700 font-mono tabular-nums mt-0.5">
                      {overview?.verifiedCount ?? users.filter((u) => u.emailVerified).length}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                    <div className="text-[11px] font-semibold text-amber-700">Unverified</div>
                    <div className="text-xl font-extrabold text-amber-700 font-mono tabular-nums mt-0.5">
                      {overview?.pendingVerifyCount ?? users.filter((u) => !u.emailVerified).length}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                    <div className="text-[11px] font-semibold text-slate-600">Inactive</div>
                    <div className="text-xl font-extrabold text-slate-700 font-mono tabular-nums mt-0.5">
                      {overview?.inactiveCount ?? users.filter((u) => u.status === 'Suspended').length}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-white col-span-2 sm:col-span-1">
                    <div className="text-[11px] font-semibold text-red-700">Locked</div>
                    <div className="text-xl font-extrabold text-red-700 font-mono tabular-nums mt-0.5">
                      {overview?.lockedCount ?? users.filter((u) => u.lockedUntil).length}
                    </div>
                  </div>
                </div>

                {/* EmailJS Status Warning */}
                {overview && !overview.smtpConfigured && (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start space-x-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <strong>EmailJS Not Configured:</strong> Configure <code className="font-mono">EMAILJS_SERVICE_ID</code>, <code className="font-mono">EMAILJS_TEMPLATE_ID</code>, and <code className="font-mono">EMAILJS_PUBLIC_KEY</code> in server environment variables to send 6-digit registration and login OTP emails automatically.
                    </div>
                  </div>
                )}

                {/* Active Authentication Policy Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">Registration Email OTP (5 min)</span>
                    <span className="font-mono font-bold text-emerald-700">Enabled</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">Login Email OTP (EmailJS)</span>
                    <span className="font-mono font-bold text-emerald-700">Enabled</span>
                  </div>
                </div>

                {securityNotice && (
                  <div
                    className={`p-3 rounded-xl border text-xs flex items-center space-x-2 ${
                      securityNotice.type === 'ok'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    {securityNotice.type === 'ok' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    )}
                    <span>{securityNotice.text}</span>
                  </div>
                )}

                {/* Search & Filter */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={verifySearch}
                      onChange={(e) => setVerifySearch(e.target.value)}
                      placeholder="Search by name, username, or email..."
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {(
                      [
                        ['all', 'All'],
                        ['verified', 'Verified'],
                        ['unverified', 'Unverified'],
                        ['inactive', 'Inactive'],
                        ['locked', 'Locked'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        onClick={() => setVerifyFilter(id)}
                        className={`px-2.5 py-1.5 rounded-lg font-semibold border transition-colors whitespace-nowrap ${
                          verifyFilter === id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Verification Control Table */}
                <div className="overflow-x-auto border border-slate-200 rounded-2xl bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px]">
                      <tr>
                        <th className="py-3 px-4">User</th>
                        <th className="py-3 px-3">Verification</th>
                        <th className="py-3 px-3">Account Status</th>
                        <th className="py-3 px-4 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredVerificationUsers.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-slate-500">
                            No users match the selected filter.
                          </td>
                        </tr>
                      ) : (
                        filteredVerificationUsers.map((user) => {
                          const isBusy = busyUserId === user.id;
                          return (
                            <tr key={user.id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-3 px-4">
                                <div className="font-bold text-slate-900">{user.fullName}</div>
                                <div className="text-[11px] text-slate-500 font-mono">
                                  @{user.username} • {user.email}
                                </div>
                                {user.lockedUntil && (
                                  <div className="text-[10px] font-bold text-red-700 mt-0.5">
                                    Locked until {new Date(user.lockedUntil).toLocaleTimeString()}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`font-bold text-[11px] ${
                                    user.emailVerified ? 'text-emerald-700' : 'text-amber-700'
                                  }`}
                                >
                                  {user.emailVerified ? 'Verified' : 'Unverified'}
                                </span>
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`font-bold text-[11px] ${
                                    user.status === 'Active'
                                      ? 'text-emerald-700'
                                      : user.status === 'Pending'
                                      ? 'text-amber-700'
                                      : 'text-red-700'
                                  }`}
                                >
                                  {user.status === 'Suspended' ? 'Deactivated' : user.status}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <button
                                    disabled={isBusy}
                                    onClick={() => handleSendOtpToUser(user)}
                                    className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg text-[11px] font-semibold inline-flex items-center space-x-1 whitespace-nowrap disabled:opacity-50"
                                    title="Email a fresh 6-digit verification code (hidden from admin)"
                                  >
                                    <Send className="w-3 h-3" />
                                    <span>Resend OTP</span>
                                  </button>

                                  <button
                                    disabled={isBusy}
                                    onClick={() => handleToggleVerification(user)}
                                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                                  >
                                    {user.emailVerified ? 'Set Unverified' : 'Mark Verified'}
                                  </button>

                                  {user.username !== 'admin' && (
                                    <button
                                      disabled={isBusy}
                                      onClick={() => handleToggleUserStatus(user)}
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap disabled:opacity-50 ${
                                        user.status === 'Active'
                                          ? 'bg-red-50 hover:bg-red-100 text-red-700 border border-red-200'
                                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                      }`}
                                    >
                                      {user.status === 'Active' ? 'Deactivate' : 'Activate'}
                                    </button>
                                  )}

                                  {user.lockedUntil && (
                                    <button
                                      disabled={isBusy}
                                      onClick={() => handleUnlockUser(user)}
                                      className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-semibold inline-flex items-center space-x-1 whitespace-nowrap"
                                    >
                                      <Unlock className="w-3 h-3" />
                                      <span>Unlock</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <p className="text-[11px] text-slate-500 flex items-center space-x-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>
                    Privacy enforced: Administrators can never view any user&apos;s password or active verification code.
                  </span>
                </p>
              </div>
            )}

            {/* TAB: USER ACCOUNTS & ROLES */}
            {activeTab === 'users' && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Factory User Management</h3>
                    <p className="text-[11px] text-slate-500">
                      Create accounts, manage roles, reset passwords securely (scrypt hashed), and suspend access.
                    </p>
                  </div>
                  {!isCreatingUser && (
                    <button
                      onClick={() => setIsCreatingUser(true)}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 min-h-[40px] whitespace-nowrap"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Add User</span>
                    </button>
                  )}
                </div>

                {userSuccess && (
                  <div className="p-3 bg-emerald-50 text-emerald-900 text-xs rounded-xl flex items-center space-x-2 border border-emerald-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{userSuccess}</span>
                  </div>
                )}
                {userError && (
                  <div className="p-3 bg-red-50 text-red-900 text-xs rounded-xl flex items-center space-x-2 border border-red-200">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{userError}</span>
                  </div>
                )}

                {isCreatingUser && (
                  <form
                    onSubmit={handleCreateUser}
                    className="p-5 bg-white rounded-2xl border border-blue-300 space-y-4"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-900 uppercase">Register New User</span>
                      <button
                        type="button"
                        onClick={() => setIsCreatingUser(false)}
                        className="text-slate-500 hover:text-slate-800 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-700 font-bold mb-1">Full Name *</label>
                        <input
                          type="text"
                          required
                          value={newFullName}
                          onChange={(e) => setNewFullName(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-700 font-bold mb-1">Username *</label>
                        <input
                          type="text"
                          required
                          value={newUsername}
                          onChange={(e) => setNewUsername(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-700 font-bold mb-1">Email Address *</label>
                        <input
                          type="email"
                          required
                          value={newEmail}
                          onChange={(e) => setNewEmail(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-700 font-bold mb-1">Security Role *</label>
                        <select
                          value={newUserRole}
                          onChange={(e) => setNewUserRole(e.target.value as AccessRole)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        >
                          <option value="Manager">Manager</option>
                          <option value="Executive / Officer">Executive / Officer</option>
                          <option value="Top Management">Top Management</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-700 font-bold mb-1">Department</label>
                        <input
                          type="text"
                          value={newUserDept}
                          onChange={(e) => setNewUserDept(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-700 font-bold mb-1">Initial Password *</label>
                        <PasswordInput
                          required
                          autoComplete="new-password"
                          placeholder="•••••••• (min. 8 chars)"
                          value={newUserPassword}
                          onChange={(e) => setNewUserPassword(e.target.value)}
                          className="pl-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <label className="sm:col-span-2 flex items-center space-x-2 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={newUserRequireVerify}
                          onChange={(e) => setNewUserRequireVerify(e.target.checked)}
                          className="w-4 h-4 accent-blue-600"
                        />
                        <span className="text-slate-700 font-medium">
                          Require email verification with 6-digit OTP before account activation
                        </span>
                      </label>
                    </div>
                    <div className="flex justify-end space-x-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setIsCreatingUser(false)}
                        className="px-3 py-1.5 text-slate-600 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold"
                      >
                        Create User
                      </button>
                    </div>
                  </form>
                )}

                {confirmDeleteUser && (
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-red-900">
                    <span>
                      Delete account <strong>{confirmDeleteUser.fullName}</strong> (@{confirmDeleteUser.username}) permanently?
                    </span>
                    <div className="flex items-center space-x-2 shrink-0">
                      <button
                        onClick={() => handleDeleteUserConfirm(confirmDeleteUser)}
                        className="px-3 py-1.5 bg-red-600 text-white rounded-lg font-bold"
                      >
                        Confirm Delete
                      </button>
                      <button
                        onClick={() => setConfirmDeleteUser(null)}
                        className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 rounded-lg font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto border border-slate-200 rounded-2xl bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px]">
                      <tr>
                        <th className="py-3 px-4">User</th>
                        <th className="py-3 px-3">Role</th>
                        <th className="py-3 px-3">Department</th>
                        <th className="py-3 px-3">Status</th>
                        <th className="py-3 px-3">Last Login</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {users.map((user) => (
                        <tr key={user.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">{user.fullName}</div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              @{user.username} • {user.email}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-semibold text-slate-800 whitespace-nowrap">{user.role}</td>
                          <td className="py-3 px-3 text-slate-600">{user.department}</td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`text-[11px] font-bold ${
                                user.status === 'Active' ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {user.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-[11px] text-slate-500 font-mono tabular-nums whitespace-nowrap">
                            {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleDateString() : 'Never'}
                          </td>
                          <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              onClick={() => {
                                setResettingUser(user);
                                setResetNewPass('');
                              }}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[11px] font-semibold"
                            >
                              Set Password
                            </button>
                            <button
                              onClick={() => handleToggleUserStatus(user)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                                user.status === 'Active'
                                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-800'
                                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {user.status === 'Active' ? 'Suspend' : 'Activate'}
                            </button>
                            {user.username !== 'admin' && (
                              <button
                                onClick={() => setConfirmDeleteUser(user)}
                                className="p-1.5 hover:bg-red-50 text-slate-400 hover:text-red-600 rounded-lg inline-flex items-center align-middle"
                                title="Delete User"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {resettingUser && (
                  <div className="p-4 bg-slate-900 text-white rounded-2xl space-y-3 border border-slate-800">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="flex items-center space-x-2">
                        <KeyRound className="w-4 h-4 text-amber-400" />
                        <span>Set New Password for {resettingUser.fullName}</span>
                      </span>
                      <button onClick={() => setResettingUser(null)} className="text-slate-400 hover:text-white">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <form onSubmit={handleResetPasswordSubmit} className="flex flex-col sm:flex-row gap-2">
                      <div className="flex-1">
                        <PasswordInput
                          dark
                          required
                          autoComplete="new-password"
                          placeholder="•••••••• (min. 8 chars with letters & numbers)"
                          value={resetNewPass}
                          onChange={(e) => setResetNewPass(e.target.value)}
                          className="pl-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold whitespace-nowrap"
                      >
                        Update Password
                      </button>
                    </form>
                  </div>
                )}
              </div>
            )}

            {/* TAB: ALERTS, LOGIN HISTORY & SECURITY ACTIVITY */}
            {activeTab === 'security-logs' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
                  <button
                    onClick={() => setLogSubTab('alerts')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center space-x-1.5 ${
                      logSubTab === 'alerts'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>Security Alerts ({unackCount})</span>
                  </button>
                  <button
                    onClick={() => setLogSubTab('history')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center space-x-1.5 ${
                      logSubTab === 'history'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Login History ({loginHistory.length})</span>
                  </button>
                  <button
                    onClick={() => setLogSubTab('activity')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center space-x-1.5 ${
                      logSubTab === 'activity'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>Activity Log ({activityLogs.length})</span>
                  </button>
                </div>

                {logSubTab === 'alerts' && (
                  <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
                    {alerts.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-500 border border-slate-200 rounded-2xl">
                        No security alerts recorded yet. Unauthorized admin attempts and lockouts appear here automatically.
                      </div>
                    ) : (
                      alerts.map((alert) => (
                        <div
                          key={alert.id}
                          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                            alert.acknowledged
                              ? 'bg-slate-50 border-slate-200 opacity-75'
                              : alert.severity === 'critical'
                              ? 'bg-red-50 border-red-200'
                              : alert.severity === 'warning'
                              ? 'bg-amber-50 border-amber-200'
                              : 'bg-blue-50 border-blue-200'
                          }`}
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center space-x-2">
                              <span
                                className={`text-[10px] font-extrabold uppercase ${
                                  alert.severity === 'critical'
                                    ? 'text-red-700'
                                    : alert.severity === 'warning'
                                    ? 'text-amber-800'
                                    : 'text-blue-700'
                                }`}
                              >
                                {alert.severity}
                              </span>
                              <span className="font-bold text-slate-900">{alert.title}</span>
                            </div>
                            <p className="text-slate-700">{alert.message}</p>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {new Date(alert.timestamp).toLocaleString()} {alert.ip ? `• IP: ${alert.ip}` : ''}
                            </div>
                          </div>
                          {!alert.acknowledged && (
                            <button
                              onClick={() => handleAckAlert(alert.id)}
                              className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 rounded-lg text-[11px] font-semibold inline-flex items-center space-x-1 shrink-0 whitespace-nowrap"
                            >
                              <CheckCheck className="w-3.5 h-3.5" />
                              <span>Acknowledge</span>
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {logSubTab === 'history' && (
                  <div className="overflow-x-auto border border-slate-200 rounded-2xl max-h-[420px]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px] sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3">Time</th>
                          <th className="py-2.5 px-3">User</th>
                          <th className="py-2.5 px-3">Type</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">Details</th>
                          <th className="py-2.5 px-3">IP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {loginHistory.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-slate-500">
                              No sign-in history recorded yet.
                            </td>
                          </tr>
                        ) : (
                          loginHistory.map((h) => (
                            <tr key={h.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                                {new Date(h.timestamp).toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900">{h.username}</td>
                              <td className="py-2.5 px-3 text-slate-600 capitalize">{h.loginType}</td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`font-bold text-[11px] ${
                                    h.status === 'success'
                                      ? 'text-emerald-700'
                                      : h.status === 'failed' || h.status === 'blocked' || h.status === 'locked'
                                      ? 'text-red-700'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {h.status}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">{h.reason || '—'}</td>
                              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">{h.ip}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {logSubTab === 'activity' && (
                  <div className="overflow-x-auto border border-slate-200 rounded-2xl max-h-[420px]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px] sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3">Time</th>
                          <th className="py-2.5 px-3">Actor</th>
                          <th className="py-2.5 px-3">Action</th>
                          <th className="py-2.5 px-3">Target</th>
                          <th className="py-2.5 px-3">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activityLogs.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-slate-500">
                              No security activity logged yet.
                            </td>
                          </tr>
                        ) : (
                          activityLogs.map((l) => (
                            <tr key={l.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-600 whitespace-nowrap">
                                {new Date(l.timestamp).toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-slate-900">{l.actorUsername}</td>
                              <td className="py-2.5 px-3 font-mono text-[11px] text-blue-700">{l.action}</td>
                              <td className="py-2.5 px-3 text-slate-600">{l.targetUsername || '—'}</td>
                              <td className="py-2.5 px-3 text-slate-700">{l.details}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB: SHARE LINKS */}
            {activeTab === 'share' && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Restricted Share Links</h3>
                    <p className="text-[11px] text-slate-500">
                      Generate passcode-protected invitation links with expiry. Admin role cannot be delegated via share links.
                    </p>
                  </div>
                  {!isCreatingLink && (
                    <button
                      onClick={() => setIsCreatingLink(true)}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 min-h-[40px] whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Share Link</span>
                    </button>
                  )}
                </div>

                {linkSuccess && (
                  <div className="p-3 bg-emerald-50 text-emerald-900 text-xs rounded-xl flex items-center space-x-2 border border-emerald-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{linkSuccess}</span>
                  </div>
                )}
                {linkError && (
                  <div className="p-3 bg-red-50 text-red-900 text-xs rounded-xl flex items-center space-x-2 border border-red-200">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>{linkError}</span>
                  </div>
                )}

                {isCreatingLink && (
                  <form
                    onSubmit={handleCreateShareLink}
                    className="p-5 bg-white rounded-2xl border border-blue-300 space-y-4"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="text-xs font-bold text-slate-900 uppercase">New Share Link</span>
                      <button
                        type="button"
                        onClick={() => setIsCreatingLink(false)}
                        className="text-slate-500 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="sm:col-span-2">
                        <label className="block text-slate-700 font-bold mb-1">Recipient / Name *</label>
                        <input
                          type="text"
                          required
                          value={linkName}
                          onChange={(e) => setLinkName(e.target.value)}
                          placeholder="e.g. Buyer Technical Audit Team"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-700 font-bold mb-1">Assigned Role *</label>
                        <select
                          value={linkRole}
                          onChange={(e) => setLinkRole(e.target.value as AccessRole)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        >
                          <option value="Top Management">Top Management (Read-only)</option>
                          <option value="Executive / Officer">Executive / Officer</option>
                          <option value="Manager">Manager</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-700 font-bold mb-1">Expiration *</label>
                        <select
                          value={linkExpiry}
                          onChange={(e) => setLinkExpiry(e.target.value as any)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        >
                          <option value="24h">24 Hours</option>
                          <option value="3d">3 Days</option>
                          <option value="7d">7 Days</option>
                          <option value="30d">30 Days</option>
                          <option value="never">Never Expires</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-700 font-bold mb-1">Max Uses</label>
                        <input
                          type="number"
                          min="1"
                          value={linkMaxUses}
                          onChange={(e) => setLinkMaxUses(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2 pt-2 border-t border-slate-100 space-y-2">
                        <label className="flex items-center space-x-2 cursor-pointer font-bold text-slate-800">
                          <input
                            type="checkbox"
                            checked={isPasswordProtected}
                            onChange={(e) => setIsPasswordProtected(e.target.checked)}
                            className="w-4 h-4 accent-blue-600"
                          />
                          <span>Require Passcode (Recommended)</span>
                        </label>
                        {isPasswordProtected && (
                          <div className="max-w-sm">
                            <PasswordInput
                              required
                              autoComplete="new-password"
                              placeholder="•••••••• (min. 6 characters)"
                              value={linkPassword}
                              onChange={(e) => setLinkPassword(e.target.value)}
                              className="pl-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none font-mono"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex justify-end space-x-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setIsCreatingLink(false)}
                        className="px-3 py-1.5 text-slate-600 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold"
                      >
                        Generate Share Link
                      </button>
                    </div>
                  </form>
                )}

                {shares.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200 text-slate-500 text-xs">
                    No share links generated yet.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {shares.map((share) => {
                      const isCopied = copiedToken === share.token;
                      const isRevoked = share.status === 'Revoked';
                      const isExpired = Boolean(
                        share.status === 'Expired' ||
                          (share.expiresAt && new Date(share.expiresAt).getTime() < Date.now())
                      );
                      return (
                        <div
                          key={share.id}
                          className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            isRevoked || isExpired ? 'bg-slate-50 border-slate-200 opacity-70' : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="font-bold text-slate-900 text-xs sm:text-sm truncate">{share.name}</h4>
                              <span className="text-[11px] font-semibold text-blue-700">{share.assignedRole}</span>
                              {share.isPasswordProtected && (
                                <span className="text-[11px] text-slate-600 inline-flex items-center space-x-1">
                                  <Lock className="w-3 h-3" />
                                  <span>Protected</span>
                                </span>
                              )}
                              <span
                                className={`text-[11px] font-bold ${
                                  isRevoked ? 'text-red-700' : isExpired ? 'text-amber-700' : 'text-emerald-700'
                                }`}
                              >
                                {isRevoked ? 'Revoked' : isExpired ? 'Expired' : 'Active'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              Uses: {share.useCount}
                              {share.maxUses ? `/${share.maxUses}` : ''} • Expires:{' '}
                              {share.expiresAt ? new Date(share.expiresAt).toLocaleDateString() : 'Never'}
                            </div>
                          </div>

                          <div className="flex items-center space-x-2 shrink-0">
                            <button
                              onClick={() => handleCopyLink(share.token)}
                              disabled={isRevoked || isExpired}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center space-x-1.5 whitespace-nowrap ${
                                isCopied
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200'
                              } disabled:opacity-40`}
                            >
                              {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{isCopied ? 'Copied' : 'Copy Link'}</span>
                            </button>
                            <button
                              onClick={() => handleToggleRevokeShare(share.id)}
                              className="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800"
                              title={isRevoked ? 'Restore' : 'Revoke'}
                            >
                              {isRevoked ? <RefreshCw className="w-4 h-4" /> : <Ban className="w-4 h-4" />}
                            </button>
                            {confirmDeleteShare === share.id ? (
                              <button
                                onClick={() => handleDeleteShare(share.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold"
                              >
                                Delete?
                              </button>
                            ) : (
                              <button
                                onClick={() => setConfirmDeleteShare(share.id)}
                                className="p-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700"
                                title="Delete"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Security Footer */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex items-start space-x-2 text-[11px] text-slate-500">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <p>
            Passwords and 6-digit verification codes are hashed server-side and never displayed to users or administrators. Brute-force lockout, rate limiting, and session revocation are enforced automatically.
          </p>
        </div>
      </div>
    </div>
  );
};
