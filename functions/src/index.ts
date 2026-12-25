import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { createHash } from 'crypto';

const USERNAME_REGEX = /^[a-z0-9._-]{3,32}$/;
const DEFAULT_DATABASE_ID = 'ai-studio-sweaterfactoryau-b7ee53c1-1166-4ab4-9c48-40e0b85f6754';
const RAW_DATABASE_ID = (process.env.FIRESTORE_DATABASE_ID || '').trim();
const DATABASE_ID =
  RAW_DATABASE_ID && RAW_DATABASE_ID !== '(default)'
    ? RAW_DATABASE_ID
    : DEFAULT_DATABASE_ID;

function getDb() {
  const app = getApps().length > 0 ? getApps()[0] : initializeApp();
  return getFirestore(app, DATABASE_ID);
}

function hashKey(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 40);
}

async function checkRateLimit(bucket: string, identifier: string, maxRequests: number, windowMs: number) {
  const db = getDb();
  const docId = `${bucket}_${hashKey(identifier)}`;
  const ref = db.collection('loginRateLimits').doc(docId);
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      tx.set(ref, { count: 1, resetAt: now + windowMs, updatedAt: new Date(now).toISOString() });
      return;
    }
    const data = snap.data() as { count?: number; resetAt?: number };
    const resetAt = typeof data.resetAt === 'number' ? data.resetAt : 0;
    const count = typeof data.count === 'number' ? data.count : 0;

    if (now > resetAt) {
      tx.set(ref, { count: 1, resetAt: now + windowMs, updatedAt: new Date(now).toISOString() });
      return;
    }
    if (count >= maxRequests) {
      throw new HttpsError(
        'resource-exhausted',
        'Too many attempts. Please wait a few minutes and try again.'
      );
    }
    tx.update(ref, { count: count + 1, updatedAt: new Date(now).toISOString() });
  });
}

/**
 * Secure server-side username-to-email resolver for Firebase Auth login.
 * Prevents public Firestore queries or account enumeration via rate limiting and strict validation.
 */
export const resolveUsernameForLogin = onCall(
  {
    region: 'us-central1',
    cors: true,
    maxInstances: 10,
  },
  async (request) => {
    const rawUsername = typeof request.data?.username === 'string' ? request.data.username.trim().toLowerCase() : '';
    if (!USERNAME_REGEX.test(rawUsername)) {
      throw new HttpsError('invalid-argument', 'Invalid username or password.');
    }

    const clientIp =
      (request.rawRequest?.headers?.['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
      request.rawRequest?.ip ||
      'unknown';

    await checkRateLimit('login_lookup', clientIp, 20, 15 * 60 * 1000);

    const db = getDb();
    const unameSnap = await db.collection('usernames').doc(rawUsername).get();
    if (!unameSnap.exists) {
      throw new HttpsError('not-found', 'Invalid username or password.');
    }

    const uid = String(unameSnap.data()?.uid || '');
    if (!uid) {
      throw new HttpsError('not-found', 'Invalid username or password.');
    }

    const userSnap = await db.collection('users').doc(uid).get();
    if (!userSnap.exists) {
      throw new HttpsError('not-found', 'Invalid username or password.');
    }

    const email = String(userSnap.data()?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw new HttpsError('not-found', 'Invalid username or password.');
    }

    return { email };
  }
);

/**
 * Rate-limited username availability check for the Registration page.
 * Returns only { available: boolean } — never exposes any user profile data.
 */
export const checkUsernameAvailability = onCall(
  {
    region: 'us-central1',
    cors: true,
    maxInstances: 10,
  },
  async (request) => {
    const rawUsername = typeof request.data?.username === 'string' ? request.data.username.trim().toLowerCase() : '';
    if (!USERNAME_REGEX.test(rawUsername)) {
      return { available: false };
    }

    const clientIp =
      (request.rawRequest?.headers?.['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
      request.rawRequest?.ip ||
      'unknown';

    await checkRateLimit('username_check', clientIp, 40, 15 * 60 * 1000);

    const db = getDb();
    const unameSnap = await db.collection('usernames').doc(rawUsername).get();
    return { available: !unameSnap.exists };
  }
);
