const encoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function randomHex(byteLength = 32): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

/** Cryptographically secure 6-digit OTP using rejection sampling (zero modulo bias). */
export function generateSecureOtp6(): string {
  const max = 4_294_000_000;
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= max);
  return String(100_000 + (val % 900_000));
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * PBKDF2-SHA256 password hashing (native Web Crypto API in Cloudflare Workers).
 * Uses 100,000 iterations for new passwords, and verifies legacy 10,000-iteration PBKDF2 hashes
 * transparently so existing user credentials remain valid without resetting passwords.
 */
export async function hashPasswordPbkdf2(
  password: string,
  salt?: string,
  iterations = 100_000
): Promise<{ hash: string; salt: string; algorithm: string }> {
  const useSalt = salt || randomHex(32);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(useSalt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    64 * 8
  );
  return {
    hash: bytesToHex(new Uint8Array(derived)),
    salt: useSalt,
    algorithm: iterations === 100_000 ? 'pbkdf2-sha256-100k' : 'pbkdf2',
  };
}

export async function verifyPasswordPbkdf2(
  password: string,
  storedHash: string,
  salt: string,
  algorithm?: string
): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  if (!password || !storedHash || !salt) {
    return { valid: false, needsUpgrade: false };
  }
  try {
    if (algorithm === 'pbkdf2-sha256-100k') {
      const candidate = await hashPasswordPbkdf2(password, salt, 100_000);
      return { valid: timingSafeEqualHex(candidate.hash, storedHash), needsUpgrade: false };
    }
    if (algorithm === 'pbkdf2' || !algorithm) {
      const legacy = await hashPasswordPbkdf2(password, salt, 10_000);
      if (timingSafeEqualHex(legacy.hash, storedHash)) {
        return { valid: true, needsUpgrade: true };
      }
    }
    return { valid: false, needsUpgrade: false };
  } catch {
    return { valid: false, needsUpgrade: false };
  }
}

export function maskEmail(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const [local, domain] = parts;
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(Math.max(local.length - 3, 2), 6))}${local.slice(-1)}@${domain}`;
}
