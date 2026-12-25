import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  Lock,
  Mail,
  KeyRound,
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  UserPlus,
  ArrowLeft,
  RefreshCw,
  Loader2,
  ClipboardCheck,
  FileWarning,
  Factory,
  BarChart3,
  FileSpreadsheet,
  Briefcase,
  BookOpen,
  FileText,
  CheckSquare,
  LayoutDashboard,
  Layers,
  HelpCircle,
  Info,
  LogIn,
  Globe,
  Shield,
  Zap,
  Check,
  Database,
  Users,
  PieChart,
  Crown,
  User as UserIcon,
} from 'lucide-react';
import heroFactoryImg from '../assets/images/qms_sweater_factory_hero_1797844357163.jpg';
import { AuthSession, FactorySettings, UserAccount } from '../types/audit';
import {
  subscribeToAuthState,
  registerUserAccount,
  loginWithCredentials,
  resendVerificationEmail,
  refreshVerificationAndStatus,
  requestPasswordReset,
  checkUsernameAvailability,
  validateUsernameFormat,
  validatePasswordStrength,
  logoutUser,
} from '../services/authService';
import { PasswordInput } from './PasswordInput';
import { QmsLogoMark } from './QmsLogoMark';
import { QmsJobsView } from './QmsJobsView';
import { QuickAccessModal, QuickAccessTopic } from './QuickAccessModal';
import { AboutDeveloperModal } from './AboutDeveloperModal';
import { APP_NAME } from '../data/defaultSettings';
import { PUBLIC_REGISTRATION_ROLES } from '../services/permissions';

type AuthScreen =
  | 'login'
  | 'register'
  | 'forgot'
  | 'verify-email'
  | 'pending-approval';

