import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { AssignedMessScope, MealType, MessId, Prisma, StaffRole, StudentStatus } from '@prisma/client';
import { requireStaffRole } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { formatCampusTime, getCampusDateTime, resolveMealWindow } from '../services/scan.service';
import { buildBillingSummary, generateBillingWorkbook } from '../services/report.service';
import { broadcastHeadcountEvent } from '../lib/ws';

const router = Router();
router.use(requireStaffRole('OCW_ADMIN'));

/**
 * GET /api/admin/overview
 * Live side-by-side Mess A & Mess B headcount, 5-minute buckets, latest entries, and Needs Review alerts.
 */
router.get('/overview', async (_req, res) => {
  const { date, active, next } = await resolveMealWindow();
  const mealType = active?.mealType ?? next?.mealType ?? MealType.DINNER;

  const [studentGroups, todayLogs, latestEntries, offlineConflicts] = await Promise.all([
    prisma.student.groupBy({
      by: ['allottedMess', 'status'],
      _count: { id: true },
    }),
    prisma.mealLog.findMany({
      where: { date, mealType },
      orderBy: { scannedAt: 'asc' },
      select: { messId: true, scannedAt: true, manualOverride: true },
    }),
    prisma.mealLog.findMany({
      where: { date },
      orderBy: { scannedAt: 'desc' },
      take: 10,
      include: { student: { select: { name: true, rollNumber: true } } },
    }),
    prisma.auditLog.count({
      where: {
        action: 'OFFLINE_CONFLICT',
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    }),
  ]);

  const buildMessSummary = (messId: MessId) => {
    const allotted = studentGroups
      .filter((g) => g.allottedMess === messId)
      .reduce((sum, g) => sum + g._count.id, 0);
    const onRebate = studentGroups
      .filter((g) => g.allottedMess === messId && g.status === 'REBATE')
      .reduce((sum, g) => sum + g._count.id, 0);
    const logs = todayLogs.filter((l) => l.messId === messId);
    const manualCount = logs.filter((l) => l.manualOverride).length;

    // 10 buckets of 5 minutes from meal window start
    const buckets: Array<{ label: string; count: number }> = [];
    const windowStart = active?.startTime ?? '20:00';
    const [startH, startM] = windowStart.split(':').map(Number);
    for (let i = 0; i < 10; i++) {
      const totalMins = startH * 60 + startM + i * 5;
      const h = Math.floor(totalMins / 60) % 24;
      const m = totalMins % 60;
      const label = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      buckets.push({ label, count: 0 });
    }

    for (const l of logs) {
      const { hhmm } = getCampusDateTime(l.scannedAt);
      const [h, m] = hhmm.split(':').map(Number);
      const diff = h * 60 + m - (startH * 60 + startM);
      const idx = Math.floor(diff / 5);
      if (idx >= 0 && idx < buckets.length) {
        buckets[idx].count += 1;
      }
    }

    return {
      messId,
      entered: logs.length,
      allotted,
      onRebate,
      expected: Math.max(0, allotted - onRebate),
      manualCount,
      manualPercent: logs.length > 0 ? Number(((manualCount / logs.length) * 100).toFixed(1)) : 0,
      buckets,
    };
  };

  const messA = buildMessSummary(MessId.MESS_A);
  const messB = buildMessSummary(MessId.MESS_B);

  const needsReview: Array<{ type: string; title: string; detail: string }> = [];
  for (const m of [messA, messB]) {
    if (m.entered >= 10 && m.manualPercent > 5) {
      needsReview.push({
        type: 'MANUAL_THRESHOLD',
        title: `${m.messId === 'MESS_A' ? 'Mess A' : 'Mess B'} manual entries at ${m.manualPercent}%`,
        detail: `Limit is 5% per meal. ${m.manualCount} of ${m.entered} scans.`,
      });
    }
  }
  if (offlineConflicts > 0) {
    needsReview.push({
      type: 'OFFLINE_CONFLICT',
      title: `${offlineConflicts} offline ${offlineConflicts === 1 ? 'conflict' : 'conflicts'}`,
      detail: 'Same student scanned in two lanes while offline.',
    });
  }

  res.json({
    date,
    campusTime: formatCampusTime(new Date()),
    activeMeal: active,
    nextMeal: next,
    messA,
    messB,
    latestEntries: latestEntries.map((e) => ({
      id: e.id,
      time: formatCampusTime(e.scannedAt),
      studentName: e.student.name,
      rollNumber: e.rollNumber,
      messId: e.messId,
      entryType: e.manualOverride ? 'Manual' : 'QR scan',
    })),
    needsReview,
  });
});

const createStudentSchema = z.object({
  rollNumber: z
    .string()
    .trim()
    .min(3, 'Roll number must be at least 3 characters.')
    .max(32, 'Roll number is too long.'),
  name: z.string().trim().min(2, 'Full name is required.').max(120),
  collegeEmail: z.string().trim().email('Enter a valid college email address.'),
  allottedMess: z.enum(['MESS_A', 'MESS_B']),
  status: z.enum(['ACTIVE', 'REBATE', 'SUSPENDED']).optional().default('ACTIVE'),
});

/**
 * POST /api/admin/students
 * Manually adds a single student (e.g. mid-semester admission) and provisions a QR token.
 */
router.post('/students', async (req, res) => {
  const parsed = createStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid student details.',
    });
    return;
  }

  const rollNumber = parsed.data.rollNumber.toUpperCase();
  const collegeEmail = parsed.data.collegeEmail.toLowerCase();

  const [existingRoll, existingEmail] = await Promise.all([
    prisma.student.findUnique({ where: { rollNumber } }),
    prisma.student.findUnique({ where: { collegeEmail } }),
  ]);

  if (existingRoll) {
    res.status(409).json({
      error: 'ROLL_ALREADY_EXISTS',
      message: `Roll number ${rollNumber} already exists (${existingRoll.name}, status: ${existingRoll.status}). Select them from the list to edit or reactivate.`,
    });
    return;
  }

  if (existingEmail) {
    res.status(409).json({
      error: 'EMAIL_ALREADY_EXISTS',
      message: `Email ${collegeEmail} is already assigned to ${existingEmail.rollNumber}.`,
    });
    return;
  }

  const created = await prisma.$transaction(async (tx) => {
    const stu = await tx.student.create({
      data: {
        rollNumber,
        name: parsed.data.name,
        collegeEmail,
        allottedMess: parsed.data.allottedMess,
        status: parsed.data.status,
        qrToken: crypto.randomUUID(),
        isVerified: false,
      },
      select: {
        id: true,
        rollNumber: true,
        name: true,
        collegeEmail: true,
        allottedMess: true,
        status: true,
        isVerified: true,
        updatedAt: true,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: req.staff!.sub,
        action: 'STUDENT_ADDED_MANUAL',
        targetRollNumber: rollNumber,
        details: {
          name: stu.name,
          collegeEmail: stu.collegeEmail,
          allottedMess: stu.allottedMess,
          status: stu.status,
        },
      },
    });

    return stu;
  });

  res.status(201).json({ student: created });
});

const patchStudentSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  collegeEmail: z.string().trim().email().optional(),
  allottedMess: z.enum(['MESS_A', 'MESS_B']).optional(),
  status: z.enum(['ACTIVE', 'REBATE', 'SUSPENDED']).optional(),
  regenerateQr: z.boolean().optional(),
  invalidatePass: z.boolean().optional(),
});

/**
 * PATCH /api/admin/student/:roll
 * Updates student details, allottedMess, status (ACTIVE | REBATE | SUSPENDED),
 * regenerates qrToken, or performs single-student semester invalidation.
 */
router.patch('/student/:roll', async (req, res) => {
  const parsed = patchStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid student update payload.',
    });
    return;
  }

  const rollNumber = req.params.roll.trim().toUpperCase();
  const existing = await prisma.student.findUnique({ where: { rollNumber } });
  if (!existing) {
    res.status(404).json({ error: 'STUDENT_NOT_FOUND', message: `Student ${rollNumber} not found.` });
    return;
  }

  const updateData: {
    name?: string;
    collegeEmail?: string;
    allottedMess?: MessId;
    status?: StudentStatus;
    qrToken?: string;
    qrRegeneratedAt?: Date;
  } = {};
  const auditEvents: Array<{ action: string; details: Prisma.InputJsonValue }> = [];

  if (parsed.data.name && parsed.data.name !== existing.name) {
    updateData.name = parsed.data.name;
    auditEvents.push({
      action: 'STUDENT_DETAILS_UPDATED',
      details: { field: 'name', from: existing.name, to: parsed.data.name },
    });
  }

  if (parsed.data.collegeEmail) {
    const normalizedEmail = parsed.data.collegeEmail.toLowerCase();
    if (normalizedEmail !== existing.collegeEmail.toLowerCase()) {
      const emailOwner = await prisma.student.findUnique({ where: { collegeEmail: normalizedEmail } });
      if (emailOwner && emailOwner.rollNumber !== rollNumber) {
        res.status(409).json({
          error: 'EMAIL_ALREADY_EXISTS',
          message: `Email ${normalizedEmail} is already assigned to ${emailOwner.rollNumber}.`,
        });
        return;
      }
      updateData.collegeEmail = normalizedEmail;
      auditEvents.push({
        action: 'STUDENT_DETAILS_UPDATED',
        details: { field: 'collegeEmail', from: existing.collegeEmail, to: normalizedEmail },
      });
    }
  }

  if (parsed.data.allottedMess && parsed.data.allottedMess !== existing.allottedMess) {
    updateData.allottedMess = parsed.data.allottedMess;
    auditEvents.push({
      action: 'MESS_SWITCH',
      details: { from: existing.allottedMess, to: parsed.data.allottedMess },
    });
  }

  const targetStatus = parsed.data.invalidatePass ? StudentStatus.SUSPENDED : parsed.data.status;
  if (targetStatus && targetStatus !== existing.status) {
    updateData.status = targetStatus;
    auditEvents.push({
      action: parsed.data.invalidatePass ? 'STUDENT_INVALIDATED' : 'STATUS_CHANGE',
      details: { from: existing.status, to: targetStatus },
    });
  }

  if (parsed.data.regenerateQr || parsed.data.invalidatePass) {
    updateData.qrToken = crypto.randomUUID();
    updateData.qrRegeneratedAt = new Date();
    auditEvents.push({
      action: 'QR_REGENERATED',
      details: {
        reason: parsed.data.invalidatePass
          ? 'Pass invalidated by OCW admin (semester/exit)'
          : 'OCW admin rotated compromised or lost pass token',
      },
    });
  }

  const updated = await prisma.$transaction(async (tx) => {
    const stu = await tx.student.update({
      where: { rollNumber },
      data: updateData,
      select: {
        id: true,
        rollNumber: true,
        name: true,
        collegeEmail: true,
        allottedMess: true,
        status: true,
        isVerified: true,
        updatedAt: true,
      },
    });

    for (const ev of auditEvents) {
      await tx.auditLog.create({
        data: {
          actorId: req.staff!.sub,
          action: ev.action,
          targetRollNumber: rollNumber,
          details: ev.details,
        },
      });
    }

    return stu;
  });

  res.json({ student: updated, auditCount: auditEvents.length });
});

