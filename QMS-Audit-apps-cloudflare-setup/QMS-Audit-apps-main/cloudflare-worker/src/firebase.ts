import type { Env } from './types';

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface CachedJwks {
  keys: JsonWebKey[];
  expiresAt: number;
}

let cachedJwks: CachedJwks | null = null;

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function decodeJwtPart<T>(part: string): T {
  const bytes = base64UrlToBytes(part);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function fetchGoogleJwks(): Promise<JsonWebKey[]> {
  if (cachedJwks && cachedJwks.expiresAt > Date.now()) {
    return cachedJwks.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error('Failed to fetch Firebase public keys.');
  }
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedJwks = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

/**
 * Verifies a Firebase Auth ID token cryptographically (RS256) using Google's public JWKS.
 * Zero IAM or service-account private key required — works natively on Cloudflare Workers.
 */
export async function verifyFirebaseIdToken(
  env: Env,
  idToken: string
): Promise<VerifiedFirebaseToken | null> {
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  if (!projectId || !idToken || typeof idToken !== 'string') return null;

  const segments = idToken.split('.');
  if (segments.length !== 3) return null;

  try {
    const header = decodeJwtPart<{ alg?: string; kid?: string }>(segments[0]);
    const payload = decodeJwtPart<{
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    }>(segments[1]);

    if (header.alg !== 'RS256' || !header.kid) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== projectId ||
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      !payload.sub ||
      !payload.exp ||
      payload.exp < nowSec ||
      (payload.iat && payload.iat > nowSec + 300)
    ) {
      return null;
    }

    const keys = await fetchGoogleJwks();
    const jwk = keys.find((k) => (k as { kid?: string }).kid === header.kid);
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const signedData = new TextEncoder().encode(`${segments[0]}.${segments[1]}`);
    const sigRaw = base64UrlToBytes(segments[2]);
    const signature = sigRaw.buffer.slice(sigRaw.byteOffset, sigRaw.byteOffset + sigRaw.byteLength) as ArrayBuffer;
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signature,
      signedData
    );
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: (payload.email || '').toLowerCase(),
      emailVerified: Boolean(payload.email_verified),
      name: payload.name,
    };
  } catch {
    return null;
  }
}

/**
 * Triggers Firebase Authentication's built-in secure password-reset email flow.
 * Always called with generic anti-enumeration responses on the API route.
 */
export async function sendFirebasePasswordResetViaRest(
  env: Env,
  email: string
): Promise<{ ok: boolean; configured: boolean }> {
  const apiKey = env.FIREBASE_WEB_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, configured: false };
  }
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestType: 'PASSWORD_RESET',
          email: email.toLowerCase().trim(),
        }),
      }
    );
    return { ok: res.ok, configured: true };
  } catch {
    return { ok: false, configured: true };
  }
}