interface AuthGateProps {
  children: (props: {
    session: AuthSession;
    onLogout: () => void;
    onSwitchUser: (username: string, pass: string) => Promise<boolean>;
    initialTab?: string | null;
    clearInitialTab: () => void;
  }) => React.ReactNode;
  factorySettings: FactorySettings;
  language: 'EN' | 'BN';
  onChangeLanguage?: (lang: 'EN' | 'BN') => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  children,
  factorySettings,
  language,
  onChangeLanguage,
}) => {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [screen, setScreen] = useState<AuthScreen>('login');
  const [pendingTabAfterLogin, setPendingTabAfterLogin] = useState<string | null>(null);

  // Pending state info
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string>('');
  const [pendingApprovalUser, setPendingApprovalUser] = useState<UserAccount | null>(null);

  // Quick Access & Modal States
  const [quickTopic, setQuickTopic] = useState<QuickAccessTopic | null>(null);
  const [isJobsModalOpen, setIsJobsModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const authCardRef = useRef<HTMLDivElement>(null);
  const identifierInputRef = useRef<HTMLInputElement>(null);

  // Shared form & feedback states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Login fields (strictly empty on mount — no prefilled credentials)
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Register fields (all 8 fields required by spec)
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regFactoryName, setRegFactoryName] = useState('');
  const [regDepartment, setRegDepartment] = useState('');
  const [regDesignation, setRegDesignation] = useState('');
  const [regRequestedRole, setRegRequestedRole] = useState<string>(PUBLIC_REGISTRATION_ROLES[1]);
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [usernameHint, setUsernameHint] = useState('');

  // Forgot Password field
  const [resetEmail, setResetEmail] = useState('');

  const resetMessages = () => {
    setErrorMessage('');
    setSuccessMessage('');
  };

  // Subscribe to Firebase Authentication state for automatic session restoration after page refresh
  useEffect(() => {
    const unsubscribe = subscribeToAuthState((state) => {
      if (state.session) {
        setSession(state.session);
        setPendingVerifyEmail('');
        setPendingApprovalUser(null);
      } else if (state.pendingVerificationEmail) {
        setSession(null);
        setPendingVerifyEmail(state.pendingVerificationEmail);
        setScreen('verify-email');
      } else if (state.pendingApprovalUser) {
        setSession(null);
        setPendingApprovalUser(state.pendingApprovalUser);
        setScreen('pending-approval');
      } else {
        setSession(null);
        setPendingVerifyEmail('');
        setPendingApprovalUser(null);
        if (state.blockedReason) {
          setErrorMessage(state.blockedReason);
        }
      }
      setCheckingSession(state.loading);
    });
    return () => unsubscribe();
  }, []);

  // Resend verification email cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const scrollToAuthCard = (targetScreen: AuthScreen = 'login') => {
    setScreen(targetScreen);
    resetMessages();
    authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => identifierInputRef.current?.focus(), 250);
  };

  const focusSignInForTab = (tab: string, msg: string) => {
    setPendingTabAfterLogin(tab);
    scrollToAuthCard('login');
    setSuccessMessage(msg);
  };

  const handleUsernameBlur = async () => {
    const clean = regUsername.trim().toLowerCase();
    if (!clean) {
      setUsernameStatus('idle');
      setUsernameHint('');
      return;
    }
    const formatErr = validateUsernameFormat(clean);
    if (formatErr) {
      setUsernameStatus('invalid');
      setUsernameHint(formatErr);
      return;
    }
    setUsernameStatus('checking');
    setUsernameHint('');
    const res = await checkUsernameAvailability(clean);
    if (!res.checked) {
      setUsernameStatus('idle');
      setUsernameHint('');
      return;
    }
    if (res.available) {
      setUsernameStatus('available');
      setUsernameHint(language === 'EN' ? 'Username is available.' : 'ইউজারনেমটি ব্যবহারযোগ্য।');
    } else {
      setUsernameStatus('taken');
      setUsernameHint(
        res.error ||
          (language === 'EN'
            ? 'That username is already taken.'
            : 'এই ইউজারনেমটি ইতিমধ্যেই ব্যবহৃত হচ্ছে।')
      );
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!usernameOrEmail.trim() || !password) {
      setErrorMessage(
        language === 'EN'
          ? 'Please enter both your email/username and password.'
          : 'অনুগ্রহ করে ইমেইল/ইউজারনেম এবং পাসওয়ার্ড লিখুন।'
      );
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await loginWithCredentials(usernameOrEmail, password, rememberMe, language);
      if (res.success && res.session) {
        setSession(res.session);
        setPassword('');
      } else if (res.requiresEmailVerification) {
        setPendingVerifyEmail(res.maskedEmail || usernameOrEmail.trim());
        setScreen('verify-email');
        setSuccessMessage(res.message || '');
      } else if (res.approvalPending) {
        setScreen('pending-approval');
        setSuccessMessage(res.message || '');
      } else {
        setErrorMessage(res.error || 'Sign in failed. Please check your credentials.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (!regFullName.trim()) {
      setErrorMessage('Full Name is required.');
      return;
    }
    const uErr = validateUsernameFormat(regUsername);
    if (uErr) {
      setErrorMessage(uErr);
      return;
    }
    if (!regFactoryName.trim()) {
      setErrorMessage('Factory Name is required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(regEmail.trim().toLowerCase())) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    const pErr = validatePasswordStrength(regPassword);
    if (pErr) {
      setErrorMessage(pErr);
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMessage('Password and Confirm Password do not match.');
      return;
    }
    if (usernameStatus === 'taken') {
      setErrorMessage('That username is already taken. Please choose a different username.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await registerUserAccount(
        {
          fullName: regFullName,
          username: regUsername,
          factoryName: regFactoryName,
          department: regDepartment,
          designation: regDesignation,
          requestedRole: regRequestedRole,
          email: regEmail,
          password: regPassword,
        },
        language
      );
      if (res.success && res.requiresEmailVerification) {
        setPendingVerifyEmail(res.maskedEmail || regEmail.trim().toLowerCase());
        setResendCooldown(60);
        setScreen('verify-email');
        setSuccessMessage(
          res.message ||
            'Registration successful! Check your email inbox for the verification link.'
        );
        setRegPassword('');
        setRegConfirmPassword('');
      } else {
        setErrorMessage(res.error || 'Could not complete registration.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!resetEmail.trim()) {
      setErrorMessage('Please enter your registered email address.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await requestPasswordReset(resetEmail, language);
      if (res.success) {
        setSuccessMessage(
          res.message ||
            'If an account matches that email, a password-reset link has been sent.'
        );
      } else {
        setErrorMessage(res.error || 'Could not send password-reset link.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (resendCooldown > 0) return;
    resetMessages();
    setIsSubmitting(true);
    try {
      const res = await resendVerificationEmail(language);
      if (res.success) {
        setResendCooldown(60);
        setSuccessMessage(res.message || 'Verification link sent.');
      } else {
        setErrorMessage(res.error || 'Could not resend verification link.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRefreshStatus = async () => {
    resetMessages();
    setIsSubmitting(true);
    try {
      const res = await refreshVerificationAndStatus(language);
      if (res.success && res.session) {
        setSession(res.session);
      } else if (res.approvalPending) {
        setScreen('pending-approval');
        setSuccessMessage(res.message || 'Email verified! Awaiting Super Admin approval.');
      } else if (res.requiresEmailVerification) {
        setErrorMessage(res.error || 'Email is not verified yet.');
      } else {
        setErrorMessage(res.error || 'Could not refresh status.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logoutUser();
    setSession(null);
    setPendingVerifyEmail('');
    setPendingApprovalUser(null);
    setScreen('login');
    setUsernameOrEmail('');
    setPassword('');
    resetMessages();
  };

  const handleSwitchUser = async (identifier: string, pass: string): Promise<boolean> => {
    const res = await loginWithCredentials(identifier, pass, rememberMe, language);
    if (res.success && res.session) {
      setSession(res.session);
      return true;
    }
    return false;
  };

  // Password requirement checklist state
  const passChecks = {
    length: regPassword.length >= 8,
    upper: /[A-Z]/.test(regPassword),
    lower: /[a-z]/.test(regPassword),
    number: /[0-9]/.test(regPassword),
    special: /[^A-Za-z0-9]/.test(regPassword),
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-[#04102d] text-white flex flex-col items-center justify-center p-6 space-y-4">
        <QmsLogoMark size={64} />
        <div className="text-center space-y-1.5">
          <h1 className="text-lg font-extrabold tracking-tight">{APP_NAME}</h1>
          <p className="text-xs text-blue-200 flex items-center justify-center space-x-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
            <span>
              {language === 'EN'
                ? 'Restoring secure Firebase session...'
                : 'নিরাপদ সেশন পুনরুদ্ধার হচ্ছে...'}
            </span>
          </p>
        </div>
      </div>
    );
  }

  // Protected workspace: ONLY accessible when Firebase Auth verified + Firestore Active & Approved
  if (session) {
    return (
      <>
        {children({
          session,
          onLogout: handleLogout,
          onSwitchUser: handleSwitchUser,
          initialTab: pendingTabAfterLogin,
          clearInitialTab: () => setPendingTabAfterLogin(null),
        })}
      </>
    );
  }

  const featureHighlights = [
    { title: language === 'EN' ? 'Audit Management' : 'অডিট ম্যানেজমেন্ট', icon: ClipboardCheck, color: 'text-sky-300' },
    { title: language === 'EN' ? 'Findings & CAPA' : 'ফাইন্ডিংস ও CAPA', icon: FileWarning, color: 'text-amber-300' },
    { title: language === 'EN' ? 'Factory Compliance' : 'ফ্যাক্টরি কমপ্লায়েন্স', icon: Factory, color: 'text-blue-200' },
    { title: language === 'EN' ? 'Reports & Analytics' : 'রিপোর্ট ও অ্যানালিটিক্স', icon: BarChart3, color: 'text-emerald-300' },
    { title: language === 'EN' ? 'Excel & PDF Export' : 'এক্সেল ও পিডিএফ', icon: FileSpreadsheet, color: 'text-teal-300' },
  ];

  const trustHighlights = [
    { label: language === 'EN' ? 'Role-Based Access' : 'রোল-ভিত্তিক অ্যাক্সেস', icon: Users },
    { label: language === 'EN' ? 'Multi-Factory Support' : 'মাল্টি-ফ্যাক্টরি সাপোর্ট', icon: Factory },
    { label: language === 'EN' ? 'Secure & Reliable' : 'নিরাপদ ও নির্ভরযোগ্য', icon: Shield },
    { label: language === 'EN' ? 'Real-Time Data' : 'রিয়েল-টাইম ডেটা', icon: Database },
  ];

  const quickAccessItems = [
    {
      id: 'super-admin',
      title: 'Super Admin Panel',
      desc: 'Users, roles & approvals',
      icon: Crown,
      iconBg: 'bg-amber-100',
      iconColor: 'text-amber-600',
      onClick: () => focusSignInForTab('super-admin', 'Sign in as Super Admin to open the Control Panel.'),
    },
    {
      id: 'qms-jobs',
      title: 'QMS Jobs',
      desc: 'Live career circulars',
      badge: 'New',
      icon: Briefcase,
      iconBg: 'bg-blue-100',
      iconColor: 'text-blue-600',
      onClick: () => setIsJobsModalOpen(true),
    },
    {
      id: 'factory-profile',
      title: 'Factory Profile',
      desc: 'Branding & details',
      icon: Building2,
      iconBg: 'bg-amber-50',
      iconColor: 'text-amber-700',
      onClick: () => focusSignInForTab('settings', 'Sign in to manage your factory profile.'),
    },
    {
      id: 'iso-guideline',
      title: 'ISO 9001 Guideline',
      desc: 'Clause matrix guide',
      icon: BookOpen,
      iconBg: 'bg-indigo-100',
      iconColor: 'text-indigo-600',
      onClick: () => setQuickTopic('iso-guideline'),
    },
    {
      id: 'qms-manual',
      title: 'QMS Manual',
      desc: 'Standard procedures',
      icon: FileText,
      iconBg: 'bg-teal-100',
      iconColor: 'text-teal-600',
      onClick: () => setQuickTopic('qms-manual'),
    },
    {
      id: 'compliance-checklist',
      title: 'Compliance Checklist',
      desc: 'Buyer requirements',
      icon: CheckSquare,
      iconBg: 'bg-emerald-100',
      iconColor: 'text-emerald-600',
      onClick: () => setQuickTopic('compliance-checklist'),
    },
    {
      id: 'audit-dashboard',
      title: 'Audit Dashboard',
      desc: 'KPIs & scores',
      icon: LayoutDashboard,
      iconBg: 'bg-sky-100',
      iconColor: 'text-sky-600',
      onClick: () => focusSignInForTab('dashboard', 'Sign in to open the Audit Dashboard.'),
    },
    {
      id: 'standard-templates',
      title: 'Standard Templates',
      desc: 'Excel & PDF formats',
      icon: Layers,
      iconBg: 'bg-orange-100',
      iconColor: 'text-orange-600',
      onClick: () => setQuickTopic('standard-templates'),
    },
    {
      id: 'help-support',
      title: 'Help & Support',
      desc: 'User guidance',
      icon: HelpCircle,
      iconBg: 'bg-blue-100',
      iconColor: 'text-blue-700',
      onClick: () => setQuickTopic('help-support'),
    },
    {
      id: 'about-app',
      title: 'About Application',
      desc: 'Developer & version',
      icon: Info,
      iconBg: 'bg-emerald-100',
      iconColor: 'text-emerald-700',
      onClick: () => setIsAboutModalOpen(true),
    },
  ];

  return (
    <div
      className="min-h-screen text-white relative overflow-x-hidden"
      style={{
        background:
          'radial-gradient(circle at 12% 10%, rgba(29,99,255,0.34), transparent 36%), radial-gradient(circle at 86% 18%, rgba(20,76,204,0.3), transparent 34%), linear-gradient(135deg, #030d26 0%, #071e52 46%, #041233 100%)',
      }}
    >
      {/* Subtle architectural background glow lines */}
      <div
        className="pointer-events-none fixed inset-0 opacity-20"
        aria-hidden="true"
        style={{
          backgroundImage:
            'linear-gradient(125deg, transparent 0%, rgba(255,255,255,0.06) 28%, transparent 28.5%, transparent 62%, rgba(245,184,46,0.08) 62.5%, transparent 63%)',
        }}
      />

      <div className="relative z-10 max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 flex flex-col gap-5">
        {/* TOP BRAND BAR */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center space-x-3.5 min-w-0">
            <QmsLogoMark size={54} className="shrink-0 drop-shadow-[0_6px_14px_rgba(245,184,46,0.35)]" />
            <div className="min-w-0 border-l border-white/25 pl-3.5">
              <div className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight text-white truncate">
                <span className="text-white">Total </span>
                <span className="text-amber-300">QMS</span>
                <span className="text-white"> Audit Management</span>
              </div>
              <p className="text-xs text-blue-100/90 font-medium tracking-wide truncate">
                {language === 'EN'
                  ? 'Quality Management & Compliance System'
                  : 'কোয়ালিটি ম্যানেজমেন্ট ও কমপ্লায়েন্স সিস্টেম'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {onChangeLanguage && (
              <button
                type="button"
                onClick={() => onChangeLanguage(language === 'EN' ? 'BN' : 'EN')}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white flex items-center space-x-1.5 transition-colors whitespace-nowrap min-h-[36px]"
              >
                <Globe className="w-3.5 h-3.5 text-amber-300" />
                <span>{language === 'EN' ? 'বাংলা' : 'EN'}</span>
              </button>
            )}
            <div className="hidden sm:flex items-center space-x-2 px-4 py-2 rounded-full bg-white/10 border border-white/25 backdrop-blur-xs text-xs font-bold text-white whitespace-nowrap">
              <ShieldCheck className="w-4 h-4 text-amber-300 shrink-0" />
              <span>ISO 9001:2015 Certified System</span>
            </div>
          </div>
        </header>

        {/* TWO-COLUMN BALANCED MAIN SPLIT */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-7 items-stretch">
          {/* LEFT COLUMN: BRANDING, HERO FACTORY VISUAL, FEATURE HIGHLIGHTS */}
          <div className="lg:col-span-7 flex flex-col justify-between gap-4 min-w-0">
            <div className="space-y-2.5">
              <h1
                className="font-extrabold tracking-tight leading-[1.08]"
                style={{ fontSize: 'clamp(1.95rem, 3.6vw, 3.15rem)', textWrap: 'balance' }}
              >
                <span className="text-white block">
                  {language === 'EN' ? 'Smart Quality Audit &' : 'স্মার্ট কোয়ালিটি অডিট ও'}
                </span>
                <span
                  className="block bg-clip-text text-transparent"
                  style={{
                    backgroundImage: 'linear-gradient(90deg, #ffe58f 0%, #f5b82e 55%, #f59e0b 100%)',
                  }}
                >
                  {language === 'EN' ? 'Compliance Management' : 'কমপ্লায়েন্স ম্যানেজমেন্ট'}
                </span>
              </h1>
              <p className="text-sm sm:text-base text-blue-100/90 max-w-xl leading-relaxed font-medium">
                {language === 'EN'
                  ? 'A centralized platform to manage audits, findings, corrective actions, reports, and factory compliance efficiently.'
                  : 'অডিট, ফাইন্ডিংস, সংশোধনমূলক ব্যবস্থা, রিপোর্ট এবং ফ্যাক্টরি কমপ্লায়েন্স দক্ষতার সাথে পরিচালনার একটি কেন্দ্রীয় প্ল্যাটফর্ম।'}
              </p>
            </div>

            {/* SWEATER & GARMENT FACTORY VISUAL + AUDIT CLIPBOARD + GOLD ISO SEAL */}
            <div className="relative rounded-2xl overflow-hidden border border-white/20 shadow-[0_20px_50px_rgba(3,10,30,0.55)] min-h-[250px] sm:min-h-[295px] flex-1 bg-gradient-to-br from-[#061844] via-[#0c2d73] to-[#1342ab]">
              {!heroImgFailed ? (
                <img
                  src={heroFactoryImg}
                  alt="Modern sweater and garment manufacturing factory floor with stacked navy knit sweaters and quality inspection stations"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover object-center"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center opacity-20">
                  <Factory className="w-28 h-28 text-blue-200" />
                </div>
              )}

              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(4,16,45,0.62) 0%, rgba(7,26,68,0.28) 52%, rgba(4,16,45,0.58) 100%), linear-gradient(0deg, rgba(4,16,45,0.72) 0%, rgba(4,16,45,0.08) 55%, rgba(4,16,45,0.25) 100%)',
                }}
              />

              <div className="relative z-10 h-full min-h-[250px] sm:min-h-[295px] p-4 sm:p-6 flex items-end sm:items-center justify-center sm:justify-end gap-4 sm:gap-6">
                <div className="relative bg-white/97 text-slate-900 rounded-2xl shadow-[0_18px_40px_rgba(3,10,30,0.45)] border-2 border-blue-200 w-[190px] sm:w-[220px] p-3.5 sm:p-4 -rotate-3 transition-transform duration-200 hover:rotate-0">
                  <div className="w-12 h-3 rounded-full bg-gradient-to-r from-[#0d358a] to-[#1d63ff] mx-auto -mt-5 mb-2 border-2 border-white shadow-sm" />
                  <div className="text-center font-extrabold text-[#0b2a6e] text-base sm:text-lg tracking-wide border-b border-slate-200 pb-1.5 mb-2.5">
                    AUDIT
                  </div>
                  <ul className="space-y-1.5 text-[11px] sm:text-xs font-bold text-slate-800">
                    {['Quality Control', 'Compliance', 'Audit Findings', 'Corrective Action'].map((item) => (
                      <li key={item} className="flex items-center space-x-2">
                        <span className="w-4 h-4 rounded bg-emerald-50 border border-emerald-500 flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3 text-emerald-600 stroke-[3]" />
                        </span>
                        <span className="whitespace-nowrap">{item}</span>
                      </li>
                    ))}
                  </ul>
                  <div
                    className="hidden sm:flex absolute -bottom-3 -right-5 w-14 h-14 rounded-full bg-gradient-to-br from-sky-50 to-white border-[4px] border-[#1554e6] shadow-xl items-center justify-center"
                    aria-hidden="true"
                  >
                    <CheckCircle2 className="w-8 h-8 text-emerald-500" />
                  </div>
                </div>

                <div className="shrink-0 flex flex-col items-center">
                  <div
                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-full p-1.5 shadow-[0_14px_30px_rgba(245,184,46,0.42)] flex items-center justify-center"
                    style={{
                      background:
                        'radial-gradient(circle at 30% 25%, #fff2b2 0%, #f5b82e 48%, #b97a06 100%)',
                    }}
                  >
                    <div className="w-full h-full rounded-full bg-gradient-to-b from-[#081c4a] to-[#040f29] border-2 border-amber-300/80 flex flex-col items-center justify-center text-center px-1.5">
                      <span className="text-amber-300 font-extrabold text-base sm:text-lg leading-none">
                        ISO
                      </span>
                      <span className="text-white font-extrabold text-[11px] sm:text-xs tabular-nums mt-0.5 leading-tight">
                        9001:2015
                      </span>
                      <span className="text-amber-200 font-bold text-[8px] sm:text-[9px] tracking-wider uppercase mt-0.5">
                        Compliant
                      </span>
                      <Check className="w-3.5 h-3.5 text-amber-300 mt-0.5 stroke-[3]" />
                    </div>
                  </div>
                  <div className="flex items-start -mt-2 gap-1" aria-hidden="true">
                    <div className="w-4 h-6 bg-gradient-to-b from-amber-500 to-amber-700 -skew-x-12 rounded-b-xs" />
                    <div className="w-4 h-6 bg-gradient-to-b from-amber-400 to-amber-700 skew-x-12 rounded-b-xs" />
                  </div>
                </div>
              </div>
            </div>

            {/* 5 FEATURE HIGHLIGHT CARDS */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
              {featureHighlights.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="rounded-xl border border-white/20 bg-white/[0.08] backdrop-blur-xs px-3 py-3 text-center flex flex-col items-center justify-center gap-1.5 transition-colors hover:bg-white/[0.14]"
                  >
                    <Icon className={`w-6 h-6 ${feat.color}`} />
                    <span className="text-[11px] font-bold text-white leading-snug">
                      {feat.title}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* 4 CORE PLATFORM PILLARS */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 pt-0.5 text-xs text-blue-100/90 font-semibold">
              {trustHighlights.map((item) => {
                const Icon = item.icon;
                return (
                  <span key={item.label} className="inline-flex items-center space-x-1.5 whitespace-nowrap">
                    <Icon className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                );
              })}
            </div>
          </div>

          {/* RIGHT COLUMN: PREMIUM WHITE FIREBASE AUTH CARD */}
          <div ref={authCardRef} className="lg:col-span-5 flex flex-col justify-center min-w-0">
            <div className="bg-white text-slate-900 rounded-[26px] shadow-[0_24px_65px_rgba(2,10,32,0.58)] border border-white/80 overflow-hidden w-full max-w-[490px] mx-auto lg:ml-auto lg:mr-0">
              {/* Branded Deep Navy Header */}
              <div
                className="px-6 pt-6 pb-5 text-white text-center relative overflow-hidden"
                style={{
                  background:
                    'radial-gradient(circle at 50% 18%, rgba(29,99,255,0.6), transparent 60%), linear-gradient(180deg, #061b4d 0%, #0a2a72 100%)',
                }}
              >
                <div className="flex justify-center mb-2.5">
                  <QmsLogoMark size={64} className="drop-shadow-[0_6px_16px_rgba(245,184,46,0.4)]" />
                </div>
                <h2 className="text-xl sm:text-[22px] font-extrabold tracking-tight text-white">
                  {APP_NAME}
                </h2>
                <p className="text-xs text-blue-100/90 mt-1 font-medium">
                  {language === 'EN'
                    ? 'Enterprise Quality Management & Compliance Portal'
                    : 'এন্টারপ্রাইজ কোয়ালিটি ম্যানেজমেন্ট ও কমপ্লায়েন্স পোর্টাল'}
                </p>
              </div>

              {/* Clean 2-Tab Navigation: Sign In | Register */}
              {(screen === 'login' || screen === 'register') && (
                <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50/70 text-sm font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setScreen('login');
                      resetMessages();
                    }}
                    className={`py-3.5 px-4 transition-colors border-b-[3px] whitespace-nowrap cursor-pointer ${
                      screen === 'login'
                        ? 'border-[#1554e6] text-[#1554e6] bg-white'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {language === 'EN' ? 'Sign In' : 'লগইন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScreen('register');
                      resetMessages();
                    }}
                    className={`py-3.5 px-4 transition-colors border-b-[3px] whitespace-nowrap cursor-pointer ${
                      screen === 'register'
                        ? 'border-[#1554e6] text-[#1554e6] bg-white'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {language === 'EN' ? 'Register' : 'নিবন্ধন'}
                  </button>
                </div>
              )}

              {/* Card Body */}
              <div className="p-5 sm:p-6 space-y-4">
                {errorMessage && (
                  <div
                    role="alert"
                    className="p-3 bg-red-50 border border-red-200 text-red-900 text-xs rounded-xl flex items-start space-x-2"
                  >
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span className="leading-snug">{errorMessage}</span>
                  </div>
                )}

                {successMessage && (
                  <div
                    role="status"
                    className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-xl flex items-start space-x-2"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span className="leading-snug">{successMessage}</span>
                  </div>
                )}

                {/* LOGIN FORM */}
                {screen === 'login' && (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-700 mb-1.5 flex items-center space-x-1.5">
                        <UserIcon className="w-3.5 h-3.5 text-[#0b2a6e]" />
                        <span>{language === 'EN' ? 'Email or Username' : 'ইমেইল বা ইউজারনেম'} *</span>
                      </label>
                      <div className="relative">
                        <input
                          ref={identifierInputRef}
                          type="text"
                          required
                          autoComplete="username"
                          value={usernameOrEmail}
                          onChange={(e) => setUsernameOrEmail(e.target.value)}
                          placeholder={language === 'EN' ? 'Enter email address or username' : 'ইমেইল অথবা ইউজারনেম লিখুন'}
                          className="w-full px-3.5 py-2.5 pr-10 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none transition-all"
                        />
                        <Mail className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-700 flex items-center space-x-1.5">
                          <Lock className="w-3.5 h-3.5 text-[#0b2a6e]" />
                          <span>{language === 'EN' ? 'Password' : 'পাসওয়ার্ড'} *</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setResetEmail(usernameOrEmail.includes('@') ? usernameOrEmail.trim() : '');
                            setScreen('forgot');
                            resetMessages();
                          }}
                          className="text-xs font-bold text-[#1554e6] hover:text-blue-800 cursor-pointer"
                        >
                          {language === 'EN' ? 'Forgot password?' : 'পাসওয়ার্ড ভুলে গেছেন?'}
                        </button>
                      </div>
                      <PasswordInput
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={language === 'EN' ? 'Enter your password' : 'আপনার পাসওয়ার্ড লিখুন'}
                        className="px-3.5 py-2.5 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 focus:outline-none transition-all"
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <label className="inline-flex items-center space-x-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-[#1554e6] focus:ring-blue-500"
                        />
                        <span>{language === 'EN' ? 'Remember me' : 'আমাকে মনে রাখুন'}</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setScreen('register');
                          resetMessages();
                        }}
                        className="text-xs font-bold text-slate-600 hover:text-[#1554e6] cursor-pointer"
                      >
                        {language === 'EN' ? 'Create account' : 'নতুন অ্যাকাউন্ট'}
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#1251e2] to-[#1e6af7] hover:from-[#0f45c7] hover:to-[#1554e6] disabled:opacity-60 text-white font-extrabold text-sm shadow-[0_8px_20px_rgba(21,84,230,0.35)] transition-all flex items-center justify-center space-x-2 min-h-[46px] cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{language === 'EN' ? 'Signing in...' : 'লগইন হচ্ছে...'}</span>
                        </>
                      ) : (
                        <>
                          <LogIn className="w-4 h-4" />
                          <span>{language === 'EN' ? 'Sign In' : 'লগইন করুন'}</span>
                        </>
                      )}
                    </button>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-center gap-4 text-[11px] font-bold text-slate-600">
                      <span className="inline-flex items-center space-x-1">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Firebase Auth Secured</span>
                      </span>
                      <span className="h-3 w-px bg-slate-300" />
                      <span className="inline-flex items-center space-x-1">
                        <Lock className="w-3.5 h-3.5 text-[#0b2a6e]" />
                        <span>Role-Based Access</span>
                      </span>
                    </div>
                  </form>
                )}

                {/* REGISTRATION FORM (All 8 Required Fields) */}
                {screen === 'register' && (
                  <form onSubmit={handleRegister} className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {language === 'EN' ? 'Full Name' : 'পূর্ণ নাম'} *
                      </label>
                      <input
                        type="text"
                        required
                        value={regFullName}
                        onChange={(e) => setRegFullName(e.target.value)}
                        placeholder="Enter full name"
                        className="w-full px-3.5 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Username' : 'ইউজারনেম'} *
                        </label>
                        <input
                          type="text"
                          required
                          autoComplete="off"
                          value={regUsername}
                          onChange={(e) => {
                            setRegUsername(e.target.value.toLowerCase());
                            if (usernameStatus !== 'idle') {
                              setUsernameStatus('idle');
                              setUsernameHint('');
                            }
                          }}
                          onBlur={handleUsernameBlur}
                          placeholder="e.g. rahim.qms"
                          className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                        {usernameStatus === 'checking' && (
                          <p className="text-[10px] text-slate-500 mt-0.5 flex items-center space-x-1">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Checking availability...</span>
                          </p>
                        )}
                        {usernameHint && usernameStatus !== 'checking' && (
                          <p
                            className={`text-[10px] mt-0.5 font-semibold ${
                              usernameStatus === 'available' ? 'text-emerald-600' : 'text-red-600'
                            }`}
                          >
                            {usernameHint}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Factory Name' : 'ফ্যাক্টরির নাম'} *
                        </label>
                        <input
                          type="text"
                          required
                          value={regFactoryName}
                          onChange={(e) => setRegFactoryName(e.target.value)}
                          placeholder="Enter factory name"
                          className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Department' : 'বিভাগ'}
                        </label>
                        <input
                          type="text"
                          value={regDepartment}
                          onChange={(e) => setRegDepartment(e.target.value)}
                          placeholder="e.g. Quality Assurance"
                          className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Designation' : 'পদবী'}
                        </label>
                        <input
                          type="text"
                          value={regDesignation}
                          onChange={(e) => setRegDesignation(e.target.value)}
                          placeholder="e.g. QMS Executive"
                          className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Email Address' : 'ইমেইল ঠিকানা'} *
                        </label>
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="name@factory.com"
                          className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Requested Role' : 'কাঙ্ক্ষিত রোল'}
                        </label>
                        <select
                          value={regRequestedRole}
                          onChange={(e) => setRegRequestedRole(e.target.value)}
                          className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        >
                          {PUBLIC_REGISTRATION_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Password' : 'পাসওয়ার্ড'} *
                        </label>
                        <PasswordInput
                          required
                          autoComplete="new-password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          placeholder="Min 8 chars, strong"
                          className="px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Confirm Password' : 'পাসওয়ার্ড নিশ্চিত'} *
                        </label>
                        <PasswordInput
                          required
                          autoComplete="new-password"
                          value={regConfirmPassword}
                          onChange={(e) => setRegConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    {regPassword.length > 0 && (
                      <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-2 gap-1 text-[10px] font-semibold">
                        {[
                          { ok: passChecks.length, label: '8+ characters' },
                          { ok: passChecks.upper, label: 'Uppercase letter' },
                          { ok: passChecks.lower, label: 'Lowercase letter' },
                          { ok: passChecks.number, label: 'Number (0-9)' },
                          { ok: passChecks.special, label: 'Special symbol (!@#)' },
                        ].map((item) => (
                          <span
                            key={item.label}
                            className={`flex items-center space-x-1 ${
                              item.ok ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span>{item.label}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="text-[11px] text-slate-500 leading-snug">
                      {language === 'EN'
                        ? 'After registration, you will receive a Firebase email verification link. New accounts start as Pending until approved by the Super Admin.'
                        : 'নিবন্ধনের পর আপনার ইমেইলে একটি ভেরিফিকেশন লিংক পাঠানো হবে। সুপার অ্যাডমিনের অনুমোদনের পর অ্যাকাউন্ট সক্রিয় হবে।'}
                    </p>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#1251e2] to-[#1e6af7] hover:from-[#0f45c7] hover:to-[#1554e6] disabled:opacity-60 text-white font-extrabold text-sm shadow-[0_8px_20px_rgba(21,84,230,0.35)] transition-all flex items-center justify-center space-x-2 min-h-[44px] cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{language === 'EN' ? 'Creating account...' : 'অ্যাকাউন্ট তৈরি হচ্ছে...'}</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-4 h-4" />
                          <span>{language === 'EN' ? 'Create Account' : 'অ্যাকাউন্ট তৈরি করুন'}</span>
                        </>
                      )}
                    </button>
                  </form>
                )}

                {/* FORGOT PASSWORD */}
                {screen === 'forgot' && (
                  <form onSubmit={handleForgotPassword} className="space-y-4">
                    <div className="text-center space-y-1">
                      <div className="w-11 h-11 rounded-full bg-blue-50 text-[#1554e6] flex items-center justify-center mx-auto">
                        <KeyRound className="w-5 h-5" />
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        {language === 'EN' ? 'Reset Your Password' : 'পাসওয়ার্ড রিসেট করুন'}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {language === 'EN'
                          ? 'Enter your registered email address and Firebase will send a secure password-reset link.'
                          : 'আপনার নিবন্ধিত ইমেইল লিখুন। Firebase একটি নিরাপদ রিসেট লিংক পাঠাবে।'}
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {language === 'EN' ? 'Email Address' : 'ইমেইল ঠিকানা'} *
                      </label>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="name@factory.com"
                        className="w-full px-3.5 py-2.5 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#1251e2] to-[#1e6af7] text-white font-extrabold text-sm flex items-center justify-center space-x-2 min-h-[44px] disabled:opacity-60 cursor-pointer"
                    >
                      {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                      <span>{language === 'EN' ? 'Send Reset Link' : 'রিসেট লিংক পাঠান'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setScreen('login');
                        resetMessages();
                      }}
                      className="w-full py-2 text-xs font-bold text-slate-600 hover:text-slate-900 flex items-center justify-center space-x-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>{language === 'EN' ? 'Back to Sign In' : 'লগইনে ফিরে যান'}</span>
                    </button>
                  </form>
                )}

                {/* EMAIL VERIFICATION REQUIRED */}
                {screen === 'verify-email' && (
                  <div className="space-y-4 text-center">
                    <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                      <Mail className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-base font-extrabold text-slate-900">
                        {language === 'EN' ? 'Verify Your Email Address' : 'আপনার ইমেইল ভেরিফাই করুন'}
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {language === 'EN'
                          ? 'We sent a verification link to:'
                          : 'আমরা একটি ভেরিফিকেশন লিংক পাঠিয়েছি:'}
                        <br />
                        <strong className="text-slate-900">{pendingVerifyEmail || 'your email'}</strong>
                      </p>
                    </div>
                    <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3 text-left leading-relaxed">
                      {language === 'EN'
                        ? 'Open the link in your inbox (check Spam/Junk too). Once verified, click "I Have Verified — Check Status" below.'
                        : 'আপনার ইনবক্স বা স্প্যাম ফোল্ডার থেকে ভেরিফিকেশন লিংকে ক্লিক করুন। এরপর নিচের বাটনে ক্লিক করে স্ট্যাটাস যাচাই করুন।'}
                    </p>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={handleRefreshStatus}
                      className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#1251e2] to-[#1e6af7] text-white font-extrabold text-sm flex items-center justify-center space-x-2 min-h-[44px] disabled:opacity-60 cursor-pointer"
                    >
                      {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                      <span>
                        {language === 'EN' ? 'I Have Verified — Check Status' : 'ভেরিফাই করেছি — স্ট্যাটাস দেখুন'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting || resendCooldown > 0}
                      onClick={handleResendVerification}
                      className="w-full py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 font-bold text-xs flex items-center justify-center space-x-2 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>
                        {resendCooldown > 0
                          ? `Resend in ${resendCooldown}s`
                          : language === 'EN'
                            ? 'Resend Verification Email'
                            : 'আবার ভেরিফিকেশন ইমেইল পাঠান'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full py-1.5 text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      {language === 'EN' ? 'Sign Out & Return to Login' : 'সাইন আউট ও লগইনে ফিরুন'}
                    </button>
                  </div>
                )}

                {/* PENDING SUPER ADMIN APPROVAL */}
                {screen === 'pending-approval' && (
                  <div className="space-y-4 text-center">
                    <div className="w-12 h-12 rounded-full bg-blue-50 text-[#1554e6] flex items-center justify-center mx-auto">
                      <Clock className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-base font-extrabold text-slate-900">
                        {language === 'EN' ? 'Pending Administrator Approval' : 'অ্যাডমিন অনুমোদনের অপেক্ষায়'}
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {language === 'EN'
                          ? 'Your email address is verified! Your account must be approved by the Super Admin before accessing the QMS workspace.'
                          : 'আপনার ইমেইল ভেরিফাই হয়েছে! ওয়ার্কস্পেসে প্রবেশের আগে সুপার অ্যাডমিনের অনুমোদন প্রয়োজন।'}
                      </p>
                    </div>
                    {pendingApprovalUser && (
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-left text-xs space-y-1">
                        <div>
                          <span className="text-slate-500">Name: </span>
                          <strong className="text-slate-900">{pendingApprovalUser.fullName}</strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Factory: </span>
                          <strong className="text-slate-900">{pendingApprovalUser.requestedFactoryName}</strong>
                        </div>
                        <div>
                          <span className="text-slate-500">Requested Role: </span>
                          <strong className="text-slate-900">{pendingApprovalUser.role}</strong>
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={handleRefreshStatus}
                      className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#1251e2] to-[#1e6af7] text-white font-extrabold text-sm flex items-center justify-center space-x-2 min-h-[44px] disabled:opacity-60 cursor-pointer"
                    >
                      {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                      <span>{language === 'EN' ? 'Refresh Approval Status' : 'অনুমোদনের অবস্থা দেখুন'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full py-1.5 text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      {language === 'EN' ? 'Sign Out' : 'সাইন আউট'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* QUICK ACCESS DOCK */}
        <section className="rounded-3xl bg-gradient-to-b from-[#d9e8ff] to-[#eef5ff] border border-white/80 shadow-[0_18px_45px_rgba(2,10,32,0.4)] p-4 sm:p-5 space-y-3.5 text-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center space-x-2 px-4 py-1.5 rounded-full bg-gradient-to-r from-[#1251e2] to-[#1e6af7] text-white text-sm font-extrabold shadow-sm">
              <Zap className="w-4 h-4 text-amber-300 fill-amber-300" />
              <span>{language === 'EN' ? 'Quick Access' : 'দ্রুত অ্যাক্সেস'}</span>
            </div>
            <p className="text-xs font-semibold text-[#0b2a6e]/80 hidden sm:block">
              Explore ISO 9001 guidelines, checklists, templates, and live QMS career circulars
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {quickAccessItems.map((item) => {
              const Icon = item.icon;
              const isJobs = item.id === 'qms-jobs';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className={`relative group text-left rounded-2xl p-3 border transition-all duration-150 flex items-center gap-2.5 min-h-[64px] cursor-pointer ${
                    isJobs
                      ? 'bg-gradient-to-br from-[#fffdf4] to-[#e9f2ff] border-amber-400/80 shadow-sm hover:shadow-md hover:border-blue-500'
                      : 'bg-white/95 hover:bg-white border-slate-200/90 hover:border-blue-400 shadow-xs hover:shadow-sm'
                  }`}
                >
                  {item.badge && (
                    <span className="absolute -top-2 right-2.5 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-extrabold uppercase tracking-wide shadow-xs">
                      {item.badge}
                    </span>
                  )}
                  <div className={`w-10 h-10 rounded-xl ${item.iconBg} flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform`}>
                    <Icon className={`w-5 h-5 ${item.iconColor}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-[#071c4a] leading-tight truncate">
                      {item.title}
                    </div>
                    <div className="text-[10px] font-medium text-slate-500 leading-snug truncate mt-0.5">
                      {item.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* BOTTOM NAVIGATION & TRUST BAR */}
        <nav
          aria-label="Portal shortcuts"
          className="rounded-2xl bg-gradient-to-r from-[#072663] via-[#0c3c94] to-[#072663] border border-white/20 px-3 py-2 flex flex-wrap items-center justify-between gap-1.5 shadow-lg"
        >
          {[
            { label: 'Dashboard', icon: LayoutDashboard, onClick: () => focusSignInForTab('dashboard', 'Sign in to open the Audit Dashboard.') },
            { label: 'Audit', icon: ClipboardCheck, onClick: () => focusSignInForTab('audit', 'Sign in to conduct or review an audit.') },
            { label: 'CAPA', icon: AlertCircle, onClick: () => focusSignInForTab('capa', 'Sign in to manage CAPA findings.') },
            { label: 'Checklists', icon: CheckSquare, onClick: () => setQuickTopic('compliance-checklist') },
            { label: 'Reports', icon: PieChart, onClick: () => setQuickTopic('standard-templates') },
            { label: 'QMS Jobs', icon: Briefcase, onClick: () => setIsJobsModalOpen(true) },
          ].map((nav, i) => {
            const Icon = nav.icon;
            return (
              <button
                key={nav.label}
                type="button"
                onClick={nav.onClick}
                className={`flex-1 min-w-[96px] flex items-center justify-center space-x-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  i === 0
                    ? 'bg-gradient-to-r from-[#1554e6] to-[#1e6af7] text-white shadow-sm'
                    : 'text-blue-100 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{nav.label}</span>
              </button>
            );
          })}
        </nav>

        <footer className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-blue-100/80 px-1 pt-0.5">
          <span>
            <strong className="text-white">{APP_NAME}</strong> · Quality Management &amp; Compliance System
          </span>
          <span className="inline-flex items-center space-x-1.5 font-bold text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Trusted &amp; Secure</span>
          </span>
        </footer>
      </div>

      {isJobsModalOpen && (
        <QmsJobsView
          canManageJobs={false}
          isModal
          onClose={() => setIsJobsModalOpen(false)}
          language={language}
        />
      )}

      <QuickAccessModal
        topic={quickTopic}
        onClose={() => setQuickTopic(null)}
        isAuthenticated={false}
        factorySettings={factorySettings}
        onRequestSignIn={(targetTab) =>
          focusSignInForTab(targetTab || 'dashboard', 'Sign in with your account to access this module.')
        }
      />

      <AboutDeveloperModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
      />
    </div>
  );
};
