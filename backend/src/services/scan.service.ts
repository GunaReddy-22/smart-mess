import { MealType, MessId, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { redis, RedisKeys } from '../lib/redis';
import { env } from '../config/env';
import { AssignedMessType } from '../types/auth';

export const RECENT_SCAN_DEBOUNCE_SECONDS = 15;

export interface ActiveMealWindow {
  mealType: MealType;
  startTime: string;
  endTime: string;
}

export interface ScanValidationResult {
  httpStatus: number;
  code:
    | 'ENTRY_GRANTED'
    | 'RECENTLY_SCANNED'
    | 'ALREADY_EATEN'
    | 'WRONG_MESS'
    | 'ACCOUNT_INACTIVE'
    | 'MEAL_WINDOW_CLOSED'
    | 'INVALID_QR';
  message: string;
  student?: {
    rollNumber: string;
    name: string;
    allottedMess: MessId;
    photoUrl: string | null;
    status: string;
  };
  mealType?: MealType;
  messId?: MessId;
  scannedAt?: string;
  originalScannedAt?: string;
  actualMess?: MessId;
  nextMealOpens?: string;
  liveCount?: number;
}

/**
 * Returns campus local date (YYYY-MM-DD) and current HH:MM time string.
 */
export function getCampusDateTime(now: Date = new Date()): { date: string; hhmm: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: env.campusTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const hhmm = `${get('hour')}:${get('minute')}`;
  return { date, hhmm };
}

export function formatCampusTime(isoOrDate: Date | string): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: env.campusTimezone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/**
 * Finds the currently active meal window in campus local time, plus the next upcoming window.
 */
export async function resolveMealWindow(now: Date = new Date()): Promise<{
  date: string;
  hhmm: string;
  active: ActiveMealWindow | null;
  next: ActiveMealWindow | null;
}> {
  const { date, hhmm } = getCampusDateTime(now);
  const windows = await prisma.messConfig.findMany({
    where: { isActive: true },
    orderBy: { startTime: 'asc' },
  });

  let active: ActiveMealWindow | null = null;
  let next: ActiveMealWindow | null = null;

  for (const w of windows) {
    if (hhmm >= w.startTime && hhmm <= w.endTime) {
      active = { mealType: w.mealType, startTime: w.startTime, endTime: w.endTime };
      break;
    }
    if (!next && hhmm < w.startTime) {
      next = { mealType: w.mealType, startTime: w.startTime, endTime: w.endTime };
    }
  }

  if (!next && windows.length > 0) {
    next = {
      mealType: windows[0].mealType,
      startTime: windows[0].startTime,
      endTime: windows[0].endTime,
    };
  }

  return { date, hhmm, active, next };
}

/**
 * Six-step server-side scan validation (Spec Section 5.1).
 * Target latency: <150 ms via indexed lookups and Redis scan sets.
 */
export async function executeSixStepScanValidation(params: {
  qrToken?: string;
  rollNumber?: string;
  manualOverride?: boolean;
  vendorId: string;
  vendorAssignedMess: AssignedMessType;
  now?: Date;
}): Promise<ScanValidationResult> {
  const now = params.now ?? new Date();

  // STEP 1: Meal window check
  const { date, active, next } = await resolveMealWindow(now);
  if (!active) {
    const nextLabel = next
      ? `${capitalize(next.mealType)} opens at ${formatHHMM(next.startTime)}`
      : 'No active meal window configured';
    return {
      httpStatus: 403,
      code: 'MEAL_WINDOW_CLOSED',
      message: nextLabel,
      nextMealOpens: nextLabel,
    };
  }

  // STEP 2: Token or manual roll-number resolution (with guest coupon fallback for QR scans)
  const student = params.manualOverride
    ? await prisma.student.findUnique({
        where: { rollNumber: (params.rollNumber ?? '').trim().toUpperCase() },
      })
    : await prisma.student.findUnique({
        where: { qrToken: (params.qrToken ?? '').trim() },
      });

  if (!student && !params.manualOverride && params.qrToken) {
    const guestResult = await validateAndRedeemGuestCoupon({
      couponToken: params.qrToken.trim(),
      date,
      activeMeal: active.mealType,
      vendorAssignedMess: params.vendorAssignedMess,
      now,
    });
    if (guestResult) return guestResult;
  }

  if (!student) {
    return {
      httpStatus: 404,
      code: 'INVALID_QR',
      message: params.manualOverride ? 'Roll number not found in hostel roster' : 'Not a valid pass',
    };
  }

  const studentSummary = {
    rollNumber: student.rollNumber,
    name: student.name,
    allottedMess: student.allottedMess,
    photoUrl: student.photoUrl,
    status: student.status,
  };

  // STEP 3: Account status check
  if (student.status !== 'ACTIVE') {
    return {
      httpStatus: 403,
      code: 'ACCOUNT_INACTIVE',
      message: student.status === 'REBATE' ? 'Account is on rebate' : 'Account is suspended',
      student: studentSummary,
    };
  }

  // STEP 4: Mess allotment check (mess-scoped vendor enforcement)
  if (params.vendorAssignedMess !== 'ALL' && student.allottedMess !== params.vendorAssignedMess) {
    const messName = student.allottedMess === 'MESS_A' ? 'Mess A' : 'Mess B';
    return {
      httpStatus: 403,
      code: 'WRONG_MESS',
      message: `Allotted to ${messName}`,
      actualMess: student.allottedMess,
      student: studentSummary,
    };
  }

  const targetMess: MessId =
    params.vendorAssignedMess === 'ALL' ? student.allottedMess : (params.vendorAssignedMess as MessId);
  const scanSetKey = RedisKeys.mealScanSet(date, active.mealType);

  // STEP 5: Atomic duplicate meal check (Redis pre-check + DB compound unique index)
  const alreadyInRedis = await redis.sismember(scanSetKey, student.rollNumber).catch(() => 0);
  if (alreadyInRedis === 1) {
    const existingLog = await prisma.mealLog.findUnique({
      where: {
        unique_student_meal_per_day: {
          rollNumber: student.rollNumber,
          date,
          mealType: active.mealType,
        },
      },
    });
    if (existingLog) {
      return buildDuplicateResponse(existingLog.scannedAt, active.mealType, studentSummary, now);
    }
  }

  // STEP 6: Atomic commit to meal_logs + Redis headcount increment
  try {
    const created = await prisma.mealLog.create({
      data: {
        studentId: student.id,
        rollNumber: student.rollNumber,
        messId: targetMess,
        date,
        mealType: active.mealType,
        scannedByVendorId: params.vendorId,
        manualOverride: Boolean(params.manualOverride),
        scannedAt: now,
      },
    });

    if (params.manualOverride) {
      await prisma.auditLog.create({
        data: {
          actorId: params.vendorId,
          action: 'MANUAL_OVERRIDE_ENTRY',
          targetRollNumber: student.rollNumber,
          details: {
            messId: targetMess,
            date,
            mealType: active.mealType,
            scannedAt: created.scannedAt.toISOString(),
          },
        },
      });
    }

    // Update Redis scan set & live headcount (best-effort, DB is source of truth)
    const countKey = `headcount:${date}:${active.mealType}:${targetMess}`;
    const pipeline = redis.multi();
    pipeline.sadd(scanSetKey, student.rollNumber);
    pipeline.expire(scanSetKey, 86400);
    pipeline.incr(countKey);
    pipeline.expire(countKey, 86400);
    const results = await pipeline.exec().catch(() => null);
    const liveCount = results && typeof results[2]?.[1] === 'number' ? (results[2][1] as number) : undefined;

    return {
      httpStatus: 200,
      code: 'ENTRY_GRANTED',
      message: `${targetMess === 'MESS_A' ? 'Mess A' : 'Mess B'} · ${capitalize(active.mealType)} · ${formatCampusTime(created.scannedAt)}`,
      student: studentSummary,
      mealType: active.mealType,
      messId: targetMess,
      scannedAt: created.scannedAt.toISOString(),
      liveCount,
    };
  } catch (err) {
    // Handle concurrent race condition caught by PostgreSQL compound unique index
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const existingLog = await prisma.mealLog.findUnique({
        where: {
          unique_student_meal_per_day: {
            rollNumber: student.rollNumber,
            date,
            mealType: active.mealType,
          },
        },
      });
      if (existingLog) {
        return buildDuplicateResponse(existingLog.scannedAt, active.mealType, studentSummary, now);
      }
    }
    throw err;
  }
}