/**
 * DELETE /api/admin/student/:roll
 * Permanently removes a student ONLY if they have zero meal logs, rebates, opt-outs, swaps, or feedback.
 * Otherwise returns 409 instructing OCW to suspend/invalidate so billing records remain intact.
 */
router.delete('/student/:roll', async (req, res) => {
  const rollNumber = req.params.roll.trim().toUpperCase();
  const student = await prisma.student.findUnique({
    where: { rollNumber },
    include: {
      _count: {
        select: {
          mealLogs: true,
          rebateRequests: true,
          mealOptOuts: true,
          swapRequests: true,
          feedbacks: true,
        },
      },
    },
  });

  if (!student) {
    res.status(404).json({ error: 'STUDENT_NOT_FOUND', message: `Student ${rollNumber} not found.` });
    return;
  }

  const historyCount =
    student._count.mealLogs +
    student._count.rebateRequests +
    student._count.mealOptOuts +
    student._count.swapRequests +
    student._count.feedbacks;

  if (historyCount > 0) {
    res.status(409).json({
      error: 'STUDENT_HAS_HISTORY',
      message: `${student.name} (${rollNumber}) has ${student._count.mealLogs} meal logs and ${historyCount} total records. To preserve billing & audit history, use "Invalidate / Suspend" instead of deleting.`,
    });
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.student.delete({ where: { id: student.id } });
    await tx.auditLog.create({
      data: {
        actorId: req.staff!.sub,
        action: 'STUDENT_DELETED',
        targetRollNumber: rollNumber,
        details: { name: student.name, collegeEmail: student.collegeEmail },
      },
    });
  });

  res.json({ ok: true, rollNumber });
});

