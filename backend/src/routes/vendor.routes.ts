import { Router } from 'express';
import { z } from 'zod';
import { MessId, Prisma } from '@prisma/client';
import { requireStaffRole } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import {
  executeSixStepScanValidation,
  formatCampusTime,
  resolveMealWindow,
} from '../services/scan.service';
import { broadcastHeadcountEvent } from '../lib/ws';

const router = Router();

router.use(requireStaffRole('VENDOR', 'OCW_ADMIN'));

const scanSchema = z
  .object({
    qrToken: z.string().trim().min(1).optional(),
    rollNumber: z.string().trim().min(2).optional(),
    manualOverride: z.boolean().optional().default(false),
  })
  .refine((d) => (d.manualOverride ? Boolean(d.rollNumber) : Boolean(d.qrToken)), {
    message: 'Provide qrToken for QR scan or rollNumber with manualOverride: true.',
  });

/**
 * POST /api/vendor/scan
 * Runs six-step server-side validation and logs the meal entry.
 */
router.post('/scan', async (req, res) => {
  const parsed = scanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid scan payload.',
    });
    return;
  }

  const staff = req.staff!;
  const result = await executeSixStepScanValidation({
    qrToken: parsed.data.qrToken,
    rollNumber: parsed.data.rollNumber,
    manualOverride: parsed.data.manualOverride,
    vendorId: staff.sub,
    vendorAssignedMess: staff.assignedMess,
  });

  if (result.code === 'ENTRY_GRANTED') {
    broadcastHeadcountEvent({
      type: 'ENTRY_RECORDED',
      messId: result.messId,
      mealType: result.mealType,
      rollNumber: result.student?.rollNumber,
      studentName: result.student?.name,
      manualOverride: parsed.data.manualOverride,
      scannedAt: result.scannedAt,
    });
  }

  res.status(result.httpStatus).json(result);
});

/**
 * GET /api/vendor/live-count
 * Returns the live headcount, manual override share, active meal window, and recent scans for the vendor's mess.
 */
router.get('/live-count', async (req, res) => {
  const staff = req.staff!;
  const { date, active, next } = await resolveMealWindow();
  const messFilter: MessId | undefined =
    staff.assignedMess === 'ALL' ? undefined : (staff.assignedMess as MessId);

  if (!active) {
    res.json({
      date,
      assignedMess: staff.assignedMess,
      activeMeal: null,
      nextMeal: next,
      enteredCount: 0,
      manualCount: 0,
      manualPercent: 0,
      recentScans: [],
    });
    return;
  }

  const where: Prisma.MealLogWhereInput = {
    date,
    mealType: active.mealType,
    ...(messFilter ? { messId: messFilter } : {}),
  };

  const [enteredCount, manualCount, recent] = await Promise.all([
    prisma.mealLog.count({ where }),
    prisma.mealLog.count({ where: { ...where, manualOverride: true } }),
    prisma.mealLog.findMany({
      where,
      orderBy: { scannedAt: 'desc' },
      take: 25,
      include: {
        student: { select: { name: true, rollNumber: true, photoUrl: true } },
      },
    }),
  ]);

  const manualPercent = enteredCount > 0 ? Number(((manualCount / enteredCount) * 100).toFixed(1)) : 0;

  res.json({
    date,
    assignedMess: staff.assignedMess,
    activeMeal: active,
    nextMeal: next,
    enteredCount,
    manualCount,
    manualPercent,
    recentScans: recent.map((r) => ({
      id: r.id,
      rollNumber: r.rollNumber,
      name: r.student.name,
      photoUrl: r.student.photoUrl,
      manualOverride: r.manualOverride,
      scannedAt: r.scannedAt.toISOString(),
      timeLabel: formatCampusTime(r.scannedAt),
    })),
  });
});

/**
 * GET /api/vendor/roster-snapshot
 * Returns a compact mess-scoped list of active students for IndexedDB offline caching (Phase 3 / Spec 8.2).
 */
router.get('/roster-snapshot', async (req, res) => {
  const staff = req.staff!;
  const where: Prisma.StudentWhereInput =
    staff.assignedMess === 'ALL' ? {} : { allottedMess: staff.assignedMess as MessId };

  const [students, mealWindows] = await Promise.all([
    prisma.student.findMany({
      where,
      select: {
        qrToken: true,
        rollNumber: true,
        name: true,
        allottedMess: true,
        status: true,
      },
    }),
    prisma.messConfig.findMany({ orderBy: { startTime: 'asc' } }),
  ]);

  res.json({
    savedAt: new Date().toISOString(),
    assignedMess: staff.assignedMess,
    count: students.length,
    students,
    mealWindows,
  });
});

const offlineSyncSchema = z.object({
  entries: z
    .array(
      z.object({
        qrToken: z.string().optional(),
        rollNumber: z.string().min(2),
        manualOverride: z.boolean().default(false),
        scannedAt: z.string().datetime(),
      })
    )
    .max(500),
});

/**
 * POST /api/vendor/sync-offline
 * Reconciles queued offline scans in chronological order.
 * Earlier scan commits; duplicate offline scans from two lanes are logged as OFFLINE_CONFLICT for OCW review.
 */
router.post('/sync-offline', async (req, res) => {
  const parsed = offlineSyncSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid offline sync payload.' });
    return;
  }

  const staff = req.staff!;
  const sorted = [...parsed.data.entries].sort(
    (a, b) => new Date(a.scannedAt).getTime() - new Date(b.scannedAt).getTime()
  );

  let committed = 0;
  let conflicts = 0;
  let rejected = 0;

  for (const entry of sorted) {
    const scanDate = new Date(entry.scannedAt);
    const result = await executeSixStepScanValidation({
      qrToken: entry.qrToken,
      rollNumber: entry.rollNumber,
      manualOverride: entry.manualOverride || !entry.qrToken,
      vendorId: staff.sub,
      vendorAssignedMess: staff.assignedMess,
      now: scanDate,
    });

    if (result.code === 'ENTRY_GRANTED') {
      committed += 1;
    } else if (result.code === 'ALREADY_EATEN' || result.code === 'RECENTLY_SCANNED') {
      conflicts += 1;
      await prisma.auditLog.create({
        data: {
          actorId: staff.sub,
          action: 'OFFLINE_CONFLICT',
          targetRollNumber: entry.rollNumber.toUpperCase(),
          details: {
            messId: staff.assignedMess,
            offlineScannedAt: entry.scannedAt,
            existingScannedAt: result.originalScannedAt ?? null,
            reason: result.message,
          },
        },
      });
    } else {
      rejected += 1;
    }
  }

  res.json({
    ok: true,
    totalReceived: sorted.length,
    committed,
    conflicts,
    rejected,
  });
});

export default router;
