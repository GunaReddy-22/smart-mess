import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import {
  STUDENT_COOKIE_NAME,
  buildSessionCookieOptions,
  requireStudentSession,
  signStudentToken,
} from '../middleware/auth';
import {
  OTP_COOLDOWN_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_SECONDS,
  checkAndIncrementOtpRateLimits,
  generateNumericOtp,
  storeOtp,
  validateStoredOtp,
} from '../services/otp.service';
import { maskEmail, sendOtpEmail } from '../services/email.service';

const router = Router();

const requestOtpSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name as listed in the hostel roster.'),
  rollNumber: z.string().trim().min(4, 'Roll number is too short. Use the number on your ID card.'),
  collegeEmail: z.string().trim().email('Enter a valid college email address.'),
});

const verifyOtpSchema = z.object({
  rollNumber: z.string().trim().min(4, 'Roll number is required.'),
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter all 6 digits of your verification code.'),
});

/**
 * POST /api/auth/request-otp
 * Verifies rollNumber + collegeEmail against OCW registry, enforces Redis rate limits,
 * stores hashed 6-digit OTP (5-min expiry), and dispatches the email.
 */
router.post('/auth/request-otp', async (req, res) => {
  const parsed = requestOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Please check the details entered.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const rollNumber = parsed.data.rollNumber.toUpperCase();
  const submittedEmail = parsed.data.collegeEmail.toLowerCase();

  const student = await prisma.student.findUnique({ where: { rollNumber } });
  if (!student) {
    res.status(404).json({
      error: 'STUDENT_NOT_FOUND',
      message: 'Roll number not found in the OCW hostel allotment list. Ask the OCW office to add you.',
    });
    return;
  }

  // Anti-impersonation check: email must match the official OCW email on file
  if (student.collegeEmail.toLowerCase() !== submittedEmail) {
    res.status(403).json({
      error: 'EMAIL_MISMATCH',
      message: 'This email does not match the college email on file for this roll number.',
    });
    return;
  }

  const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
  const rateLimit = await checkAndIncrementOtpRateLimits(rollNumber, clientIp);
  if (!rateLimit.allowed) {
    res.status(429).json({
      error: rateLimit.code,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
      message: rateLimit.message,
    });
    return;
  }

  const otp = generateNumericOtp();
  await storeOtp(rollNumber, otp);

  try {
    await sendOtpEmail({
      to: student.collegeEmail,
      studentName: student.name,
      rollNumber: student.rollNumber,
      otp,
      expiresInMinutes: Math.floor(OTP_TTL_SECONDS / 60),
    });
  } catch (err) {
    console.error('[OTP Email Error]', err);
    res.status(502).json({
      error: 'EMAIL_DELIVERY_FAILED',
      message: 'We could not send the verification email right now. Please try again in a minute.',
    });
    return;
  }

  res.json({
    ok: true,
    rollNumber: student.rollNumber,
    maskedEmail: maskEmail(student.collegeEmail),
    expiresInSeconds: OTP_TTL_SECONDS,
    resendCooldownSeconds: OTP_COOLDOWN_SECONDS,
    maxAttempts: OTP_MAX_ATTEMPTS,
  });
});

/**
 * POST /api/auth/verify-otp
 * Validates the 6-digit OTP against Redis (max 3 attempts), marks student verified,
 * and issues an HTTP-only signed session cookie.
 */
router.post('/auth/verify-otp', async (req, res) => {
  const parsed = verifyOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Enter a valid 6-digit code.',
    });
    return;
  }

  const rollNumber = parsed.data.rollNumber.toUpperCase();
  const result = await validateStoredOtp(rollNumber, parsed.data.otp);

  if (!result.ok) {
    const status = result.code === 'OTP_EXPIRED_OR_MISSING' ? 410 : 400;
    res.status(status).json({
      error: result.code,
      remainingAttempts: result.remainingAttempts,
      message: result.message,
    });
    return;
  }

  const student = await prisma.student.update({
    where: { rollNumber },
    data: { isVerified: true },
    select: {
      id: true,
      rollNumber: true,
      name: true,
      collegeEmail: true,
      allottedMess: true,
      qrToken: true,
      status: true,
      isVerified: true,
    },
  });

  const token = signStudentToken({
    sub: student.id,
    rollNumber: student.rollNumber,
  });

  res.cookie(STUDENT_COOKIE_NAME, token, buildSessionCookieOptions(7 * 24 * 60 * 60 * 1000));
  res.json({ ok: true, student });
});

/**
 * POST /api/auth/logout
 */
router.post('/auth/logout', (_req, res) => {
  res.clearCookie(STUDENT_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

/**
 * GET /api/student/me
 * Returns authenticated student's profile, allotted mess, opaque qrToken, status,
 * and today's attendance across Breakfast, Lunch, Snacks, and Dinner.
 */
router.get('/student/me', requireStudentSession, async (req, res) => {
  const student = await prisma.student.findUnique({
    where: { id: req.student!.sub },
    select: {
      id: true,
      rollNumber: true,
      name: true,
      collegeEmail: true,
      allottedMess: true,
      qrToken: true,
      photoUrl: true,
      status: true,
      isVerified: true,
      updatedAt: true,
    },
  });

  if (!student) {
    res.status(404).json({ error: 'STUDENT_NOT_FOUND', message: 'Student record not found.' });
    return;
  }

  const todayDate = getCampusDateString(env.campusTimezone);
  const [mealWindows, todayLogs] = await Promise.all([
    prisma.messConfig.findMany({ orderBy: { startTime: 'asc' } }),
    prisma.mealLog.findMany({
      where: { studentId: student.id, date: todayDate },
      select: { mealType: true, scannedAt: true, messId: true },
    }),
  ]);

  const logByMeal = new Map(todayLogs.map((l) => [l.mealType, l]));

  const todayMeals = mealWindows.map((w) => {
    const log = logByMeal.get(w.mealType);
    return {
      mealType: w.mealType,
      startTime: w.startTime,
      endTime: w.endTime,
      isActive: w.isActive,
      eaten: Boolean(log),
      scannedAt: log?.scannedAt ?? null,
    };
  });

  res.json({
    student,
    date: todayDate,
    todayMeals,
  });
});

function getCampusDateString(timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export default router;