const semesterInvalidateSchema = z.object({
  mode: z.enum(['ROLL_PREFIX', 'ROLL_LIST', 'ALL_ACTIVE']),
  rollPrefix: z.string().trim().optional(),
  rollNumbers: z.array(z.string().trim()).optional(),
  messId: z.enum(['ALL', 'MESS_A', 'MESS_B']).optional().default('ALL'),
  rotateQr: z.boolean().optional().default(true),
  reason: z.string().trim().max(200).optional().default('Semester completion'),
});

function buildSemesterWhere(input: z.infer<typeof semesterInvalidateSchema>): Prisma.StudentWhereInput | null {
  const where: Prisma.StudentWhereInput = {
    status: { in: [StudentStatus.ACTIVE, StudentStatus.REBATE] },
  };

  if (input.messId === 'MESS_A' || input.messId === 'MESS_B') {
    where.allottedMess = input.messId;
  }

  if (input.mode === 'ROLL_PREFIX') {
    const prefix = (input.rollPrefix ?? '').trim().toUpperCase();
    if (prefix.length < 2) return null;
    where.rollNumber = { startsWith: prefix, mode: 'insensitive' };
  } else if (input.mode === 'ROLL_LIST') {
    const rolls = Array.from(
      new Set((input.rollNumbers ?? []).map((r) => r.trim().toUpperCase()).filter(Boolean))
    );
    if (rolls.length === 0) return null;
    where.rollNumber = { in: rolls };
  }

  return where;
}

/**
 * POST /api/admin/students/semester-invalidate/preview
 * Dry-run preview showing how many students will be suspended/invalidated before committing.
 */
router.post('/students/semester-invalidate/preview', async (req, res) => {
  const parsed = semesterInvalidateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid semester invalidation criteria.' });
    return;
  }

  const where = buildSemesterWhere(parsed.data);
  if (!where) {
    res.status(400).json({
      error: 'CRITERIA_REQUIRED',
      message:
        parsed.data.mode === 'ROLL_PREFIX'
          ? 'Enter a roll number prefix of at least 2 characters (e.g. 2212 or ME22).'
          : 'Provide at least one roll number to invalidate.',
    });
    return;
  }

  const [count, sample] = await Promise.all([
    prisma.student.count({ where }),
    prisma.student.findMany({
      where,
      orderBy: { rollNumber: 'asc' },
      take: 15,
      select: { rollNumber: true, name: true, allottedMess: true, status: true },
    }),
  ]);

  res.json({ count, sample });
});

/**
 * POST /api/admin/students/semester-invalidate
 * Suspends matching students and optionally rotates their qrTokens so saved passes & offline snapshots fail immediately.
 * Preserves all historical meal_logs and billing reports.
 */
router.post('/students/semester-invalidate', async (req, res) => {
  const parsed = semesterInvalidateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid semester invalidation request.' });
    return;
  }

  const where = buildSemesterWhere(parsed.data);
  if (!where) {
    res.status(400).json({
      error: 'CRITERIA_REQUIRED',
      message:
        parsed.data.mode === 'ROLL_PREFIX'
          ? 'Enter a roll number prefix of at least 2 characters.'
          : 'Provide at least one roll number.',
    });
    return;
  }

  const targets = await prisma.student.findMany({
    where,
    select: { id: true, rollNumber: true },
  });

  if (targets.length === 0) {
    res.json({ invalidatedCount: 0, message: 'No active or rebate students matched the criteria.' });
    return;
  }

  const now = new Date();
  await prisma.$transaction(
    async (tx) => {
      if (parsed.data.rotateQr) {
        const CHUNK_SIZE = 25;
        for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
          const chunk = targets.slice(i, i + CHUNK_SIZE);
          await Promise.all(
            chunk.map((st) =>
              tx.student.update({
                where: { id: st.id },
                data: {
                  status: StudentStatus.SUSPENDED,
                  qrToken: crypto.randomUUID(),
                  qrRegeneratedAt: now,
                },
              })
            )
          );
        }
      } else {
        await tx.student.updateMany({
          where: { id: { in: targets.map((t) => t.id) } },
          data: { status: StudentStatus.SUSPENDED },
        });
      }

      await tx.auditLog.create({
        data: {
          actorId: req.staff!.sub,
          action: 'SEMESTER_INVALIDATION',
          targetRollNumber: targets.length === 1 ? targets[0].rollNumber : null,
          details: {
            mode: parsed.data.mode,
            rollPrefix: parsed.data.rollPrefix ?? null,
            messId: parsed.data.messId,
            rotateQr: parsed.data.rotateQr,
            reason: parsed.data.reason,
            invalidatedCount: targets.length,
            sampleRolls: targets.slice(0, 25).map((t) => t.rollNumber),
          },
        },
      });
    },
    { maxWait: 15000, timeout: 60000 }
  );

  res.json({
    invalidatedCount: targets.length,
    rotateQr: parsed.data.rotateQr,
    message: `Invalidated ${targets.length} student pass${targets.length === 1 ? '' : 'es'}. Billing and meal history remain preserved.`,
  });
});

