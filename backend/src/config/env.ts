import dotenv from 'dotenv';

dotenv.config({ path: '../../.env' });
dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  campusTimezone: process.env.CAMPUS_TIMEZONE ?? 'Asia/Kolkata',
  databaseUrl: process.env.DATABASE_URL ?? '',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-jwt-secret-change-in-production',
  otpHmacSecret: process.env.OTP_HMAC_SECRET ?? 'dev-otp-hmac-secret-change-in-production',
  cookieSecure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
  cookieSameSite: (process.env.COOKIE_SAMESITE ?? 'lax') as 'lax' | 'strict' | 'none',
  emailProvider: (process.env.EMAIL_PROVIDER ?? 'console') as 'console' | 'resend' | 'brevo',
  emailFrom: process.env.EMAIL_FROM ?? 'Mess Pass <noreply@college.edu.in>',
  emailUser: process.env.EMAIL_USER ?? '',
  emailPass: process.env.EMAIL_PASS ?? '',
  resendApiKey: process.env.RESEND_API_KEY ?? '',
  brevoApiKey: process.env.BREVO_API_KEY ?? '',
} as const;
