import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { ApprovalStatus, CouponStatus, MealType, MessId, StudentStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { requireStaffRole, requireStudentSession } from '../middleware/auth';
import { getCampusDateTime } from '../services/scan.service';

const router = Router();

// ============================================================================
// Student Extended Endpoints (Spec Section 9)
// ============================================================================

const rebateSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(3).max(300),
});

/**
 * POST /api/student/rebate
 * Submits a planned leave/rebate period and prevents overlapping approved date ranges.
 */
router.post('/student/rebate', requireStudentSession, async (req, res) => {
  const parsed = rebateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Provide valid startDate, endDate, and reason.' });
    return;
  }

  const { startDate, endDate, reason } = parsed.data;
  if (endDate < startDate) {
    res.status(400).json({ error: 'INVALID_RANGE', message: 'End date must be on or after start date.' });
    return;
  }

  const overlapping = await prisma.rebateRequest.findFirst({
    where: {
      studentId: req.student!.sub,
      approvalStatus: { in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED] },
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
  });

  if (overlapping) {
    res.status(409).json({
      error: 'OVERLAPPING_REBATE',
      message: 'You already have a rebate request overlapping these dates.',
    });
    return;
  }

  const created = await prisma.rebateRequest.create({
    data: {
      studentId: req.student!.sub,
      startDate,
      endDate,
      reason,
      approvalStatus: ApprovalStatus.PENDING,
    },
  });

  res.status(201).json({ rebate: created });
});

/**
 * GET /api/student/rebates
 * Lists the signed-in student's own rebate requests.
 */
router.get('/student/rebates', requireStudentSession, async (req, res) => {
  const rebates = await prisma.rebateRequest.findMany({
    where: { studentId: req.student!.sub },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  res.json({ rebates });
});

/**
 * POST /api/student/rebate/cancel
 * Early return: cancels active rebate and restores ACTIVE status from the next meal window (UI Spec p.15 & Section 8.3).
 */
router.post('/student/rebate/cancel', requireStudentSession, async (req, res) => {
  const studentId = req.student!.sub;

  await prisma.$transaction([
    prisma.rebateRequest.updateMany({
      where: {
        studentId,
        approvalStatus: { in: [ApprovalStatus.PENDING, ApprovalStatus.APPROVED] },
      },
      data: { approvalStatus: ApprovalStatus.CANCELLED },
    }),
    prisma.student.update({
      where: { id: studentId },
      data: { status: 'ACTIVE' },
    }),
  ]);

  res.json({ ok: true, message: 'Rebate cancelled. Mess entry is restored for the next meal window.' });
});

const optOutSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER']),
  cancel: z.boolean().optional().default(false),
});

/**
 * POST /api/student/opt-out
 * Marks or unmarks an upcoming meal as skipped before preparation cutoff (Section 8.5 & 9).
 */
router.post('/student/opt-out', requireStudentSession, async (req, res) => {
  const parsed = optOutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid meal opt-out request.' });
    return;
  }

  const student = await prisma.student.findUnique({ where: { id: req.student!.sub } });
  if (!student) {
    res.status(404).json({ error: 'STUDENT_NOT_FOUND', message: 'Student not found.' });
    return;
  }

  const targetDate = parsed.data.date ?? getCampusDateTime().date;

  if (parsed.data.cancel) {
    await prisma.mealOptOut.deleteMany({
      where: {
        studentId: student.id,
        date: targetDate,
        mealType: parsed.data.mealType,
      },
    });
    res.json({ ok: true, skipped: false });
    return;
  }

  const record = await prisma.mealOptOut.upsert({
    where: {
      unique_student_opt_out: {
        studentId: student.id,
        date: targetDate,
        mealType: parsed.data.mealType,
      },
    },
    create: {
      studentId: student.id,
      messId: student.allottedMess,
      date: targetDate,
      mealType: parsed.data.mealType,
    },
    update: {},
  });

  res.json({ ok: true, skipped: true, optOut: record });
});