/**
 * GET /api/admin/student/:roll/activity
 */
router.get('/student/:roll/activity', async (req, res) => {
  const rollNumber = req.params.roll.trim().toUpperCase();
  const [mealLogs, auditLogs] = await Promise.all([
    prisma.mealLog.findMany({
      where: { rollNumber },
      orderBy: { scannedAt: 'desc' },
      take: 10,
    }),
    prisma.auditLog.findMany({
      where: { targetRollNumber: rollNumber },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { actor: { select: { username: true } } },
    }),
  ]);

  res.json({
    mealLogs: mealLogs.map((m) => ({
      id: m.id,
      date: m.date,
      mealType: m.mealType,
      messId: m.messId,
      manualOverride: m.manualOverride,
      timeLabel: formatCampusTime(m.scannedAt),
      scannedAt: m.scannedAt.toISOString(),
    })),
    auditLogs: auditLogs.map((a) => ({
      id: a.id,
      action: a.action,
      actor: a.actor.username,
      details: a.details,
      createdAt: a.createdAt.toISOString(),
    })),
  });
});

/**
 * GET /api/admin/meal-timings
 */
router.get('/meal-timings', async (_req, res) => {
  const configs = await prisma.messConfig.findMany({
    orderBy: { startTime: 'asc' },
    include: { updatedBy: { select: { username: true } } },
  });
  res.json({ timings: configs });
});

const updateTimingsSchema = z.object({
  timings: z.array(
    z.object({
      mealType: z.enum(['BREAKFAST', 'LUNCH', 'SNACKS', 'DINNER']),
      startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM 24-hour format'),
      endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM 24-hour format'),
      skipCutoffHours: z.number().int().min(0).max(24).default(3),
      isActive: z.boolean(),
    })
  ),
});

/**
 * PUT /api/admin/meal-timings
 * Updates dining windows in campus time; changes take effect on the next scan without restarting.
 */
router.put('/meal-timings', async (req, res) => {
  const parsed = updateTimingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid meal timing format.',
    });
    return;
  }

  for (const t of parsed.data.timings) {
    if (t.startTime >= t.endTime) {
      res.status(400).json({
        error: 'INVALID_TIME_RANGE',
        message: `${t.mealType}: closing time (${t.endTime}) must be after opening time (${t.startTime}).`,
      });
      return;
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const t of parsed.data.timings) {
      await tx.messConfig.upsert({
        where: { mealType: t.mealType },
        create: {
          mealType: t.mealType,
          startTime: t.startTime,
          endTime: t.endTime,
          skipCutoffHours: t.skipCutoffHours,
          isActive: t.isActive,
          updatedById: req.staff!.sub,
        },
        update: {
          startTime: t.startTime,
          endTime: t.endTime,
          skipCutoffHours: t.skipCutoffHours,
          isActive: t.isActive,
          updatedById: req.staff!.sub,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: req.staff!.sub,
        action: 'MEAL_TIMINGS_UPDATED',
        targetRollNumber: null,
        details: { timings: parsed.data.timings },
      },
    });
  });

  broadcastHeadcountEvent({ type: 'CONFIG_UPDATED' });
  const updated = await prisma.messConfig.findMany({ orderBy: { startTime: 'asc' } });
  res.json({ timings: updated });
});

