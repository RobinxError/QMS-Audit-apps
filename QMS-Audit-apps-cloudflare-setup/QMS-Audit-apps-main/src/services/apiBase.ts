/**
 * Resolves backend API URLs across both deployment modes:
 * - AI Studio / local Express (`server.ts`): relative `/api/...`
 * - Cloudflare Pages -> Cloudflare Worker: `VITE_API_BASE_URL` (HTTPS required in production)
 */
const RAW_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

function sanitizeBaseUrl(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const isLocal =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname.endsWith('.local');
    if (parsed.protocol !== 'https:' && !isLocal) {
      console.error('Blocked insecure non-HTTPS VITE_API_BASE_URL in production.');
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

const API_BASE_URL = sanitizeBaseUrl(RAW_BASE);

export function getApiBaseUrl(): string {
  return API_BASE_URL;
}

export function isWorkerApiMode(): boolean {
  return Boolean(API_BASE_URL);
}

export function buildApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalized}` : normalized;
}