const feedbackSchema = z.object({
  mealLogId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
  photoUrl: z.string().url().optional(),
  reportIssue: z.boolean().optional().default(false),
});

/**
 * POST /api/student/feedback
 * Verified diners only: confirms a meal_logs record exists for this student before saving (Section 8.6 & 9).
 */
router.post('/student/feedback', requireStudentSession, async (req, res) => {
  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Provide a valid mealLogId and rating (1 to 5).' });
    return;
  }

  const mealLog = await prisma.mealLog.findFirst({
    where: { id: parsed.data.mealLogId, studentId: req.student!.sub },
  });

  if (!mealLog) {
    res.status(403).json({
      error: 'UNVERIFIED_DINER',
      message: 'You can only rate a meal that has a confirmed scan entry.',
    });
    return;
  }

  const feedback = await prisma.mealFeedback.upsert({
    where: { mealLogId: mealLog.id },
    create: {
      mealLogId: mealLog.id,
      studentId: req.student!.sub,
      messId: mealLog.messId,
      rating: parsed.data.rating,
      comment: parsed.data.comment ?? null,
      photoUrl: parsed.data.photoUrl ?? null,
      ticketStatus: parsed.data.reportIssue ? 'OPEN' : 'NONE',
    },
    update: {
      rating: parsed.data.rating,
      comment: parsed.data.comment ?? null,
    },
  });

  res.status(201).json({ feedback });
});

// ============================================================================
// OCW Admin Extended Endpoints: Guest Coupons & Date Overrides (Spec Section 9 & UI p.21)
// ============================================================================

const guestCouponSchema = z.object({
  issuedForMess: z.enum(['MESS_A', 'MESS_B']),
  validDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mealType: z.enum(['BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER']),
  hostRollNumber: z.string().trim().min(2),
  quantity: z.number().int().min(1).max(20).default(1),
});

/**
 * POST /api/admin/guest-coupon
 * Generates one or more single-use guest QR pass tokens for a specific mess, date, and meal.
 */
router.post('/admin/guest-coupon', requireStaffRole('OCW_ADMIN'), async (req, res) => {
  const parsed = guestCouponSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid guest coupon request.' });
    return;
  }

  const { issuedForMess, validDate, mealType, hostRollNumber, quantity } = parsed.data;
  const created = await prisma.$transaction(async (tx) => {
    const coupons = [];
    for (let i = 0; i < quantity; i++) {
      const c = await tx.guestCoupon.create({
        data: {
          couponToken: crypto.randomUUID(),
          issuedForMess: issuedForMess as MessId,
          validDate,
          mealType: mealType as MealType,
          hostRollNumber: hostRollNumber.toUpperCase(),
        },
      });
      coupons.push(c);
    }

    await tx.auditLog.create({
      data: {
        actorId: req.staff!.sub,
        action: 'GUEST_COUPON_ISSUED',
        targetRollNumber: hostRollNumber.toUpperCase(),
        details: { issuedForMess, validDate, mealType, quantity },
      },
    });

    return coupons;
  });

  res.status(201).json({ coupons: created });
});

const dateOverrideSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(2).max(120),
  changes: z.array(
    z.object({
      mealType: z.enum(['BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER']),
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
      endTime: z.string().regex(/^\d{2}:\d{2}$/),
      isActive: z.boolean(),
    })
  ),
});

router.get('/admin/date-overrides', requireStaffRole('OCW_ADMIN'), async (_req, res) => {
  const overrides = await prisma.dateOverride.findMany({ orderBy: { date: 'asc' } });
  res.json({ overrides });
});

router.post('/admin/date-overrides', requireStaffRole('OCW_ADMIN'), async (req, res) => {
  const parsed = dateOverrideSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid date override payload.' });
    return;
  }

  const override = await prisma.dateOverride.upsert({
    where: { date: parsed.data.date },
    create: {
      date: parsed.data.date,
      reason: parsed.data.reason,
      changes: parsed.data.changes,
      updatedById: req.staff!.sub,
    },
    update: {
      reason: parsed.data.reason,
      changes: parsed.data.changes,
      updatedById: req.staff!.sub,
    },
  });

  res.status(201).json({ override });
});