/**
 * GET /api/admin/reports/summary
 */
router.get('/reports/summary', async (req, res) => {
  const today = getCampusDateTime().date;
  const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : today;
  const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : today;
  const messId =
    req.query.messId === 'MESS_A' || req.query.messId === 'MESS_B'
      ? (req.query.messId as MessId)
      : 'ALL';

  const summary = await buildBillingSummary({ startDate, endDate, messId });
  res.json({ startDate, endDate, messId, ...summary });
});

/**
 * GET /api/admin/reports/export
 * Streams a formatted Excel (.xlsx) workbook of daily meal counts and detailed logs.
 */
router.get('/reports/export', async (req, res) => {
  const today = getCampusDateTime().date;
  const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : today;
  const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : today;
  const messId =
    req.query.messId === 'MESS_A' || req.query.messId === 'MESS_B'
      ? (req.query.messId as MessId)
      : 'ALL';

  const workbook = await generateBillingWorkbook({ startDate, endDate, messId });
  const filename = `mess_billing_${startDate}_to_${endDate}_${messId}.xlsx`;

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  await workbook.xlsx.write(res);
  res.end();
});

/**
 * GET /api/admin/audit-logs
 */
router.get('/audit-logs', async (_req, res) => {
  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: { actor: { select: { username: true, role: true } } },
  });

  res.json({
    logs: logs.map((l) => ({
      id: l.id,
      action: l.action,
      actor: l.actor.username,
      actorRole: l.actor.role,
      targetRollNumber: l.targetRollNumber,
      details: l.details,
      createdAt: l.createdAt.toISOString(),
    })),
  });
});

// ============================================================================
// Vendor Account Management (Multiple Vendors per Mess)
// ============================================================================

const createVendorSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters.')
    .max(48, 'Username is too long.')
    .regex(/^[A-Za-z0-9_.-]+$/, 'Username can only contain letters, numbers, underscores, hyphens, and dots.'),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
  assignedMess: z.enum(['MESS_A', 'MESS_B', 'ALL']),
});

const patchVendorSchema = z.object({
  assignedMess: z.enum(['MESS_A', 'MESS_B', 'ALL']).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(6, 'Password must be at least 6 characters.').max(128).optional(),
});

/**
 * GET /api/admin/vendors
 * Lists all vendor scanner accounts with assigned mess scope, active status, and scan history count.
 */
router.get('/vendors', async (_req, res) => {
  const vendors = await prisma.staffUser.findMany({
    where: { role: StaffRole.VENDOR },
    orderBy: [{ isActive: 'desc' }, { assignedMess: 'asc' }, { username: 'asc' }],
    select: {
      id: true,
      username: true,
      assignedMess: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      _count: {
        select: {
          scannedMeals: true,
          auditLogs: true,
        },
      },
    },
  });

  res.json({
    vendors: vendors.map((v) => ({
      id: v.id,
      username: v.username,
      assignedMess: v.assignedMess,
      isActive: v.isActive,
      scansCount: v._count.scannedMeals,
      auditCount: v._count.auditLogs,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    })),
  });
});

/**
 * POST /api/admin/vendors
 * Creates a new mess-scoped (or roving ALL-mess) vendor scanner account.
 */
router.post('/vendors', async (req, res) => {
  const parsed = createVendorSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid vendor account details.',
    });
    return;
  }

  const username = parsed.data.username;
  const existing = await prisma.staffUser.findFirst({
    where: { username: { equals: username, mode: 'insensitive' } },
  });

  if (existing) {
    res.status(409).json({
      error: 'USERNAME_EXISTS',
      message: `Staff username "${existing.username}" already exists.`,
    });
    return;
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 12);

  const created = await prisma.$transaction(async (tx) => {
    const vendor = await tx.staffUser.create({
      data: {
        username,
        passwordHash,
        role: StaffRole.VENDOR,
        assignedMess: parsed.data.assignedMess as AssignedMessScope,
        isActive: true,
      },
      select: {
        id: true,
        username: true,
        assignedMess: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: req.staff!.sub,
        action: 'VENDOR_CREATED',
        targetRollNumber: null,
        details: {
          vendorId: vendor.id,
          username: vendor.username,
          assignedMess: vendor.assignedMess,
        },
      },
    });

    return vendor;
  });

  res.status(201).json({
    vendor: {
      ...created,
      scansCount: 0,
      auditCount: 0,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    },
  });
});

