import emailjs from '@emailjs/browser';

const APP_NAME = 'Total QMS Audit Management';

function cleanEnv(value: string | undefined): string {
  const trimmed = (value || '').trim();
  if (!trimmed || /^\[.*\]$/.test(trimmed) || /^YOUR_/i.test(trimmed) || /এখানে বসান/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

const PUBLIC_KEY =
  cleanEnv(import.meta.env.VITE_PUBLIC_KEY) ||
  cleanEnv(import.meta.env.VITE_EMAILJS_PUBLIC_KEY);

const SERVICE_ID =
  cleanEnv(import.meta.env.VITE_SERVICE_ID) ||
  cleanEnv(import.meta.env.VITE_EMAILJS_SERVICE_ID);

const TEMPLATE_ID =
  cleanEnv(import.meta.env.VITE_TEMPLATE_ID) ||
  cleanEnv(import.meta.env.VITE_EMAILJS_TEMPLATE_ID);

let initialized = false;

export function isClientEmailJsConfigured(): boolean {
  return Boolean(PUBLIC_KEY && SERVICE_ID && TEMPLATE_ID);
}

export function initEmailJs(): boolean {
  if (!PUBLIC_KEY) return false;
  if (!initialized) {
    emailjs.init({
      publicKey: PUBLIC_KEY,
      blockHeadless: true,
      limitRate: {
        id: 'total-qms-otp',
        throttle: 15_000,
      },
    });
    initialized = true;
  }
  return true;
}

export interface SendEmailOtpParams {
  toEmail: string;
  toName: string;
  otpCode: string;
  purpose: 'Email Verification' | 'Login Verification' | 'Password Reset';
  expiryMinutes?: number;
}

export interface SendEmailResult {
  sent: boolean;
  configured: boolean;
  error?: string;
}

/**
 * Client-side EmailJS sender using @emailjs/browser.
 * For full-stack deployments running server.ts, prefer the server-side
 * EmailJS REST API in server/security.ts so OTP codes are never exposed in the browser.
 */
export async function sendVerificationEmailViaBrowser(
  params: SendEmailOtpParams
): Promise<SendEmailResult> {
  if (!isClientEmailJsConfigured()) {
    return {
      sent: false,
      configured: false,
      error:
        'EmailJS client keys are missing. Set VITE_PUBLIC_KEY, VITE_SERVICE_ID, and VITE_TEMPLATE_ID in your .env file (or Cloudflare Pages Environment Variables) and rebuild.',
    };
  }

  initEmailJs();

  const expiryMinutes = String(params.expiryMinutes ?? 15);
  const subject = `${APP_NAME} — ${params.purpose} Code`;
  const message = `${APP_NAME} - ${params.purpose}\n\nHello ${params.toName || 'User'},\nYour 6-digit verification code is: ${params.otpCode}\n\nThis code expires in ${expiryMinutes} minutes. Never share this code with anyone.`;

  try {
    const response = await emailjs.send(
      SERVICE_ID,
      TEMPLATE_ID,
      {
        to_email: params.toEmail,
        email: params.toEmail,
        to_name: params.toName || 'User',
        user_name: params.toName || 'User',
        otp_code: params.otpCode,
        passcode: params.otpCode,
        code: params.otpCode,
        otp: params.otpCode,
        purpose: params.purpose,
        app_name: APP_NAME,
        expiry_minutes: expiryMinutes,
        subject,
        message,
      },
      { publicKey: PUBLIC_KEY }
    );

    if (response.status >= 200 && response.status < 300) {
      return { sent: true, configured: true };
    }

    return {
      sent: false,
      configured: true,
      error: `EmailJS returned status ${response.status}. Please check your template and service configuration.`,
    };
  } catch (err: any) {
    const detail = err?.text || err?.message || 'Failed to send verification email via EmailJS.';
    return {
      sent: false,
      configured: true,
      error: String(detail),
    };
  }
}

/**
 * Generates a 6-digit code using the browser Web Crypto API (for standalone static-only demos).
 * Do NOT rely on client-side OTP verification for production security when a backend is available.
 */
export function generateClientOtpCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}
