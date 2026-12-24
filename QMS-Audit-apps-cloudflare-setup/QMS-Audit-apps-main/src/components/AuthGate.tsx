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
  ShieldAlert,
  UserPlus,
  ArrowLeft,
  RefreshCw,
  Loader2,
  ClipboardCheck,
  FileWarning,
  Factory,
  BarChart3,
  FileSpreadsheet,
  Crown,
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
} from 'lucide-react';
import heroFactoryImg from '../assets/images/qms_sweater_factory_hero_1797844357163.jpg';
import { AuthSession, FactorySettings, AccessRole } from '../types/audit';
import {
  checkActiveSession,
  fetchAuthStatus,
  bootstrapInitNewSuperAdmin,
  bootstrapVerifyOtp,
  bootstrapResendOtp,
  bootstrapPromoteExistingUser,
  registerUserAccount,
  loginWithCredentials,
  verifyEmailOtpCode,
  resendEmailOtpCode,
  verifyLoginOtpCode,
  resendLoginOtpCode,
  requestPasswordResetOtp,
  confirmPasswordResetWithOtp,
  verifyShareLink,
  logoutUser,
} from '../services/authService';
import { OtpInput } from './OtpInput';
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
  | 'reset-otp'
  | 'verify-email'
  | 'verify-login'
  | 'bootstrap-admin'
  | 'bootstrap-verify';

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
  const [smtpConfigured, setSmtpConfigured] = useState(true);
  const [bootstrapRequired, setBootstrapRequired] = useState(false);
  const [bootstrapRequiresToken, setBootstrapRequiresToken] = useState(false);
  const [bootstrapMode, setBootstrapMode] = useState<'new' | 'existing'>('new');
  const [pendingTabAfterLogin, setPendingTabAfterLogin] = useState<string | null>(null);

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
  const [lockoutRemaining, setLockoutRemaining] = useState<number | null>(null);

  // Login fields (strictly empty on mount — no prefilled or demo credentials)
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [unverifiedNotice, setUnverifiedNotice] = useState<{
    preAuthToken: string;
    maskedEmail: string;
  } | null>(null);

  // Register fields
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regFactoryName, setRegFactoryName] = useState('');
  const [regDepartment, setRegDepartment] = useState('');
  const [regDesignation, setRegDesignation] = useState('');
  const [regRequestedRole, setRegRequestedRole] = useState<string>(PUBLIC_REGISTRATION_ROLES[1]);
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');

  // Forgot / Reset Password fields
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');

  // Registration Email OTP states
  const [preAuthToken, setPreAuthToken] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpExpiresIn, setOtpExpiresIn] = useState(900);
  const [resendCooldown, setResendCooldown] = useState(0);

  // One-time First Super Admin Bootstrap fields
  const [bootFullName, setBootFullName] = useState('');
  const [bootUsername, setBootUsername] = useState('');
  const [bootEmail, setBootEmail] = useState('');
  const [bootFactoryName, setBootFactoryName] = useState('');
  const [bootPassword, setBootPassword] = useState('');
  const [bootConfirmPassword, setBootConfirmPassword] = useState('');
  const [bootExistingId, setBootExistingId] = useState('');
  const [bootExistingPassword, setBootExistingPassword] = useState('');
  const [bootSetupToken, setBootSetupToken] = useState('');

  // Invite Token Detection
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [inviteRequiresPass, setInviteRequiresPass] = useState(false);
  const [inviteLinkName, setInviteLinkName] = useState('');
  const [invitePasscode, setInvitePasscode] = useState('');
  const [inviteRole, setInviteRole] = useState<AccessRole | null>(null);

  const resetMessages = () => {
    setErrorMessage('');
    setSuccessMessage('');
    setUnverifiedNotice(null);
  };

  // Ensure login fields are strictly empty on initial mount
  useEffect(() => {
    setUsernameOrEmail('');
    setPassword('');
  }, []);

  // Initial session check & auth status + share link detection
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [active, status] = await Promise.all([
          checkActiveSession(),
          fetchAuthStatus(),
        ]);
        if (cancelled) return;
        setSmtpConfigured(status.smtpConfigured);
        setBootstrapRequired(status.bootstrapRequired);
        setBootstrapRequiresToken(status.bootstrapRequiresToken);
        if (active) {
          setSession(active);
          setCheckingSession(false);
          return;
        }
      } catch {
        // Ignore
      }

      const urlParams = new URLSearchParams(window.location.search);
      const token = urlParams.get('invite') || urlParams.get('share');
      if (token && !cancelled) {
        setInviteToken(token);
        await attemptShareLogin(token);
      }
      if (!cancelled) setCheckingSession(false);
    }
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // Countdown timers
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLockoutRemaining((prev) => (prev && prev > 1 ? prev - 1 : null));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
      setOtpExpiresIn((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Prevent browser back button from restoring authenticated view after logout
  useEffect(() => {
    if (!session) {
      window.history.replaceState({ auth: false }, '', window.location.pathname);
    }
    const handlePopState = () => {
      if (!session) {
        window.history.pushState({ auth: false }, '', window.location.pathname);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [session]);

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const focusSignInForTab = (tabId?: string, note?: string) => {
    if (tabId) setPendingTabAfterLogin(tabId);
    setScreen('login');
    resetMessages();
    if (note) {
      setSuccessMessage(note);
    }
    window.setTimeout(() => {
      authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      identifierInputRef.current?.focus();
    }, 80);
  };

  const attemptShareLogin = async (token: string, pass?: string) => {
    setIsSubmitting(true);
    resetMessages();
    try {
      const res = await verifyShareLink(token, pass);
      if (res.success && res.session) {
        setSession(res.session);
        window.history.replaceState({}, '', window.location.pathname);
      } else if (res.requiresPassword) {
        setInviteRequiresPass(true);
        if (res.linkName) setInviteLinkName(res.linkName);
        if (res.assignedRole) setInviteRole(res.assignedRole);
        if (pass) setErrorMessage(res.error || 'Incorrect passcode for this shared access link.');
      } else {
        setErrorMessage(res.error || 'Invalid or expired share invitation.');
      }
    } catch (e: any) {
      setErrorMessage(e.message || 'Verification failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!usernameOrEmail.trim() || !password) {
      setErrorMessage(
        language === 'EN'
          ? 'Please enter both username/email and password.'
          : 'ইউজারনেম/ইমেইল এবং পাসওয়ার্ড লিখুন।'
      );
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await loginWithCredentials(usernameOrEmail, password);
      if (res.success && res.session) {
        setSession(res.session);
        setPassword('');
        setOtpCode('');
        setPreAuthToken('');
        setLockoutRemaining(null);
        return;
      }

      if (typeof res.emailConfigured === 'boolean') {
        setSmtpConfigured(res.emailConfigured);
      } else if (typeof res.smtpConfigured === 'boolean') {
        setSmtpConfigured(res.smtpConfigured);
      }

      if (res.requiresLoginOtp && res.preAuthToken) {
        setPreAuthToken(res.preAuthToken);
        setMaskedEmail(res.maskedEmail || '');
        setPassword('');
        setOtpCode('');
        setOtpExpiresIn(res.expiresInSeconds || 900);
        setResendCooldown(res.otpSent ? 60 : 0);
        setScreen('verify-login');
        setSuccessMessage(
          res.message ||
            (language === 'EN'
              ? 'A 6-digit login verification code has been sent to your email.'
              : 'আপনার ইমেইলে ৬-সংখ্যার লগইন ভেরিফিকেশন কোড পাঠানো হয়েছে।')
        );
        return;
      }

      if (res.requiresEmailVerification && res.preAuthToken) {
        setUnverifiedNotice({
          preAuthToken: res.preAuthToken,
          maskedEmail: res.maskedEmail || '',
        });
        setErrorMessage(
          res.error ||
            (language === 'EN'
              ? 'Your email is not verified yet. Please verify your registration email code first.'
              : 'আপনার ইমেইল এখনো যাচাই করা হয়নি। প্রথমে নিবন্ধনের ইমেইল কোড যাচাই করুন।')
        );
        return;
      }

      if (res.approvalPending) {
        setErrorMessage(
          res.error ||
            (language === 'EN'
              ? 'Your email is verified, and your account is currently Pending Super Admin Approval. You will be able to sign in once approved.'
              : 'আপনার ইমেইল যাচাই হয়েছে এবং আপনার অ্যাকাউন্টটি বর্তমানে সুপার অ্যাডমিনের অনুমোদনের অপেক্ষায় রয়েছে। অনুমোদনের পর আপনি লগইন করতে পারবেন।')
        );
        return;
      }

      setErrorMessage(res.error || 'Authentication failed.');
      if (res.remainingSeconds) {
        setLockoutRemaining(res.remainingSeconds);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenRegistrationVerification = () => {
    if (!unverifiedNotice) return;
    setPreAuthToken(unverifiedNotice.preAuthToken);
    setMaskedEmail(unverifiedNotice.maskedEmail);
    setOtpCode('');
    setOtpExpiresIn(900);
    setResendCooldown(0);
    resetMessages();
    setScreen('verify-email');
    setSuccessMessage(
      language === 'EN'
        ? 'Enter your 6-digit registration code or click Resend Code to get a new one.'
        : 'আপনার ৬-সংখ্যার নিবন্ধন কোডটি লিখুন অথবা নতুন কোডের জন্য পুনরায় পাঠান ক্লিক করুন।'
    );
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (regPassword !== regConfirmPassword) {
      setErrorMessage(
        language === 'EN' ? 'Passwords do not match.' : 'পাসওয়ার্ড দুটি মিলছে না।'
      );
      return;
    }
    if (regPassword.length < 8) {
      setErrorMessage(
        language === 'EN'
          ? 'Password must be at least 8 characters and include letters and numbers.'
          : 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে এবং অক্ষর ও সংখ্যা থাকতে হবে।'
      );
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await registerUserAccount({
        fullName: regFullName,
        username: regUsername,
        email: regEmail,
        factoryName: regFactoryName,
        department: regDepartment,
        designation: regDesignation,
        requestedRole: regRequestedRole,
        password: regPassword,
      });
      if (res.requiresEmailVerification && res.preAuthToken) {
        setPreAuthToken(res.preAuthToken);
        setMaskedEmail(res.maskedEmail || regEmail);
        setOtpCode('');
        setOtpExpiresIn(res.expiresInSeconds || 900);
        setResendCooldown(res.otpSent ? 60 : 0);
        setSmtpConfigured(res.emailConfigured !== false && res.smtpConfigured !== false);
        setScreen('verify-email');
        if (res.otpSent) {
          setSuccessMessage(res.message || 'Verification code sent via EmailJS.');
        } else {
          setErrorMessage(
            res.message ||
              'Account created, but EmailJS is not configured yet (set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY in environment variables).'
          );
        }
      } else {
        setErrorMessage(res.error || 'Could not create account.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (otpCode.length !== 6) {
      setErrorMessage('Please enter the complete 6-digit verification code.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await verifyEmailOtpCode(preAuthToken, otpCode);
      if (res.success && res.session) {
        setSession(res.session);
        setOtpCode('');
        setPreAuthToken('');
      } else if (res.success && res.approvalPending) {
        setOtpCode('');
        setPreAuthToken('');
        setScreen('login');
        setSuccessMessage(
          res.message ||
            (language === 'EN'
              ? 'Email verified successfully! Your registration request is now Pending Super Admin Approval. You will be able to sign in once approved.'
              : 'ইমেইল সফলভাবে যাচাই হয়েছে! আপনার নিবন্ধন অনুরোধটি এখন সুপার অ্যাডমিনের অনুমোদনের অপেক্ষায় রয়েছে। অনুমোদনের পর আপনি লগইন করতে পারবেন।')
        );
      } else {
        setErrorMessage(res.error || 'Invalid or expired verification code.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendEmailOtp = async () => {
    if (resendCooldown > 0) return;
    resetMessages();
    setIsSubmitting(true);
    try {
      const res = await resendEmailOtpCode(preAuthToken);
      if (res.success) {
        setOtpExpiresIn(res.expiresInSeconds || 900);
        setResendCooldown(60);
        setOtpCode('');
        setSuccessMessage(res.message || 'A new verification code has been emailed.');
      } else {
        setErrorMessage(res.error || 'Could not resend verification code.');
        if (res.retryAfterSeconds) setResendCooldown(res.retryAfterSeconds);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (otpCode.length !== 6) {
      setErrorMessage(
        language === 'EN'
          ? 'Please enter the complete 6-digit login verification code.'
          : 'সম্পূর্ণ ৬-সংখ্যার লগইন ভেরিফিকেশন কোডটি লিখুন।'
      );
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await verifyLoginOtpCode(preAuthToken, otpCode);
      if (res.success && res.session) {
        setSession(res.session);
        setOtpCode('');
        setPreAuthToken('');
        setLockoutRemaining(null);
      } else {
        setErrorMessage(res.error || 'Invalid or expired login verification code.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendLoginOtp = async () => {
    if (resendCooldown > 0) return;
    resetMessages();
    setIsSubmitting(true);
    try {
      const res = await resendLoginOtpCode(preAuthToken);
      if (res.success) {
        setOtpExpiresIn(res.expiresInSeconds || 900);
        setResendCooldown(60);
        setOtpCode('');
        setSuccessMessage(res.message || 'A new login verification code has been emailed.');
      } else {
        setErrorMessage(res.error || 'Could not resend login verification code.');
        if (res.retryAfterSeconds) setResendCooldown(res.retryAfterSeconds);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setIsSubmitting(true);
    try {
      const res = await requestPasswordResetOtp(resetEmail);
      if (res.success) {
        if (res.usedFirebaseReset) {
          setScreen('login');
          setSuccessMessage(
            res.message ||
              (language === 'EN'
                ? 'If an account matches that email, a secure password reset link has been sent.'
                : 'এই ইমেইলের সাথে কোনো অ্যাকাউন্ট থাকলে একটি নিরাপদ পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে।')
          );
          return;
        }
        setMaskedEmail(res.maskedEmail || resetEmail);
        setOtpExpiresIn(900);
        setResendCooldown(60);
        setResetOtp('');
        setScreen('reset-otp');
        setSuccessMessage(res.message || 'Check your email for the 6-digit reset code.');
      } else {
        setErrorMessage(res.error || 'Could not request password reset.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (resetOtp.length !== 6) {
      setErrorMessage('Enter the 6-digit verification code sent to your email.');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setErrorMessage('New passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await confirmPasswordResetWithOtp({
        email: resetEmail,
        code: resetOtp,
        newPassword: resetNewPassword,
      });
      if (res.success) {
        setScreen('login');
        setPassword('');
        setResetOtp('');
        setResetNewPassword('');
        setResetConfirmPassword('');
        setSuccessMessage(res.message || 'Password updated. Please sign in.');
      } else {
        setErrorMessage(res.error || 'Failed to reset password.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBootstrapInitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (bootPassword !== bootConfirmPassword) {
      setErrorMessage(language === 'EN' ? 'Passwords do not match.' : 'পাসওয়ার্ড দুটি মিলছে না।');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await bootstrapInitNewSuperAdmin({
        fullName: bootFullName,
        username: bootUsername,
        email: bootEmail,
        factoryName: bootFactoryName,
        password: bootPassword,
        bootstrapToken: bootstrapRequiresToken ? bootSetupToken : undefined,
      });
      if (res.requiresEmailVerification && res.preAuthToken) {
        setPreAuthToken(res.preAuthToken);
        setMaskedEmail(res.maskedEmail || bootEmail);
        setOtpCode('');
        setOtpExpiresIn(res.expiresInSeconds || 900);
        setResendCooldown(res.otpSent ? 60 : 0);
        setBootPassword('');
        setBootConfirmPassword('');
        setScreen('bootstrap-verify');
        setSuccessMessage(
          res.message || 'Verification code sent. Enter the 6-digit code to finish setup.'
        );
      } else {
        setErrorMessage(res.error || 'Could not start initial Super Admin setup.');
        if (res.remainingSeconds) setLockoutRemaining(res.remainingSeconds);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBootstrapVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (otpCode.length !== 6) {
      setErrorMessage('Please enter the complete 6-digit verification code.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await bootstrapVerifyOtp(preAuthToken, otpCode);
      if (res.success && res.session) {
        setBootstrapRequired(false);
        setPreAuthToken('');
        setOtpCode('');
        setBootSetupToken('');
        setSession(res.session);
      } else {
        setErrorMessage(res.error || 'Invalid or expired verification code.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBootstrapResendOtp = async () => {
    if (resendCooldown > 0) return;
    resetMessages();
    setIsSubmitting(true);
    try {
      const res = await bootstrapResendOtp(preAuthToken);
      if (res.success) {
        setOtpExpiresIn(res.expiresInSeconds || 900);
        setResendCooldown(60);
        setOtpCode('');
        setSuccessMessage(res.message || 'A new verification code has been emailed.');
      } else {
        setErrorMessage(res.error || 'Could not resend verification code.');
        if (res.retryAfterSeconds) setResendCooldown(res.retryAfterSeconds);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBootstrapPromoteExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setIsSubmitting(true);
    try {
      const res = await bootstrapPromoteExistingUser({
        usernameOrEmail: bootExistingId,
        password: bootExistingPassword,
        bootstrapToken: bootstrapRequiresToken ? bootSetupToken : undefined,
      });
      if (res.success && res.session) {
        setBootstrapRequired(false);
        setBootExistingPassword('');
        setBootSetupToken('');
        setSession(res.session);
      } else {
        setErrorMessage(res.error || 'Could not promote account.');
        if (res.remainingSeconds) setLockoutRemaining(res.remainingSeconds);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logoutUser();
    setSession(null);
    setUsernameOrEmail('');
    setPassword('');
    setOtpCode('');
    setPreAuthToken('');
    setPendingTabAfterLogin(null);
    setScreen('login');
    resetMessages();
    window.history.replaceState({ auth: false }, '', window.location.pathname);
  };

  const handleSwitchUser = async (usr: string, pass: string) => {
    const res = await loginWithCredentials(usr, pass);
    if (res.success && res.session) {
      setSession(res.session);
      return true;
    }
    return false;
  };

  // Loading state while verifying existing HttpOnly cookie session
  if (checkingSession) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#04102b] via-[#092158] to-[#1245b8] flex items-center justify-center p-6">
        <div className="flex flex-col items-center space-y-3 text-blue-100">
          <QmsLogoMark size={64} />
          <Loader2 className="w-6 h-6 animate-spin text-amber-300" />
          <span className="text-xs font-medium tracking-wide">
            {language === 'EN' ? 'Verifying secure session...' : 'নিরাপদ সেশন যাচাই করা হচ্ছে...'}
          </span>
        </div>
      </div>
    );
  }

  // Authenticated app viewport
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
    {
      icon: ClipboardCheck,
      title: language === 'EN' ? 'Audit Management' : 'অডিট ম্যানেজমেন্ট',
      color: 'text-sky-200',
    },
    {
      icon: FileWarning,
      title: language === 'EN' ? 'Findings & Corrective Actions' : 'ফাইন্ডিংস ও কাপা',
      color: 'text-amber-300',
    },
    {
      icon: Factory,
      title: language === 'EN' ? 'Factory Compliance' : 'ফ্যাক্টরি কমপ্লায়েন্স',
      color: 'text-blue-200',
    },
    {
      icon: BarChart3,
      title: language === 'EN' ? 'Reports & Analytics' : 'রিপোর্ট ও অ্যানালিটিক্স',
      color: 'text-emerald-300',
    },
    {
      icon: FileSpreadsheet,
      title: language === 'EN' ? 'Excel & PDF Export' : 'এক্সেল ও পিডিএফ এক্সপোর্ট',
      color: 'text-emerald-200',
    },
  ];

  const trustHighlights = [
    { icon: Shield, label: language === 'EN' ? 'Role-Based Access' : 'রোল-ভিত্তিক অ্যাক্সেস' },
    { icon: Building2, label: language === 'EN' ? 'Multi-Factory Support' : 'মাল্টি-ফ্যাক্টরি সাপোর্ট' },
    { icon: ShieldCheck, label: language === 'EN' ? 'Secure & Reliable' : 'নিরাপদ ও নির্ভরযোগ্য' },
    { icon: Database, label: language === 'EN' ? 'Real-Time Data' : 'রিয়েল-টাইম ডেটা' },
  ];

  const quickAccessItems: {
    id: string;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    iconColor: string;
    badge?: string;
    onClick: () => void;
  }[] = [
    {
      id: 'super-admin',
      title: language === 'EN' ? 'Super Admin Control Panel' : 'সুপার অ্যাডমিন প্যানেল',
      desc: 'Primary Super Admin controls',
      icon: Crown,
      iconBg: 'bg-amber-100',
      iconColor: 'text-amber-600',
      onClick: () =>
        focusSignInForTab(
          'super-admin',
          'Sign in with the Primary Super Admin account to open the Control Panel.'
        ),
    },
    {
      id: 'qms-jobs',
      title: language === 'EN' ? 'QMS Jobs' : 'কিউএমএস চাকরি',
      desc: 'Career circulars & apply',
      icon: Briefcase,
      iconBg: 'bg-blue-100',
      iconColor: 'text-blue-700',
      badge: 'New',
      onClick: () => setIsJobsModalOpen(true),
    },
    {
      id: 'factory-profile',
      title: language === 'EN' ? 'Factory Profile' : 'ফ্যাক্টরি প্রোফাইল',
      desc: 'Dynamic facility info',
      icon: Factory,
      iconBg: 'bg-amber-50',
      iconColor: 'text-amber-600',
      onClick: () => setQuickTopic('factory-profile'),
    },
    {
      id: 'iso-guideline',
      title: language === 'EN' ? 'ISO 9001 Guideline' : 'আইএসও ৯০০১ গাইড',
      desc: 'Clauses 4–10 & PDCA',
      icon: BookOpen,
      iconBg: 'bg-indigo-100',
      iconColor: 'text-indigo-700',
      onClick: () => setQuickTopic('iso-guideline'),
    },
    {
      id: 'qms-manual',
      title: language === 'EN' ? 'QMS Manual' : 'কিউএমএস ম্যানুয়াল',
      desc: 'Procedures & scope',
      icon: FileText,
      iconBg: 'bg-sky-100',
      iconColor: 'text-sky-700',
      onClick: () => setQuickTopic('qms-manual'),
    },
    {
      id: 'compliance-checklist',
      title: language === 'EN' ? 'Compliance Checklist' : 'কমপ্লায়েন্স চেকলিস্ট',
      desc: '19 audit sections',
      icon: CheckSquare,
      iconBg: 'bg-emerald-100',
      iconColor: 'text-emerald-700',
      onClick: () => setQuickTopic('compliance-checklist'),
    },
    {
      id: 'audit-dashboard',
      title: language === 'EN' ? 'Audit Dashboard' : 'অডিট ড্যাশবোর্ড',
      desc: 'Scores, KPIs & trends',
      icon: LayoutDashboard,
      iconBg: 'bg-violet-100',
      iconColor: 'text-violet-700',
      onClick: () =>
        focusSignInForTab('dashboard', 'Sign in to access your Audit Dashboard and live scores.'),
    },
    {
      id: 'standard-templates',
      title: language === 'EN' ? 'Standard Templates' : 'স্ট্যান্ডার্ড টেমপ্লেট',
      desc: 'Excel, CAPA & AQL',
      icon: Layers,
      iconBg: 'bg-orange-100',
      iconColor: 'text-orange-700',
      onClick: () => setQuickTopic('standard-templates'),
    },
    {
      id: 'help-support',
      title: language === 'EN' ? 'Help & Support' : 'হেল্প ও সাপোর্ট',
      desc: 'Guides & direct help',
      icon: HelpCircle,
      iconBg: 'bg-blue-100',
      iconColor: 'text-blue-700',
      onClick: () => setQuickTopic('help-support'),
    },
    {
      id: 'about-app',
      title: language === 'EN' ? 'About Application' : 'অ্যাপ সম্পর্কে',
      desc: 'Version & architect',
      icon: Info,
      iconBg: 'bg-emerald-100',
      iconColor: 'text-emerald-700',
      onClick: () => setIsAboutModalOpen(true),
    },
  ];

  return (
    <div
      className="min-h-screen text-white relative overflow-x-hidden flex flex-col font-sans"
      style={{
        background:
          'radial-gradient(circle at 20% 22%, rgba(29, 99, 255, 0.42), transparent 44%), radial-gradient(circle at 82% 16%, rgba(21, 84, 230, 0.36), transparent 42%), linear-gradient(135deg, #030e27 0%, #071b4a 45%, #0c2f7a 78%, #041232 100%)',
      }}
    >
      {/* Subtle architectural diagonal light planes (matches approved enterprise navy aesthetic) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div
          className="absolute -top-24 left-1/4 w-[620px] h-[620px] rotate-45 opacity-[0.06]"
          style={{ background: 'linear-gradient(180deg, #60a5fa, transparent)' }}
        />
        <div
          className="absolute bottom-0 right-1/4 w-[520px] h-[520px] rotate-12 opacity-[0.06]"
          style={{ background: 'linear-gradient(0deg, #f5b82e, transparent)' }}
        />
      </div>

      {/* Main Container */}
      <div className="relative z-10 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-6 flex-1 flex flex-col gap-5">
        {/* TOP HEADER BAR */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center space-x-3.5 min-w-0">
            <QmsLogoMark size={56} className="shrink-0 drop-shadow-[0_4px_14px_rgba(245,184,46,0.35)]" />
            <div className="border-l border-white/25 pl-3.5 min-w-0">
              <div className="text-xl sm:text-2xl font-extrabold tracking-tight leading-tight text-white truncate">
                Total <span className="text-amber-400">QMS</span> Audit Management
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
            {/* Headline & Intro Copy */}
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

            {/* REALISTIC SWEATER & GARMENT FACTORY VISUAL + SHARP VECTOR AUDIT ILLUSTRATION */}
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

              {/* Measured navy/royal-blue contrast scrim */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(4,16,45,0.62) 0%, rgba(7,26,68,0.28) 52%, rgba(4,16,45,0.58) 100%), linear-gradient(0deg, rgba(4,16,45,0.72) 0%, rgba(4,16,45,0.08) 55%, rgba(4,16,45,0.25) 100%)',
                }}
              />

              {/* Overlaid QMS Audit Checklist Card + Magnifier + Gold ISO 9001:2015 Seal */}
              <div className="relative z-10 h-full min-h-[250px] sm:min-h-[295px] p-4 sm:p-6 flex items-end sm:items-center justify-center sm:justify-end gap-4 sm:gap-6">
                {/* Crisp Vector Audit Clipboard Card */}
                <div className="relative bg-white/97 text-slate-900 rounded-2xl shadow-[0_18px_40px_rgba(3,10,30,0.45)] border-2 border-blue-200 w-[190px] sm:w-[220px] p-3.5 sm:p-4 -rotate-3 transition-transform duration-200 hover:rotate-0">
                  {/* Gold-trimmed clip top */}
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

                  {/* Magnifying Check Accent */}
                  <div
                    className="hidden sm:flex absolute -bottom-3 -right-5 w-14 h-14 rounded-full bg-gradient-to-br from-sky-50 to-white border-[4px] border-[#1554e6] shadow-xl items-center justify-center"
                    aria-hidden="true"
                  >
                    <CheckCircle2 className="w-8 h-8 text-emerald-500" />
                  </div>
                </div>

                {/* Gold ISO 9001:2015 Compliant Seal */}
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
                  {/* Ribbon tails */}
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

          {/* RIGHT COLUMN: PREMIUM WHITE LOGIN / REGISTER CARD */}
          <div ref={authCardRef} className="lg:col-span-5 flex flex-col justify-center min-w-0">
            <div className="bg-white text-slate-900 rounded-[26px] shadow-[0_24px_65px_rgba(2,10,32,0.58)] border border-white/80 overflow-hidden w-full max-w-[490px] mx-auto lg:ml-auto lg:mr-0">
              {/* Deep Navy → Royal Blue Branded Card Header */}
              <div
                className="px-6 pt-6 pb-5 text-white text-center relative overflow-hidden"
                style={{
                  background:
                    'radial-gradient(circle at 50% 18%, rgba(29,99,255,0.6), transparent 60%), linear-gradient(180deg, #061b4d 0%, #0a2a72 100%)',
                }}
              >
                <div className="flex justify-center mb-2.5">
                  <QmsLogoMark size={68} className="drop-shadow-[0_6px_16px_rgba(245,184,46,0.4)]" />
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
              {!inviteToken && (screen === 'login' || screen === 'register') && (
                <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50/70 text-sm font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setScreen('login');
                      resetMessages();
                    }}
                    className={`py-3.5 px-4 transition-colors border-b-[3px] whitespace-nowrap ${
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
                    className={`py-3.5 px-4 transition-colors border-b-[3px] whitespace-nowrap ${
                      screen === 'register'
                        ? 'border-[#1554e6] text-[#1554e6] bg-white'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {language === 'EN' ? 'Register' : 'নিবন্ধন'}
                  </button>
                </div>
              )}

              {/* Form Body */}
              <div className="p-5 sm:p-6 space-y-4">
                {errorMessage && (
                  <div
                    role="alert"
                    className="p-3 bg-red-50 border border-red-200 text-red-900 text-xs rounded-xl space-y-2"
                  >
                    <div className="flex items-start space-x-2">
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span className="leading-snug">{errorMessage}</span>
                    </div>
                    {unverifiedNotice && (
                      <button
                        type="button"
                        onClick={handleOpenRegistrationVerification}
                        className="w-full py-2 px-3 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg transition-colors"
                      >
                        {language === 'EN' ? 'Verify Registration Email' : 'নিবন্ধনের ইমেইল যাচাই করুন'}
                      </button>
                    )}
                  </div>
                )}

                {successMessage && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-xl flex items-start space-x-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span className="leading-snug">{successMessage}</span>
                  </div>
                )}

                {lockoutRemaining && (
                  <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl flex items-start space-x-2">
                    <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span className="leading-snug tabular-nums">
                      {language === 'EN'
                        ? `Temporary security lockout active. Please wait ${formatTimer(lockoutRemaining)} before retrying.`
                        : `নিরাপত্তার কারণে অ্যাকাউন্ট সাময়িকভাবে লক করা হয়েছে। ${formatTimer(lockoutRemaining)} পর চেষ্টা করুন।`}
                    </span>
                  </div>
                )}

                {/* SHARE INVITE FLOW */}
                {inviteToken && inviteRequiresPass ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      attemptShareLogin(inviteToken, invitePasscode);
                    }}
                    className="space-y-4"
                  >
                    <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-2xl text-xs space-y-1">
                      <div className="flex items-center space-x-1.5 font-bold text-blue-900">
                        <Lock className="w-4 h-4 text-blue-600" />
                        <span>Restricted Invitation Access</span>
                      </div>
                      <div className="text-blue-800 font-medium">{inviteLinkName || 'Audit Share Link'}</div>
                      {inviteRole && (
                        <div className="text-[11px] text-blue-700">
                          Assigned Role: <strong>{inviteRole}</strong>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Invitation Passcode *
                      </label>
                      <PasswordInput
                        required
                        placeholder="Enter invitation passcode"
                        value={invitePasscode}
                        onChange={(e) => setInvitePasscode(e.target.value)}
                        className="pl-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-3 px-4 bg-[#1554e6] hover:bg-[#1044c2] disabled:opacity-50 text-white text-sm font-bold rounded-xl shadow-md flex items-center justify-center space-x-2 min-h-[46px]"
                    >
                      <span>{isSubmitting ? 'Verifying...' : 'Unlock & Access System'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>

                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setInviteToken(null);
                          setInviteRequiresPass(false);
                          resetMessages();
                        }}
                        className="text-xs text-slate-600 hover:text-slate-900 underline"
                      >
                        Sign in with account credentials instead
                      </button>
                    </div>
                  </form>
                ) : screen === 'bootstrap-admin' && bootstrapRequired ? (
                  /* ONE-TIME FIRST SUPER ADMIN BOOTSTRAP SETUP */
                  <div className="space-y-4">
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                      <div className="font-bold flex items-center space-x-1.5">
                        <Crown className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>
                          {language === 'EN'
                            ? 'One-Time Initial Primary Super Admin Setup'
                            : 'প্রাথমিক প্রাইমারি সুপার অ্যাডমিন সেটআপ (একবার)'}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed">
                        {language === 'EN'
                          ? 'Complete this setup once using a verified email address to initialize the Primary Super Admin. This option locks permanently after completion.'
                          : 'যাচাইকৃত ইমেইল দিয়ে একবার এই সেটআপ সম্পন্ন করে প্রাইমারি সুপার অ্যাডমিন তৈরি করুন। সম্পন্ন হলে এটি স্থায়ীভাবে বন্ধ হয়ে যাবে।'}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => {
                          setBootstrapMode('new');
                          resetMessages();
                        }}
                        className={`py-2 px-2 rounded-lg transition-colors ${
                          bootstrapMode === 'new'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {language === 'EN' ? 'New Verified Account' : 'নতুন অ্যাকাউন্ট'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBootstrapMode('existing');
                          resetMessages();
                        }}
                        className={`py-2 px-2 rounded-lg transition-colors ${
                          bootstrapMode === 'existing'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {language === 'EN' ? 'Promote Existing' : 'বিদ্যমান অ্যাকাউন্ট'}
                      </button>
                    </div>

                    {bootstrapMode === 'new' ? (
                      <form onSubmit={handleBootstrapInitNew} className="space-y-3">
                        {!smtpConfigured && (
                          <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-[11px] text-red-900">
                            EmailJS is not configured yet (set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY in environment variables). Configure EmailJS first or use Promote Existing.
                          </div>
                        )}
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Full Name *</label>
                          <input
                            type="text"
                            required
                            placeholder="Enter full name"
                            value={bootFullName}
                            onChange={(e) => setBootFullName(e.target.value)}
                            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Username *</label>
                            <input
                              type="text"
                              required
                              autoComplete="off"
                              placeholder="Enter username"
                              value={bootUsername}
                              onChange={(e) => setBootUsername(e.target.value)}
                              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Factory (Optional)</label>
                            <input
                              type="text"
                              placeholder="Your Factory"
                              value={bootFactoryName}
                              onChange={(e) => setBootFactoryName(e.target.value)}
                              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Verified Email Address *</label>
                          <input
                            type="email"
                            required
                            placeholder="name@example.com"
                            value={bootEmail}
                            onChange={(e) => setBootEmail(e.target.value)}
                            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Strong Password *</label>
                          <PasswordInput
                            required
                            autoComplete="new-password"
                            placeholder="Min. 8 chars with letters & numbers"
                            value={bootPassword}
                            onChange={(e) => setBootPassword(e.target.value)}
                            className="pl-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Confirm Password *</label>
                          <PasswordInput
                            required
                            autoComplete="new-password"
                            placeholder="Re-enter password"
                            value={bootConfirmPassword}
                            onChange={(e) => setBootConfirmPassword(e.target.value)}
                            className="pl-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                          />
                        </div>
                        {bootstrapRequiresToken && (
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Server Setup Token *</label>
                            <PasswordInput
                              required
                              placeholder="Enter BOOTSTRAP_SETUP_TOKEN"
                              value={bootSetupToken}
                              onChange={(e) => setBootSetupToken(e.target.value)}
                              className="pl-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                            />
                          </div>
                        )}
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="w-full py-2.5 px-4 bg-[#071c4a] hover:bg-[#0d2d73] disabled:opacity-50 text-white text-sm font-bold rounded-xl min-h-[44px]"
                        >
                          {isSubmitting ? 'Sending Verification Code...' : 'Send Email OTP & Continue'}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleBootstrapPromoteExisting} className="space-y-3">
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          Enter the credentials of an existing, email-verified account to promote it once as the Primary Super Admin.
                        </p>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Verified Username or Email *</label>
                          <input
                            type="text"
                            required
                            placeholder="Username or verified email"
                            value={bootExistingId}
                            onChange={(e) => setBootExistingId(e.target.value)}
                            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Account Password *</label>
                          <PasswordInput
                            required
                            autoComplete="new-password"
                            placeholder="Enter account password"
                            value={bootExistingPassword}
                            onChange={(e) => setBootExistingPassword(e.target.value)}
                            className="pl-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                          />
                        </div>
                        {bootstrapRequiresToken && (
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Server Setup Token *</label>
                            <PasswordInput
                              required
                              placeholder="Enter BOOTSTRAP_SETUP_TOKEN"
                              value={bootSetupToken}
                              onChange={(e) => setBootSetupToken(e.target.value)}
                              className="pl-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                            />
                          </div>
                        )}
                        <button
                          type="submit"
                          disabled={isSubmitting}
                          className="w-full py-2.5 px-4 bg-[#071c4a] hover:bg-[#0d2d73] disabled:opacity-50 text-white text-sm font-bold rounded-xl min-h-[44px]"
                        >
                          {isSubmitting ? 'Verifying & Promoting...' : 'Promote to Primary Super Admin'}
                        </button>
                      </form>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setScreen('login');
                        resetMessages();
                      }}
                      className="w-full text-xs text-slate-600 hover:text-slate-900 flex items-center justify-center space-x-1 py-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Sign In</span>
                    </button>
                  </div>
                ) : screen === 'bootstrap-verify' ? (
                  <form onSubmit={handleBootstrapVerifyOtp} className="space-y-4">
                    <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 space-y-1">
                      <div className="font-bold">Confirm Primary Super Admin Email</div>
                      <p className="text-[11px] leading-relaxed">
                        Enter the 6-digit code sent to <strong>{maskedEmail}</strong>. Once verified, your account becomes the Primary Super Admin and initial setup locks permanently.
                      </p>
                    </div>

                    <OtpInput value={otpCode} onChange={setOtpCode} disabled={isSubmitting} />

                    <div className="flex items-center justify-between text-[11px] text-slate-600">
                      <span className="flex items-center space-x-1 tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Expires in {formatTimer(otpExpiresIn)}</span>
                      </span>
                      <button
                        type="button"
                        disabled={resendCooldown > 0 || isSubmitting}
                        onClick={handleBootstrapResendOtp}
                        className="font-bold text-blue-700 hover:text-blue-900 disabled:text-slate-400 flex items-center space-x-1"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>
                          {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend Code'}
                        </span>
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || otpCode.length !== 6}
                      className="w-full py-2.5 px-4 bg-[#071c4a] hover:bg-[#0d2d73] disabled:opacity-50 text-white text-sm font-bold rounded-xl min-h-[44px]"
                    >
                      {isSubmitting ? 'Activating Primary Super Admin...' : 'Verify & Activate Super Admin'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setScreen('bootstrap-admin');
                        setOtpCode('');
                        resetMessages();
                      }}
                      className="w-full text-xs text-slate-600 hover:text-slate-900 flex items-center justify-center space-x-1 py-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Setup Form</span>
                    </button>
                  </form>
                ) : screen === 'login' ? (
                  /* CLEAN LOGIN FORM — STRICTLY EMPTY FIELDS, NO DEMO CREDENTIALS */
                  <form onSubmit={handleLogin} autoComplete="off" className="space-y-4">
                    <div>
                      <label className="flex items-center space-x-1.5 text-xs font-extrabold text-slate-800 uppercase tracking-wide mb-1.5">
                        <Users className="w-3.5 h-3.5 text-[#0b2a6e]" />
                        <span>{language === 'EN' ? 'Username or Email' : 'ইউজারনেম বা ইমেইল'} *</span>
                      </label>
                      <div className="relative">
                        <input
                          ref={identifierInputRef}
                          type="text"
                          name="qms_login_identifier"
                          required
                          autoComplete="off"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          placeholder={language === 'EN' ? 'Enter username or email' : 'ইউজারনেম বা ইমেইল লিখুন'}
                          value={usernameOrEmail}
                          onChange={(e) => setUsernameOrEmail(e.target.value)}
                          className="w-full pl-3.5 pr-10 py-3 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-[#1554e6] focus:border-[#1554e6] focus:outline-none transition-colors"
                        />
                        <Mail className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="flex items-center space-x-1.5 text-xs font-extrabold text-slate-800 uppercase tracking-wide">
                          <Lock className="w-3.5 h-3.5 text-[#0b2a6e]" />
                          <span>{language === 'EN' ? 'Password' : 'পাসওয়ার্ড'} *</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setScreen('forgot');
                            resetMessages();
                          }}
                          className="text-xs font-semibold text-[#1554e6] hover:text-[#0b2a6e] hover:underline"
                        >
                          {language === 'EN' ? 'Forgot password?' : 'পাসওয়ার্ড ভুলে গেছেন?'}
                        </button>
                      </div>
                      <PasswordInput
                        name="qms_login_secret"
                        required
                        autoComplete="new-password"
                        placeholder={language === 'EN' ? 'Enter your password' : 'আপনার পাসওয়ার্ড লিখুন'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="pl-3.5 py-3 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-[#1554e6] focus:border-[#1554e6] focus:outline-none transition-colors"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || !!lockoutRemaining}
                      className="w-full py-3.5 px-4 bg-gradient-to-r from-[#1251e2] to-[#1d6bf3] hover:from-[#0f45c7] hover:to-[#155ae0] disabled:opacity-50 text-white text-sm sm:text-[15px] font-extrabold rounded-xl shadow-[0_8px_24px_rgba(21,84,230,0.35)] flex items-center justify-center space-x-2 min-h-[48px] transition-all cursor-pointer"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>
                        {isSubmitting
                          ? language === 'EN'
                            ? 'Signing in...'
                            : 'লগইন হচ্ছে...'
                          : language === 'EN'
                          ? 'Sign In'
                          : 'সাইন ইন করুন'}
                      </span>
                    </button>

                    {bootstrapRequired && (
                      <div className="pt-2 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setScreen('bootstrap-admin');
                            resetMessages();
                          }}
                          className="inline-flex items-center space-x-1.5 text-[11px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-3 py-1.5 rounded-lg transition-colors"
                        >
                          <Crown className="w-3.5 h-3.5" />
                          <span>
                            {language === 'EN'
                              ? 'One-Time Initial Primary Super Admin Setup'
                              : 'প্রাথমিক সুপার অ্যাডমিন সেটআপ'}
                          </span>
                        </button>
                      </div>
                    )}
                  </form>
                ) : screen === 'register' ? (
                  /* NEW ACCOUNT REGISTRATION WITH EMAIL OTP */
                  <form onSubmit={handleRegister} className="space-y-3">
                    {!smtpConfigured && (
                      <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900">
                        EmailJS is not configured yet (set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, and EMAILJS_PUBLIC_KEY in environment variables). OTP emails will start sending once EmailJS is enabled.
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {language === 'EN' ? 'Full Name' : 'পূর্ণ নাম'} *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Enter full name"
                        value={regFullName}
                        onChange={(e) => setRegFullName(e.target.value)}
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
                          value={regUsername}
                          onChange={(e) => setRegUsername(e.target.value)}
                          placeholder="Enter username"
                          className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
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
                          placeholder="Your Factory Name"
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
                          placeholder="Quality / Audit"
                          className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Designation' : 'পদবি'}
                        </label>
                        <input
                          type="text"
                          value={regDesignation}
                          onChange={(e) => setRegDesignation(e.target.value)}
                          placeholder="Executive / Officer"
                          className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {language === 'EN' ? 'Requested Role' : 'আবেদনকৃত রোল'} *
                      </label>
                      <select
                        value={regRequestedRole}
                        onChange={(e) => setRegRequestedRole(e.target.value)}
                        className="w-full px-3 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      >
                        {PUBLIC_REGISTRATION_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-slate-500 mt-1">
                        {language === 'EN'
                          ? 'Verify the 6-digit code (valid for 15 minutes) sent to your email. After verification, your account will await Super Admin approval.'
                          : 'ইমেইলে পাঠানো ৬-সংখ্যার কোড (১৫ মিনিট মেয়াদ) যাচাই করুন। যাচাইয়ের পর আপনার অ্যাকাউন্টটি সুপার অ্যাডমিনের অনুমোদনের অপেক্ষায় থাকবে।'}
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {language === 'EN' ? 'Email Address' : 'ইমেইল ঠিকানা'} *
                      </label>
                      <input
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="name@company.com"
                        className="w-full px-3.5 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Password' : 'পাসওয়ার্ড'} *
                        </label>
                        <PasswordInput
                          required
                          autoComplete="new-password"
                          placeholder="Min. 8 chars"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          className="pl-3.5 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {language === 'EN' ? 'Confirm' : 'নিশ্চিত করুন'} *
                        </label>
                        <PasswordInput
                          required
                          autoComplete="new-password"
                          placeholder="Re-enter"
                          value={regConfirmPassword}
                          onChange={(e) => setRegConfirmPassword(e.target.value)}
                          className="pl-3.5 py-2 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-3 px-4 bg-[#1554e6] hover:bg-[#1044c2] disabled:opacity-50 text-white text-sm font-bold rounded-xl shadow-md flex items-center justify-center space-x-2 min-h-[46px]"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>
                        {isSubmitting
                          ? language === 'EN'
                            ? 'Creating Account...'
                            : 'তৈরি হচ্ছে...'
                          : language === 'EN'
                          ? 'Create Account & Verify Email'
                          : 'অ্যাকাউন্ট তৈরি ও ইমেইল যাচাই'}
                      </span>
                    </button>
                  </form>
                ) : screen === 'verify-email' ? (
                  <form onSubmit={handleVerifyEmailOtp} className="space-y-4">
                    <div className="text-center space-y-1">
                      <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center mx-auto mb-2">
                        <Mail className="w-5 h-5" />
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        {language === 'EN' ? 'Verify Your Email' : 'ইমেইল যাচাই করুন'}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {language === 'EN' ? 'Enter the 6-digit verification code sent to ' : 'পাঠানো ৬ সংখ্যার কোডটি লিখুন: '}
                        <span className="font-mono font-bold text-slate-900">{maskedEmail}</span>
                      </p>
                    </div>

                    <OtpInput value={otpCode} onChange={setOtpCode} disabled={isSubmitting} autoFocus error={!!errorMessage} />

                    <div className="flex items-center justify-between text-xs">
                      <span className={`flex items-center space-x-1 font-mono tabular-nums ${otpExpiresIn > 0 ? 'text-slate-600' : 'text-red-600 font-bold'}`}>
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          {otpExpiresIn > 0 ? `Expires ${formatTimer(otpExpiresIn)}` : 'Code expired'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={handleResendEmailOtp}
                        disabled={resendCooldown > 0 || isSubmitting}
                        className="flex items-center space-x-1 font-bold text-blue-700 hover:text-blue-900 disabled:text-slate-400"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span className="tabular-nums">
                          {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend Code'}
                        </span>
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || otpCode.length !== 6}
                      className="w-full py-2.5 px-4 bg-[#1554e6] hover:bg-[#1044c2] disabled:opacity-50 text-white text-sm font-bold rounded-xl min-h-[44px]"
                    >
                      {isSubmitting ? 'Verifying...' : 'Verify & Activate Account'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setScreen('login');
                        setOtpCode('');
                        resetMessages();
                      }}
                      className="w-full py-2 text-xs text-slate-600 hover:text-slate-900 flex items-center justify-center space-x-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Sign In</span>
                    </button>
                  </form>
                ) : screen === 'verify-login' ? (
                  <form onSubmit={handleVerifyLoginOtp} className="space-y-4">
                    <div className="text-center space-y-1">
                      <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center mx-auto mb-2">
                        <KeyRound className="w-5 h-5" />
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900">
                        {language === 'EN' ? 'Confirm Sign-In OTP' : 'লগইন OTP যাচাই করুন'}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {language === 'EN'
                          ? 'Enter the 6-digit login code sent to '
                          : 'পাঠানো ৬ সংখ্যার লগইন কোডটি লিখুন: '}
                        <span className="font-mono font-bold text-slate-900">{maskedEmail}</span>
                      </p>
                    </div>

                    <OtpInput value={otpCode} onChange={setOtpCode} disabled={isSubmitting} autoFocus error={!!errorMessage} />

                    <div className="flex items-center justify-between text-xs">
                      <span className={`flex items-center space-x-1 font-mono tabular-nums ${otpExpiresIn > 0 ? 'text-slate-600' : 'text-red-600 font-bold'}`}>
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          {otpExpiresIn > 0 ? `Expires ${formatTimer(otpExpiresIn)}` : 'Code expired'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={handleResendLoginOtp}
                        disabled={resendCooldown > 0 || isSubmitting}
                        className="flex items-center space-x-1 font-bold text-blue-700 hover:text-blue-900 disabled:text-slate-400"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span className="tabular-nums">
                          {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend Code'}
                        </span>
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || otpCode.length !== 6}
                      className="w-full py-2.5 px-4 bg-[#1554e6] hover:bg-[#1044c2] disabled:opacity-50 text-white text-sm font-bold rounded-xl min-h-[44px]"
                    >
                      {isSubmitting
                        ? language === 'EN'
                          ? 'Verifying...'
                          : 'যাচাই হচ্ছে...'
                        : language === 'EN'
                        ? 'Verify & Sign In'
                        : 'যাচাই ও সাইন ইন'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setScreen('login');
                        setOtpCode('');
                        setPreAuthToken('');
                        resetMessages();
                      }}
                      className="w-full py-2 text-xs text-slate-600 hover:text-slate-900 flex items-center justify-center space-x-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>{language === 'EN' ? 'Back to Sign In' : 'সাইন ইনে ফিরে যান'}</span>
                    </button>
                  </form>
                ) : screen === 'forgot' ? (
                  <form onSubmit={handleRequestReset} className="space-y-4">
                    <div className="space-y-1">
                      <h3 className="text-base font-extrabold text-slate-900">
                        {language === 'EN' ? 'Reset Password' : 'পাসওয়ার্ড রিসেট'}
                      </h3>
                      <p className="text-xs text-slate-600">
                        Enter your registered email address to receive a 6-digit password reset code.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Email Address *</label>
                      <input
                        type="email"
                        required
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="name@company.com"
                        className="w-full px-3.5 py-2.5 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full py-2.5 px-4 bg-[#1554e6] hover:bg-[#1044c2] disabled:opacity-50 text-white text-sm font-bold rounded-xl min-h-[44px]"
                    >
                      {isSubmitting ? 'Sending Code...' : 'Send Reset Code'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setScreen('login');
                        resetMessages();
                      }}
                      className="w-full py-1.5 text-xs text-slate-600 hover:text-slate-900 flex items-center justify-center space-x-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Sign In</span>
                    </button>
                  </form>
                ) : screen === 'reset-otp' ? (
                  <form onSubmit={handleConfirmReset} className="space-y-3.5">
                    <div className="text-center space-y-1">
                      <h3 className="text-base font-extrabold text-slate-900">Enter Reset Code</h3>
                      <p className="text-xs text-slate-600">
                        Code sent to <span className="font-mono font-bold text-slate-900">{maskedEmail}</span>
                      </p>
                    </div>

                    <OtpInput value={resetOtp} onChange={setResetOtp} disabled={isSubmitting} autoFocus error={!!errorMessage} />

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">New Password *</label>
                      <PasswordInput
                        required
                        autoComplete="new-password"
                        placeholder="Min. 8 chars with letters & numbers"
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        className="pl-3.5 py-2.5 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password *</label>
                      <PasswordInput
                        required
                        autoComplete="new-password"
                        placeholder="Re-enter password"
                        value={resetConfirmPassword}
                        onChange={(e) => setResetConfirmPassword(e.target.value)}
                        className="pl-3.5 py-2.5 bg-[#eef3fa] border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || resetOtp.length !== 6}
                      className="w-full py-2.5 px-4 bg-[#1554e6] hover:bg-[#1044c2] disabled:opacity-50 text-white text-sm font-bold rounded-xl min-h-[44px]"
                    >
                      {isSubmitting ? 'Updating...' : 'Update Password'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setScreen('login');
                        resetMessages();
                      }}
                      className="w-full py-1.5 text-xs text-slate-600 hover:text-slate-900 flex items-center justify-center space-x-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Sign In</span>
                    </button>
                  </form>
                ) : null}

                {/* Assurance Footer Strip */}
                <div className="pt-3.5 border-t border-slate-200 flex items-center justify-between gap-3 text-[11px] font-bold text-slate-700">
                  <span className="inline-flex items-center space-x-1.5 whitespace-nowrap">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{language === 'EN' ? 'Secure & Encrypted Access' : 'নিরাপদ ও এনক্রিপ্টেড'}</span>
                  </span>
                  <span className="h-4 w-px bg-slate-300 shrink-0" aria-hidden="true" />
                  <span className="inline-flex items-center space-x-1.5 whitespace-nowrap">
                    <Lock className="w-3.5 h-3.5 text-[#0b2a6e] shrink-0" />
                    <span>{language === 'EN' ? 'Role-Based System' : 'রোল-ভিত্তিক সিস্টেম'}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* QUICK ACCESS DOCK (Matches approved light-blue/white enterprise strip) */}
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

        {/* QUIET FOOTER */}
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

      {/* PUBLIC / GUEST MODALS */}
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
          focusSignInForTab(targetTab, 'Sign in with your account to access this module.')
        }
      />

      <AboutDeveloperModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
      />
    </div>
  );
};
