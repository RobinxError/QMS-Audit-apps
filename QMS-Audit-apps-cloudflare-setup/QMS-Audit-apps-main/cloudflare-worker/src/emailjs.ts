import type { Env, OtpPurpose } from './types';

const EMAILJS_ENDPOINT = 'https://api.emailjs.com/api/v1.0/email/send';

export function isNonPlaceholder(val: string | undefined): boolean {
  if (!val) return false;
  const t = val.trim();
  if (!t) return false;
  if (
    /^\[.*\]$/.test(t) ||
    /^YOUR_/i.test(t) ||
    /^REPLACE_/i.test(t) ||
    /এখানে বসান/.test(t)
  ) {
    return false;
  }
  return true;
}

export function isEmailJsReady(env: Env): boolean {
  return (
    isNonPlaceholder(env.EMAILJS_SERVICE_ID) &&
    isNonPlaceholder(env.EMAILJS_TEMPLATE_ID) &&
    isNonPlaceholder(env.EMAILJS_PUBLIC_KEY)
  );
}

export async function sendOtpViaEmailJs(
  env: Env,
  params: {
    toEmail: string;
    toName: string;
    code: string;
    purpose: OtpPurpose;
    expiryMinutes: number;
  }
): Promise<{ sent: boolean; configured: boolean; error?: string }> {
  if (!isEmailJsReady(env)) {
    return {
      sent: false,
      configured: false,
      error:
        'EmailJS service is not configured on Cloudflare Worker yet. Set EMAILJS_PUBLIC_KEY (and optional EMAILJS_PRIVATE_KEY) using wrangler secret put.',
    };
  }

  const appName = env.APP_NAME?.trim() || 'Total QMS Audit Management';
  const subjectMap: Record<OtpPurpose, string> = {
    email_verify: `${appName} — Email Verification Code`,
    login_verify: `${appName} — Login Verification Code`,
    password_reset: `${appName} — Password Reset Code`,
  };
  const titleMap: Record<OtpPurpose, string> = {
    email_verify: 'Verify Your Email Address',
    login_verify: 'Confirm Your Sign-In',
    password_reset: 'Reset Your Password',
  };

  const title = titleMap[params.purpose];
  const subject = subjectMap[params.purpose];
  const recipientName = params.toName?.trim() || 'User';
  const exp = String(params.expiryMinutes);

  const message = `${appName} — ${title}\n\nHello ${recipientName},\nYour 6-digit verification code for ${appName} is: ${params.code}\n\nThis code expires in ${exp} minutes. Never share this code with anyone.`;

  const body: Record<string, unknown> = {
    service_id: env.EMAILJS_SERVICE_ID!.trim(),
    template_id: env.EMAILJS_TEMPLATE_ID!.trim(),
    user_id: env.EMAILJS_PUBLIC_KEY!.trim(),
    template_params: {
      to_email: params.toEmail,
      email: params.toEmail,
      to_name: recipientName,
      user_name: recipientName,
      otp_code: params.code,
      passcode: params.code,
      code: params.code,
      otp: params.code,
      purpose: title,
      app_name: appName,
      from_name: appName,
      expiry_minutes: exp,
      subject,
      message,
    },
  };

  if (isNonPlaceholder(env.EMAILJS_PRIVATE_KEY)) {
    body.accessToken = env.EMAILJS_PRIVATE_KEY!.trim();
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(EMAILJS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      // Log status only — never log OTP codes, recipient PII, or keys
      console.error(`EmailJS rejected send request with HTTP ${res.status}`);
      if (res.status === 403) {
        return {
          sent: false,
          configured: true,
          error:
            'Email delivery was blocked by EmailJS security settings (HTTP 403). Enable "Allow EmailJS API for non-browser applications" in EmailJS Dashboard → Account → Security or set EMAILJS_PRIVATE_KEY.',
        };
      }
      return {
        sent: false,
        configured: true,
        error: 'Email sending failed. Please verify EmailJS service, template, and public key configuration.',
      };
    }

    return { sent: true, configured: true };
  } catch {
    console.error('EmailJS request failed due to network error or timeout');
    return {
      sent: false,
      configured: true,
      error: 'Could not reach the email delivery service. Please try again shortly.',
    };
  }
}
