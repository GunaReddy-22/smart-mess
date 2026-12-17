import { env } from '../config/env';

export interface OtpEmailPayload {
  to: string;
  studentName: string;
  rollNumber: string;
  otp: string;
  expiresInMinutes: number;
}

/**
 * Masks an email address for UI display (e.g., me23b041@college.edu.in -> m••••••1@college.edu.in).
 */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) {
    return `${local[0] ?? ''}••@${domain}`;
  }
  const hiddenCount = Math.min(Math.max(local.length - 2, 3), 6);
  return `${local[0]}${'•'.repeat(hiddenCount)}${local[local.length - 1]}@${domain}`;
}

/**
 * Sends a 6-digit OTP email using Resend in production or logs it cleanly in development.
 */
export async function sendOtpEmail(payload: OtpEmailPayload): Promise<void> {
  const subject = `${payload.otp} is your Mess Pass verification code`;
  const text = [
    `Hello ${payload.studentName},`,
    '',
    `Use this 6-digit code to verify your Mess Pass for roll number ${payload.rollNumber}:`,
    '',
    `    ${payload.otp}`,
    '',
    `This code works for ${payload.expiresInMinutes} minutes and allows up to 3 attempts.`,
    'If you did not request this code, you can ignore this email.',
  ].join('\n');

  if (env.emailProvider === 'brevo' && env.brevoApiKey) {
    const senderEmail = env.emailUser || 'noreply@college.edu.in';
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': env.brevoApiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'Mess Pass', email: senderEmail },
        to: [{ email: payload.to, name: payload.studentName }],
        subject,
        textContent: text,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Brevo email delivery failed (${response.status}): ${errBody}`);
    }
    return;
  }

  if (env.emailProvider === 'resend' && env.resendApiKey) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.emailFrom,
        to: [payload.to],
        subject,
        text,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Email delivery failed (${response.status}): ${errBody}`);
    }
    return;
  }

  // Development / sandbox fallback — logs OTP to stdout for local testing
  console.log('====================================================');
  console.log(`[Mess Pass OTP Email] To: ${payload.to}`);
  console.log(`Roll Number: ${payload.rollNumber} | Name: ${payload.studentName}`);
  console.log(`Verification Code: ${payload.otp} (expires in ${payload.expiresInMinutes} min)`);
  console.log('====================================================');
}
