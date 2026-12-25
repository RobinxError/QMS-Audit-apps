import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  sendPasswordResetEmail,
  type Auth,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  enableNetwork,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import { getFunctions, type Functions } from 'firebase/functions';
import bundledConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
  functionsRegion: string;
  source: 'env' | 'bundled';
}

export const DEFAULT_FIRESTORE_DATABASE_ID =
  'ai-studio-sweaterfactoryau-b7ee53c1-1166-4ab4-9c48-40e0b85f6754';

function sanitizeDatabaseId(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === '(default)') {
    return undefined;
  }
  return trimmed;
}

function resolveFirebaseConfig(): ResolvedFirebaseConfig {
  const env = import.meta.env;
  const raw = bundledConfig as {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
    measurementId?: string;
    firestoreDatabaseId?: string;
  };

  const apiKey = env.VITE_FIREBASE_API_KEY?.trim() || raw.apiKey?.trim() || '';
  const projectId = env.VITE_FIREBASE_PROJECT_ID?.trim() || raw.projectId?.trim() || '';
  const authDomain =
    env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ||
    raw.authDomain?.trim() ||
    (projectId ? `${projectId}.firebaseapp.com` : '');
  const storageBucket =
    env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ||
    raw.storageBucket?.trim() ||
    (projectId ? `${projectId}.firebasestorage.app` : '');
  const messagingSenderId =
    env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || raw.messagingSenderId?.trim() || '';
  const appId = env.VITE_FIREBASE_APP_ID?.trim() || raw.appId?.trim() || '';
  const measurementId =
    env.VITE_FIREBASE_MEASUREMENT_ID?.trim() || raw.measurementId?.trim() || undefined;
  const firestoreDatabaseId =
    sanitizeDatabaseId(env.VITE_FIREBASE_DATABASE_ID) ||
    sanitizeDatabaseId(raw.firestoreDatabaseId) ||
    DEFAULT_FIRESTORE_DATABASE_ID;
  const hasEnvConfig = Boolean(
    env.VITE_FIREBASE_API_KEY?.trim() &&
      env.VITE_FIREBASE_PROJECT_ID?.trim() &&
      env.VITE_FIREBASE_APP_ID?.trim()
  );

  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    measurementId,
    firestoreDatabaseId,
    functionsRegion: (env.VITE_FIREBASE_FUNCTIONS_REGION || 'us-central1').trim(),
    source: hasEnvConfig ? 'env' : 'bundled',
  };
}

export const resolvedFirebaseConfig = resolveFirebaseConfig();

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedFunctions: Functions | null = null;
let connectionTested = false;

export function isFirebaseConfigReady(): boolean {
  return Boolean(
    resolvedFirebaseConfig.apiKey &&
      resolvedFirebaseConfig.projectId &&
      resolvedFirebaseConfig.appId &&
      resolvedFirebaseConfig.projectId !== 'remixed-project-id'
  );
}

/**
 * Single shared Firebase initializer that works identically on any static host
 * (Cloudflare Pages, Firebase Hosting, Vercel, Netlify, GitHub Pages, or AI Studio).
 * Reads VITE_FIREBASE_* environment variables first, then falls back to firebase-applet-config.json.
 */
export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  cachedApp =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          apiKey: resolvedFirebaseConfig.apiKey,
          authDomain: resolvedFirebaseConfig.authDomain,
          projectId: resolvedFirebaseConfig.projectId,
          storageBucket: resolvedFirebaseConfig.storageBucket,
          messagingSenderId: resolvedFirebaseConfig.messagingSenderId,
          appId: resolvedFirebaseConfig.appId,
          ...(resolvedFirebaseConfig.measurementId
            ? { measurementId: resolvedFirebaseConfig.measurementId }
            : {}),
        });
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getFirebaseApp());
  return cachedAuth;
}