function buildDuplicateResponse(
  existingScannedAt: Date,
  mealType: MealType,
  studentSummary: NonNullable<ScanValidationResult['student']>,
  now: Date
): ScanValidationResult {
  const elapsedSeconds = (now.getTime() - existingScannedAt.getTime()) / 1000;
  if (elapsedSeconds >= 0 && elapsedSeconds <= RECENT_SCAN_DEBOUNCE_SECONDS) {
    return {
      httpStatus: 200,
      code: 'RECENTLY_SCANNED',
      message: 'Student was admitted seconds ago',
      student: studentSummary,
      mealType,
      originalScannedAt: existingScannedAt.toISOString(),
    };
  }

  return {
    httpStatus: 409,
    code: 'ALREADY_EATEN',
    message: `${capitalize(mealType)} entry at ${formatCampusTime(existingScannedAt)} today`,
    student: studentSummary,
    mealType,
    originalScannedAt: existingScannedAt.toISOString(),
  };
}

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

function formatHHMM(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

async function validateAndRedeemGuestCoupon(params: {
  couponToken: string;
  date: string;
  activeMeal: MealType;
  vendorAssignedMess: AssignedMessType;
  now: Date;
}): Promise<ScanValidationResult | null> {
  const coupon = await prisma.guestCoupon.findUnique({
    where: { couponToken: params.couponToken },
  });
  if (!coupon) return null;

  const guestSummary = {
    rollNumber: `GUEST · ${coupon.hostRollNumber}`,
    name: 'Guest Pass',
    allottedMess: coupon.issuedForMess,
    photoUrl: null,
    status: coupon.status,
  };

  if (coupon.status === 'REDEEMED') {
    return {
      httpStatus: 409,
      code: 'ALREADY_EATEN',
      message: coupon.redeemedAt
        ? `Guest pass used at ${formatCampusTime(coupon.redeemedAt)}`
        : 'Guest pass already redeemed',
      student: guestSummary,
      mealType: coupon.mealType,
    };
  }

  if (coupon.status === 'EXPIRED') {
    return {
      httpStatus: 403,
      code: 'ACCOUNT_INACTIVE',
      message: 'Guest pass expired or revoked',
      student: guestSummary,
    };
  }

  if (coupon.validDate !== params.date || coupon.mealType !== params.activeMeal) {
    return {
      httpStatus: 403,
      code: 'MEAL_WINDOW_CLOSED',
      message: `Valid only for ${coupon.validDate} ${capitalize(coupon.mealType)}`,
      student: guestSummary,
    };
  }

  if (params.vendorAssignedMess !== 'ALL' && coupon.issuedForMess !== params.vendorAssignedMess) {
    const messName = coupon.issuedForMess === 'MESS_A' ? 'Mess A' : 'Mess B';
    return {
      httpStatus: 403,
      code: 'WRONG_MESS',
      message: `Allotted to ${messName}`,
      actualMess: coupon.issuedForMess,
      student: guestSummary,
    };
  }

  const claimed = await prisma.guestCoupon.updateMany({
    where: { id: coupon.id, status: 'ISSUED' },
    data: { status: 'REDEEMED', redeemedAt: params.now },
  });

  if (claimed.count === 0) {
    return {
      httpStatus: 409,
      code: 'ALREADY_EATEN',
      message: 'Guest pass already redeemed',
      student: guestSummary,
    };
  }

  const countKey = `headcount:${params.date}:${params.activeMeal}:${coupon.issuedForMess}`;
  const liveCount = await redis.incr(countKey).catch(() => undefined);
  if (liveCount !== undefined) {
    await redis.expire(countKey, 86400).catch(() => undefined);
  }

  return {
    httpStatus: 200,
    code: 'ENTRY_GRANTED',
    message: `Guest · ${coupon.issuedForMess === 'MESS_A' ? 'Mess A' : 'Mess B'} · ${capitalize(params.activeMeal)}`,
    student: guestSummary,
    mealType: params.activeMeal,
    messId: coupon.issuedForMess,
    scannedAt: params.now.toISOString(),
    liveCount,
  };
}
