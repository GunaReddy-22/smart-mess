import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  STAFF_COOKIE_NAME,
  buildSessionCookieOptions,
  requireStaffRole,
  signStaffToken,
} from '../middleware/auth';

const router = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required.'),
  password: z.string().min(1, 'Password is required.'),
});

/**
 * POST /api/staff/login
 * Authenticates OCW_ADMIN or VENDOR accounts and issues an HTTP-only JWT cookie
 * embedding `role` and `assignedMess`.
 */
router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid credentials.',
    });
    return;
  }

  const { username, password } = parsed.data;
  const user = await prisma.staffUser.findUnique({ where: { username } });

  if (!user || !user.isActive) {
    res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      message: 'Username or password is incorrect.',
    });
    return;
  }

  const passwordValid = await bcrypt.compare(password, user.passwordHash);
  if (!passwordValid) {
    res.status(401).json({
      error: 'INVALID_CREDENTIALS',
      message: 'Username or password is incorrect.',
    });
    return;
  }

  const token = signStaffToken({
    sub: user.id,
    username: user.username,
    role: user.role,
    assignedMess: user.assignedMess,
  });

  res.cookie(STAFF_COOKIE_NAME, token, buildSessionCookieOptions(8 * 60 * 60 * 1000));
  res.json({
    staff: {
      id: user.id,
      username: user.username,
      role: user.role,
      assignedMess: user.assignedMess,
    },
  });
});

/**
 * POST /api/staff/logout
 */
router.post('/logout', (_req, res) => {
  res.clearCookie(STAFF_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

/**
 * GET /api/staff/me
 */
router.get('/me', requireStaffRole('OCW_ADMIN', 'VENDOR'), (req, res) => {
  res.json({ staff: req.staff });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters.').max(128),
});

/**
 * POST /api/staff/change-password
 * Allows signed-in OCW admins or vendors to rotate their own password.
 */
router.post('/change-password', requireStaffRole('OCW_ADMIN', 'VENDOR'), async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid password input.',
    });
    return;
  }

  const user = await prisma.staffUser.findUnique({ where: { id: req.staff!.sub } });
  if (!user) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Staff account not found.' });
    return;
  }

  const valid = await bcrypt.compare(parsed.data.currentPassword, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: 'INVALID_PASSWORD', message: 'Current password is incorrect.' });
    return;
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
  await prisma.$transaction([
    prisma.staffUser.update({
      where: { id: user.id },
      data: { passwordHash },
    }),
    prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: 'STAFF_PASSWORD_CHANGED',
        targetRollNumber: null,
        details: { username: user.username },
      },
    }),
  ]);

  res.json({ ok: true, message: 'Password updated successfully.' });
});

export default router;