export function getFirebaseDb(): Firestore {
  if (cachedDb) return cachedDb;
  const app = getFirebaseApp();
  const dbId =
    sanitizeDatabaseId(resolvedFirebaseConfig.firestoreDatabaseId) ||
    DEFAULT_FIRESTORE_DATABASE_ID;
  try {
    // Force long-polling transport so Firestore connects reliably inside sandboxed iframes,
    // corporate proxies, and networks where WebChannel streaming triggers "client is offline".
    cachedDb = initializeFirestore(app, { experimentalForceLongPolling: true }, dbId);
  } catch {
    // Fallback if Firestore instance was already initialized (e.g. hot reload)
    cachedDb = getFirestore(app, dbId);
  }
  if (!connectionTested) {
    connectionTested = true;
    void testConnection(cachedDb);
  }
  return cachedDb;
}

export async function ensureFirestoreOnline(db: Firestore): Promise<void> {
  try {
    await enableNetwork(db);
  } catch {
    // Ignore if already online or unsupported
  }
}

export function isFirestoreOfflineError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore')
  );
}

export function isFirestoreDatabaseMissingError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'not-found' ||
    (code === 'failed-precondition' && msg.includes('database')) ||
    msg.includes('does not exist for project') ||
    msg.includes('database (default) does not exist') ||
    msg.includes('cloud firestore api has not been used')
  );
}

export function getFirebaseFunctions(): Functions {
  if (cachedFunctions) return cachedFunctions;
  cachedFunctions = getFunctions(getFirebaseApp(), resolvedFirebaseConfig.functionsRegion);
  return cachedFunctions;
}

