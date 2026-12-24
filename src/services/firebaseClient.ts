import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  sendPasswordResetEmail,
  type Auth,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

/**
 * Single shared Firebase initializer reusing the existing firebase-applet-config.json project.
 * Never creates a duplicate Firebase project or app instance.
 */
export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getFirebaseApp());
  return cachedAuth;
}

export function getFirebaseDb(): Firestore {
  if (cachedDb) return cachedDb;
  const dbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
  cachedDb = dbId ? getFirestore(getFirebaseApp(), dbId) : getFirestore(getFirebaseApp());
  return cachedDb;
}

/**
 * Sends a Firebase Authentication password-reset link using the existing Firebase project.
 * Always returns a generic anti-enumeration success message so attackers cannot probe registered emails.
 */
export async function sendFirebasePasswordReset(email: string): Promise<{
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
      error: 'Please enter a valid email address.',
    };
  }

  try {
    const auth = getFirebaseAuth();
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      success: true,
      usedFirebase: true,
      message:
        'If an active account matches that email, a secure password-reset link has been sent. Please check your inbox and spam folder.',
    };
  } catch (err: any) {
    const code = String(err?.code || '');
    // Prevent email enumeration: user-not-found returns the same generic success message
    if (code === 'auth/user-not-found') {
      return {
        success: true,
        usedFirebase: true,
        message:
          'If an active account matches that email, a secure password-reset link has been sent. Please check your inbox and spam folder.',
      };
    }
    if (code === 'auth/too-many-requests') {
      return {
        success: false,
        usedFirebase: true,
        message: '',
        error: 'Too many password-reset attempts. Please wait a few minutes and try again.',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        success: false,
        usedFirebase: false,
        message: '',
        error: 'EMAIL_PASSWORD_DISABLED',
      };
    }
    return {
      success: false,
      usedFirebase: false,
      message: '',
      error: err?.message || 'Could not send password-reset email.',
    };
  }
}