/**
 * PATCH /api/admin/vendors/:id
 * Updates a vendor's assignedMess, toggles isActive (immediately revoking/restoring scanner access),
 * or resets their password.
 */
router.patch('/vendors/:id', async (req, res) => {
  const parsed = patchVendorSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid vendor update payload.',
    });
    return;
  }

  const vendor = await prisma.staffUser.findUnique({
    where: { id: req.params.id },
    include: { _count: { select: { scannedMeals: true, auditLogs: true } } },
  });

  if (!vendor || vendor.role !== StaffRole.VENDOR) {
    res.status(404).json({ error: 'VENDOR_NOT_FOUND', message: 'Vendor account not found.' });
    return;
  }

  const data: Prisma.StaffUserUpdateInput = {};
  const changes: Record<string, unknown> = {};

  if (parsed.data.assignedMess && parsed.data.assignedMess !== vendor.assignedMess) {
    data.assignedMess = parsed.data.assignedMess as AssignedMessScope;
    changes.assignedMess = { from: vendor.assignedMess, to: parsed.data.assignedMess };
  }
  if (typeof parsed.data.isActive === 'boolean' && parsed.data.isActive !== vendor.isActive) {
    data.isActive = parsed.data.isActive;
    changes.isActive = { from: vendor.isActive, to: parsed.data.isActive };
  }
  if (parsed.data.newPassword) {
    data.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
    changes.passwordReset = true;
  }

  const updated = await prisma.$transaction(async (tx) => {
    const v = await tx.staffUser.update({
      where: { id: vendor.id },
      data,
      select: {
        id: true,
        username: true,
        assignedMess: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (Object.keys(changes).length > 0) {
      await tx.auditLog.create({
        data: {
          actorId: req.staff!.sub,
          action: 'VENDOR_UPDATED',
          targetRollNumber: null,
          details: {
            vendorId: v.id,
            username: v.username,
            ...changes,
          } as Prisma.InputJsonValue,
        },
      });
    }

    return v;
  });

  res.json({
    vendor: {
      ...updated,
      scansCount: vendor._count.scannedMeals,
      auditCount: vendor._count.auditLogs,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    },
  });
});

/**
 * DELETE /api/admin/vendors/:id
 * Removes a vendor permanently if they have zero scan/audit history.
 * If they have scan/audit history, deactivates the account immediately while preserving meal logs.
 */
router.delete('/vendors/:id', async (req, res) => {
  const vendor = await prisma.staffUser.findUnique({
    where: { id: req.params.id },
    include: { _count: { select: { scannedMeals: true, auditLogs: true } } },
  });

  if (!vendor || vendor.role !== StaffRole.VENDOR) {
    res.status(404).json({ error: 'VENDOR_NOT_FOUND', message: 'Vendor account not found.' });
    return;
  }

  const hasHistory = vendor._count.scannedMeals > 0 || vendor._count.auditLogs > 0;

  if (!hasHistory) {
    await prisma.$transaction(async (tx) => {
      await tx.staffUser.delete({ where: { id: vendor.id } });
      await tx.auditLog.create({
        data: {
          actorId: req.staff!.sub,
          action: 'VENDOR_DELETED',
          targetRollNumber: null,
          details: { username: vendor.username, assignedMess: vendor.assignedMess },
        },
      });
    });

    res.json({
      deleted: true,
      deactivated: false,
      message: `Vendor "${vendor.username}" deleted permanently.`,
    });
    return;
  }

  if (vendor.isActive) {
    await prisma.$transaction(async (tx) => {
      await tx.staffUser.update({
        where: { id: vendor.id },
        data: { isActive: false },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.staff!.sub,
          action: 'VENDOR_DEACTIVATED',
          targetRollNumber: null,
          details: {
            vendorId: vendor.id,
            username: vendor.username,
            reason: 'Removed from OCW while preserving meal scan history',
            scansCount: vendor._count.scannedMeals,
          },
        },
      });
    });
  }

  res.json({
    deleted: false,
    deactivated: true,
    message: `Vendor "${vendor.username}" has ${vendor._count.scannedMeals} recorded scans, so login was disabled immediately while preserving billing history.`,
  });
});

export default router;