async function testConnection(db: Firestore) {
  try {
    await enableNetwork(db);
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const code = String((error as { code?: string })?.code || '');
    // permission-denied means Firestore IS reachable and default-deny rules are active.
    if (code === 'permission-denied') return;
    if (isFirestoreDatabaseMissingError(error)) {
      console.error(
        `Firestore database "${resolvedFirebaseConfig.firestoreDatabaseId || DEFAULT_FIRESTORE_DATABASE_ID}" was not found for project "${resolvedFirebaseConfig.projectId}". Verify it exists in Firebase Console and deploy firestore.rules.`
      );
      return;
    }
    if (isFirestoreOfflineError(error)) {
      console.warn('Firestore initial probe reported offline; retrying on next operation.');
    }
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const auth = getFirebaseAuth();
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function mapFirebaseAuthError(error: unknown, language: 'EN' | 'BN' = 'EN'): string {
  const code = String((error as { code?: string })?.code || '');
  const isBn = language === 'BN';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return isBn
        ? 'ইমেইল/ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে আবার চেষ্টা করুন।'
        : 'Invalid email/username or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return isBn
        ? 'অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।'
        : 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return isBn
        ? 'এই ইমেইল ঠিকানাটি ইতিমধ্যেই নিবন্ধিত আছে। অনুগ্রহ করে লগইন করুন অথবা অন্য ইমেইল ব্যবহার করুন।'
        : 'This email address is already registered. Please sign in or use a different email address.';
    case 'auth/weak-password':
      return isBn
        ? 'পাসওয়ার্ডটি খুব দুর্বল। কমপক্ষে ৮ অক্ষর, বড় হাতের অক্ষর, ছোট হাতের অক্ষর, সংখ্যা এবং বিশেষ চিহ্ন ব্যবহার করুন।'
        : 'Password is too weak. Use at least 8 characters with uppercase, lowercase, a number, and a special character.';
    case 'auth/too-many-requests':
      return isBn
        ? 'অনেকবার চেষ্টা করা হয়েছে। নিরাপত্তার কারণে অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
        : 'Too many attempts. For security, please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return isBn
        ? 'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে অ্যাডমিনিস্ট্রেটরের সাথে যোগাযোগ করুন।'
        : 'This account has been disabled. Please contact the administrator.';
    case 'auth/network-request-failed':
      return isBn
        ? 'ইন্টারনেট সংযোগ ব্যর্থ হয়েছে। আপনার নেটওয়ার্ক পরীক্ষা করে আবার চেষ্টা করুন।'
        : 'Network error while connecting to Firebase Authentication. Please check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return isBn
        ? 'Firebase Console-এ Email/Password সাইন-ইন চালু করা নেই। অনুগ্রহ করে অ্যাডমিনিস্ট্রেটরকে Email/Password চালু করতে বলুন।'
        : 'Email/Password sign-in is not enabled in Firebase Authentication yet. Please enable Email/Password in the Firebase Console (Authentication → Sign-in method).';
    case 'auth/unauthorized-domain':
      return isBn
        ? 'এই ডোমেইনটি Firebase Authentication-এ অনুমোদিত নয়। অনুগ্রহ করে Firebase Console → Authorized domains-এ এই ডোমেইনটি যোগ করুন।'
        : 'This domain is not authorized for Firebase Authentication. Add this domain under Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/requires-recent-login':
      return isBn
        ? 'নিরাপত্তার জন্য অনুগ্রহ করে পুনরায় লগইন করে আবার চেষ্টা করুন।'
        : 'For security reasons, please sign in again and retry this action.';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code':
      return isBn
        ? 'ভেরিফিকেশন বা রিসেট লিংকটির মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে নতুন লিংক অনুরোধ করুন।'
        : 'This verification or reset link has expired or is invalid. Please request a new link.';
    default: {
      const msg = (error as { message?: string })?.message || '';
      if (isFirestoreDatabaseMissingError(error)) {
        const activeDb = resolvedFirebaseConfig.firestoreDatabaseId || DEFAULT_FIRESTORE_DATABASE_ID;
        return isBn
          ? `Firebase Console-এ Firestore ডাটাবেস (${activeDb}) খুঁজে পাওয়া যায়নি। অনুগ্রহ করে ডাটাবেসটি যাচাই করে Security Rules ডিপ্লয় করুন।`
          : `The Firestore database (${activeDb}) could not be found for this Firebase project. Please verify it exists in Firebase Console and deploy firestore.rules.`;
      }
      if (isFirestoreOfflineError(error)) {
        return isBn
          ? 'Firebase Firestore-এর সাথে সংযোগ স্থাপন করা যাচ্ছে না। আপনার ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
          : 'Unable to reach Firebase Firestore right now. Please check your internet connection (or disable strict ad/tracker blockers) and try again.';
      }
      if (msg.toLowerCase().includes('failed to fetch')) {
        return isBn
          ? 'Firebase সার্ভারের সাথে সংযোগ স্থাপন করা যাচ্ছে না। আপনার ইন্টারনেট ও Firebase কনফিগারেশন পরীক্ষা করুন।'
          : 'Could not reach Firebase Authentication. Please check your internet connection and Firebase project configuration.';
      }
      return (
        msg ||
        (isBn
          ? 'অথেনটিকেশন সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : 'Authentication request failed. Please try again.')
      );
    }
  }
}

/**
 * Sends a Firebase Authentication password-reset link.
 * Always returns a generic anti-enumeration success message for unknown emails.
 */
export async function sendFirebasePasswordReset(
  email: string,
  language: 'EN' | 'BN' = 'EN'
): Promise<{
  success: boolean;
  message: string;
  usedFirebase: boolean;
  error?: string;
}> {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    return {
      success: false,
      usedFirebase: false,
      message: '',
      error: language === 'BN' ? 'অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।' : 'Please enter a valid email address.',
    };
  }

  try {
    const auth = getFirebaseAuth();
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      success: true,
      usedFirebase: true,
      message:
        language === 'BN'
          ? 'এই ইমেইল ঠিকানায় যদি কোনো অ্যাকাউন্ট থাকে, তবে একটি পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে। অনুগ্রহ করে আপনার ইনবক্স ও স্প্যাম ফোল্ডার চেক করুন।'
          : 'If an account matches that email address, a secure password-reset link has been sent. Please check your inbox and spam folder.',
    };
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/user-not-found') {
      return {
        success: true,
        usedFirebase: true,
        message:
          language === 'BN'
            ? 'এই ইমেইল ঠিকানায় যদি কোনো অ্যাকাউন্ট থাকে, তবে একটি পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে। অনুগ্রহ করে আপনার ইনবক্স ও স্প্যাম ফোল্ডার চেক করুন।'
            : 'If an account matches that email address, a secure password-reset link has been sent. Please check your inbox and spam folder.',
      };
    }
    return {
      success: false,
      usedFirebase: true,
      message: '',
      error: mapFirebaseAuthError(err, language),
    };
  }
}