router.delete('/admin/date-overrides/:id', requireStaffRole('OCW_ADMIN'), async (req, res) => {
  await prisma.dateOverride.delete({ where: { id: req.params.id } });
  res.json({ ok: true });
});

// ============================================================================
// OCW Admin Rebate Approval Queue & Daily Status Sync
// ============================================================================

/**
 * GET /api/admin/rebates
 */
router.get('/admin/rebates', requireStaffRole('OCW_ADMIN'), async (req, res) => {
  const statusParam = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
  const where =
    statusParam === 'PENDING' ||
    statusParam === 'APPROVED' ||
    statusParam === 'REJECTED' ||
    statusParam === 'CANCELLED'
      ? { approvalStatus: statusParam as ApprovalStatus }
      : {};

  const [rebates, pendingCount] = await Promise.all([
    prisma.rebateRequest.findMany({
      where,
      orderBy: [{ approvalStatus: 'asc' }, { createdAt: 'desc' }],
      take: 100,
      include: {
        student: {
          select: { rollNumber: true, name: true, allottedMess: true, status: true },
        },
        reviewedBy: { select: { username: true } },
      },
    }),
    prisma.rebateRequest.count({ where: { approvalStatus: ApprovalStatus.PENDING } }),
  ]);

  res.json({
    pendingCount,
    today: getCampusDateTime().date,
    rebates: rebates.map((r) => ({
      id: r.id,
      studentId: r.studentId,
      rollNumber: r.student.rollNumber,
      studentName: r.student.name,
      allottedMess: r.student.allottedMess,
      studentStatus: r.student.status,
      startDate: r.startDate,
      endDate: r.endDate,
      reason: r.reason,
      approvalStatus: r.approvalStatus,
      reviewedBy: r.reviewedBy?.username ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

const rebateDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
});

/**
 * PATCH /api/admin/rebates/:id
 * Approves or rejects a student's rebate request.
 * If approved and today's campus date is within [startDate, endDate], pauses the student's pass immediately.
 */
router.patch('/admin/rebates/:id', requireStaffRole('OCW_ADMIN'), async (req, res) => {
  const parsed = rebateDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Decision must be APPROVED or REJECTED.' });
    return;
  }

  const existing = await prisma.rebateRequest.findUnique({
    where: { id: req.params.id },
    include: { student: { select: { id: true, rollNumber: true, status: true } } },
  });

  if (!existing) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Rebate request not found.' });
    return;
  }

  if (existing.approvalStatus !== ApprovalStatus.PENDING) {
    res.status(409).json({
      error: 'ALREADY_REVIEWED',
      message: `This rebate request is already ${existing.approvalStatus.toLowerCase()}.`,
    });
    return;
  }

  const today = getCampusDateTime().date;
  const shouldActivateRebateNow =
    parsed.data.decision === 'APPROVED' &&
    existing.startDate <= today &&
    existing.endDate >= today &&
    existing.student.status !== StudentStatus.SUSPENDED;

  const updated = await prisma.$transaction(async (tx) => {
    const rev = await tx.rebateRequest.update({
      where: { id: existing.id },
      data: {
        approvalStatus: parsed.data.decision as ApprovalStatus,
        reviewedById: req.staff!.sub,
      },
    });

    if (shouldActivateRebateNow) {
      await tx.student.update({
        where: { id: existing.student.id },
        data: { status: StudentStatus.REBATE },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: req.staff!.sub,
        action: parsed.data.decision === 'APPROVED' ? 'REBATE_APPROVED' : 'REBATE_REJECTED',
        targetRollNumber: existing.student.rollNumber,
        details: {
          rebateId: existing.id,
          startDate: existing.startDate,
          endDate: existing.endDate,
          appliedImmediately: shouldActivateRebateNow,
        },
      },
    });

    return rev;
  });

  res.json({ rebate: updated, appliedImmediately: shouldActivateRebateNow });
});

/**
 * POST /api/admin/rebates/sync-today
 * Activates REBATE for approved leaves covering today, and restores ACTIVE for students
 * whose approved rebate ended before today (never changes SUSPENDED students).
 */
router.post('/admin/rebates/sync-today', requireStaffRole('OCW_ADMIN'), async (req, res) => {
  const today = getCampusDateTime().date;

  const [dueToday, activeRebateStudents] = await Promise.all([
    prisma.rebateRequest.findMany({
      where: {
        approvalStatus: ApprovalStatus.APPROVED,
        startDate: { lte: today },
        endDate: { gte: today },
      },
      select: { studentId: true },
    }),
    prisma.student.findMany({
      where: { status: StudentStatus.REBATE },
      select: { id: true },
    }),
  ]);

  const dueIds = new Set(dueToday.map((d) => d.studentId));
  const expiredCandidates = activeRebateStudents.filter((s) => !dueIds.has(s.id)).map((s) => s.id);

  // Only auto-restore students who actually had an approved rebate that ended (leave manual rebates alone)
  const endedApproved = expiredCandidates.length
    ? await prisma.rebateRequest.findMany({
        where: {
          studentId: { in: expiredCandidates },
          approvalStatus: ApprovalStatus.APPROVED,
          endDate: { lt: today },
        },
        select: { studentId: true },
      })
    : [];

  const restoreIds = Array.from(new Set(endedApproved.map((e) => e.studentId)));

  const [activated, restored] = await prisma.$transaction([
    prisma.student.updateMany({
      where: {
        id: { in: Array.from(dueIds) },
        status: StudentStatus.ACTIVE,
      },
      data: { status: StudentStatus.REBATE },
    }),
    prisma.student.updateMany({
      where: {
        id: { in: restoreIds },
        status: StudentStatus.REBATE,
      },
      data: { status: StudentStatus.ACTIVE },
    }),
  ]);

  await prisma.auditLog.create({
    data: {
      actorId: req.staff!.sub,
      action: 'REBATE_DATE_SYNC',
      targetRollNumber: null,
      details: { date: today, pausedCount: activated.count, restoredCount: restored.count },
    },
  });

  res.json({
    date: today,
    pausedCount: activated.count,
    restoredCount: restored.count,
    message: `Synced for ${today}: ${activated.count} paused for rebate, ${restored.count} restored to active.`,
  });
});

// ============================================================================
// OCW Admin Guest Pass List & Revocation
// ============================================================================

/**
 * GET /api/admin/guest-coupons
 */
router.get('/admin/guest-coupons', requireStaffRole('OCW_ADMIN'), async (_req, res) => {
  const coupons = await prisma.guestCoupon.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  res.json({
    coupons: coupons.map((c) => ({
      ...c,
      redeemedAt: c.redeemedAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    })),
  });
});

/**
 * PATCH /api/admin/guest-coupons/:id/revoke
 */
router.patch('/admin/guest-coupons/:id/revoke', requireStaffRole('OCW_ADMIN'), async (req, res) => {
  const existing = await prisma.guestCoupon.findUnique({ where: { id: req.params.id } });
  if (!existing) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Guest coupon not found.' });
    return;
  }
  if (existing.status !== CouponStatus.ISSUED) {
    res.status(409).json({
      error: 'CANNOT_REVOKE',
      message: `Coupon is already ${existing.status.toLowerCase()}.`,
    });
    return;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const c = await tx.guestCoupon.update({
      where: { id: existing.id },
      data: { status: CouponStatus.EXPIRED },
    });
    await tx.auditLog.create({
      data: {
        actorId: req.staff!.sub,
        action: 'GUEST_COUPON_REVOKED',
        targetRollNumber: existing.hostRollNumber,
        details: { couponId: existing.id, validDate: existing.validDate, mealType: existing.mealType },
      },
    });
    return c;
  });

  res.json({ coupon: updated });
});

// ============================================================================
// OCW Kitchen Prep Forecast (Opt-outs) & Diner Feedback / Hygiene Tickets
// ============================================================================

/**
 * GET /api/admin/operations/forecast
 */
router.get('/admin/operations/forecast', requireStaffRole('OCW_ADMIN'), async (req, res) => {
  const date =
    typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : getCampusDateTime().date;

  const [studentCounts, optOuts, guestCounts] = await Promise.all([
    prisma.student.groupBy({
      by: ['allottedMess', 'status'],
      _count: { id: true },
    }),
    prisma.mealOptOut.groupBy({
      by: ['messId', 'mealType'],
      where: { date },
      _count: { id: true },
    }),
    prisma.guestCoupon.groupBy({
      by: ['issuedForMess', 'mealType'],
      where: { validDate: date, status: { in: [CouponStatus.ISSUED, CouponStatus.REDEEMED] } },
      _count: { id: true },
    }),
  ]);

  const meals: MealType[] = ['BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER'];
  const messes: MessId[] = ['MESS_A', 'MESS_B'];

  const forecast = messes.map((messId) => {
    const active = studentCounts
      .filter((g) => g.allottedMess === messId && g.status === 'ACTIVE')
      .reduce((sum, g) => sum + g._count.id, 0);
    const rebate = studentCounts
      .filter((g) => g.allottedMess === messId && g.status === 'REBATE')
      .reduce((sum, g) => sum + g._count.id, 0);

    return {
      messId,
      activeStudents: active,
      onRebate: rebate,
      meals: meals.map((mealType) => {
        const optedOut =
          optOuts.find((o) => o.messId === messId && o.mealType === mealType)?._count.id ?? 0;
        const guestPasses =
          guestCounts.find((g) => g.issuedForMess === messId && g.mealType === mealType)?._count.id ?? 0;
        return {
          mealType,
          optedOut,
          guestPasses,
          expectedPlates: Math.max(0, active - optedOut) + guestPasses,
        };
      }),
    };
  });

  res.json({ date, forecast });
});

/**
 * GET /api/admin/feedback
 */
router.get('/admin/feedback', requireStaffRole('OCW_ADMIN'), async (_req, res) => {
  const [items, avgGroups] = await Promise.all([
    prisma.mealFeedback.findMany({
      orderBy: { createdAt: 'desc' },
      take: 60,
      include: {
        student: { select: { rollNumber: true, name: true } },
        mealLog: { select: { date: true, mealType: true } },
      },
    }),
    prisma.mealFeedback.groupBy({
      by: ['messId'],
      _avg: { rating: true },
      _count: { id: true },
    }),
  ]);

  res.json({
    averages: avgGroups.map((a) => ({
      messId: a.messId,
      avgRating: a._avg.rating ? Number(a._avg.rating.toFixed(2)) : null,
      count: a._count.id,
    })),
    feedbacks: items.map((f) => ({
      id: f.id,
      messId: f.messId,
      rating: f.rating,
      comment: f.comment,
      ticketStatus: f.ticketStatus,
      rollNumber: f.student.rollNumber,
      studentName: f.student.name,
      mealDate: f.mealLog.date,
      mealType: f.mealLog.mealType,
      createdAt: f.createdAt.toISOString(),
    })),
  });
});

const patchFeedbackSchema = z.object({
  ticketStatus: z.enum(['NONE', 'OPEN', 'IN_PROGRESS', 'RESOLVED']),
});

/**
 * PATCH /api/admin/feedback/:id
 */
router.patch('/admin/feedback/:id', requireStaffRole('OCW_ADMIN'), async (req, res) => {
  const parsed = patchFeedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid ticket status.' });
    return;
  }

  const updated = await prisma.mealFeedback.update({
    where: { id: req.params.id },
    data: { ticketStatus: parsed.data.ticketStatus },
  });

  await prisma.auditLog.create({
    data: {
      actorId: req.staff!.sub,
      action: 'FEEDBACK_TICKET_UPDATED',
      targetRollNumber: null,
      details: { feedbackId: updated.id, ticketStatus: updated.ticketStatus },
    },
  });

  res.json({ feedback: updated });
});

export default router;
