import { Request, Response, NextFunction, CookieOptions } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { StaffJwtPayload, StaffRoleType, StudentJwtPayload } from '../types/auth';

export const STAFF_COOKIE_NAME = 'messpass_staff_session';
export const STUDENT_COOKIE_NAME = 'messpass_student_session';

export function buildSessionCookieOptions(maxAgeMs: number): CookieOptions {
  return {
    httpOnly: true,
    secure: env.cookieSameSite === 'none' ? true : env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function signStaffToken(payload: Omit<StaffJwtPayload, 'type'>): string {
  return jwt.sign({ ...payload, type: 'STAFF' }, env.jwtSecret, {
    expiresIn: '8h',
  });
}

export function signStudentToken(payload: Omit<StudentJwtPayload, 'type'>): string {
  return jwt.sign({ ...payload, type: 'STUDENT' }, env.jwtSecret, {
    expiresIn: '7d',
  });
}

/**
 * Verifies the signed HTTP-only staff session cookie (or Authorization Bearer fallback)
 * and enforces role-based access control (OCW_ADMIN vs VENDOR).
 */
export function requireStaffRole(...allowedRoles: StaffRoleType[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = extractToken(req, STAFF_COOKIE_NAME);
    if (!token) {
      res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Staff sign-in required.' });
      return;
    }

    try {
      const decoded = jwt.verify(token, env.jwtSecret) as StaffJwtPayload;
      if (decoded.type !== 'STAFF') {
        res.status(403).json({ error: 'FORBIDDEN', message: 'Invalid staff session.' });
        return;
      }

      const staffUser = await prisma.staffUser.findUnique({
        where: { id: decoded.sub },
        select: { id: true, username: true, role: true, assignedMess: true, isActive: true },
      });

      if (!staffUser || !staffUser.isActive) {
        res.status(401).json({
          error: 'ACCOUNT_DISABLED',
          message: 'Your staff account has been deactivated or removed.',
        });
        return;
      }

      if (allowedRoles.length > 0 && !allowedRoles.includes(staffUser.role)) {
        res.status(403).json({
          error: 'INSUFFICIENT_ROLE',
          message: 'Your account does not have access to this resource.',
        });
        return;
      }

      req.staff = {
        sub: staffUser.id,
        id: staffUser.id,
        username: staffUser.username,
        role: staffUser.role,
        assignedMess: staffUser.assignedMess,
        type: 'STAFF',
      } as StaffJwtPayload;
      next();
    } catch {
      res.status(401).json({ error: 'SESSION_EXPIRED', message: 'Session expired. Please sign in again.' });
    }
  };
}

/**
 * Verifies the signed HTTP-only student session cookie issued after OTP verification.
 */
export function requireStudentSession(req: Request, res: Response, next: NextFunction): void {
  const token = extractToken(req, STUDENT_COOKIE_NAME);
  if (!token) {
    res.status(401).json({ error: 'AUTH_REQUIRED', message: 'Please verify your college email to continue.' });
    return;
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret) as StudentJwtPayload;
    if (decoded.type !== 'STUDENT') {
      res.status(403).json({ error: 'FORBIDDEN', message: 'Invalid student session.' });
      return;
    }

    req.student = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'SESSION_EXPIRED', message: 'Session expired. Request a new code.' });
  }
}

function extractToken(req: Request, cookieName: string): string | undefined {
  const fromCookie = req.cookies?.[cookieName];
  if (typeof fromCookie === 'string' && fromCookie.length > 0) {
    return fromCookie;
  }
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return undefined;
}
