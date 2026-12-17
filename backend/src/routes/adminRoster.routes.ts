import { Router } from 'express';
import multer from 'multer';
import { requireStaffRole } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import {
  buildErrorsCsv,
  commitRosterBatch,
  createRosterPreview,
  getStoredPreviewBatch,
} from '../services/roster.service';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB max roster spreadsheet
  },
});

// All OCW admin routes require OCW_ADMIN role
router.use(requireStaffRole('OCW_ADMIN'));

/**
 * POST /api/admin/roster/preview
 * Parses and validates an uploaded .xlsx or .csv file without modifying the database.
 */
router.post('/roster/preview', upload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({
      error: 'FILE_REQUIRED',
      message: 'Please attach an Excel (.xlsx) or CSV (.csv) roster file.',
    });
    return;
  }

  try {
    const preview = await createRosterPreview(req.file.buffer, req.file.originalname);
    res.json(preview);
  } catch (err) {
    res.status(400).json({
      error: 'ROSTER_PARSE_ERROR',
      message: err instanceof Error ? err.message : 'Unable to parse the uploaded roster file.',
    });
  }
});

/**
 * POST /api/admin/roster/upload
 * Commits a previously previewed batch (`{ batchId }`), OR validates and commits a direct multipart upload.
 */
router.post('/roster/upload', upload.single('file'), async (req, res) => {
  const actorId = req.staff!.sub;

  try {
    let batchId = typeof req.body?.batchId === 'string' ? req.body.batchId.trim() : '';

    if (!batchId && req.file) {
      const preview = await createRosterPreview(req.file.buffer, req.file.originalname);
      batchId = preview.batchId;
    }

    if (!batchId) {
      res.status(400).json({
        error: 'BATCH_OR_FILE_REQUIRED',
        message: 'Provide a valid preview batchId or attach a roster file.',
      });
      return;
    }

    const invalidateMissing = req.body?.invalidateMissing === true;
    const reactivateSuspended = req.body?.reactivateSuspended === true;
    const result = await commitRosterBatch(batchId, actorId, {
      invalidateMissing,
      reactivateSuspended,
    });
    res.json({
      message: `Committed ${result.committedCount} student records successfully.`,
      ...result,
    });
  } catch (err) {
    res.status(400).json({
      error: 'ROSTER_COMMIT_ERROR',
      message: err instanceof Error ? err.message : 'Failed to commit roster upload.',
    });
  }
});

/**
 * GET /api/admin/roster/errors/:batchId
 * Downloads the skipped/error rows from a preview batch as a CSV file.
 */
router.get('/roster/errors/:batchId', async (req, res) => {
  const batch = await getStoredPreviewBatch(req.params.batchId);
  if (!batch) {
    res.status(404).json({
      error: 'BATCH_NOT_FOUND',
      message: 'Preview batch expired or not found.',
    });
    return;
  }

  const csv = buildErrorsCsv(batch.meta.errors);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="roster_errors_${batch.meta.batchId.slice(0, 8)}.csv"`);
  res.send(csv);
});

/**
 * GET /api/admin/students
 * Lists students in the OCW registry with optional search/filter for verification after roster upload.
 */
router.get('/students', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const mess = typeof req.query.mess === 'string' ? req.query.mess.trim().toUpperCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';

  const where: Record<string, unknown> = {};
  if (q) {
    where.OR = [
      { rollNumber: { contains: q, mode: 'insensitive' } },
      { name: { contains: q, mode: 'insensitive' } },
      { collegeEmail: { contains: q, mode: 'insensitive' } },
    ];
  }
  if (mess === 'MESS_A' || mess === 'MESS_B') {
    where.allottedMess = mess;
  }
  if (status === 'ACTIVE' || status === 'REBATE' || status === 'SUSPENDED') {
    where.status = status;
  }

  const [students, total] = await Promise.all([
    prisma.student.findMany({
      where,
      orderBy: { rollNumber: 'asc' },
      take: 100,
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
    }),
    prisma.student.count({ where }),
  ]);

  res.json({ students, total });
});

export default router;
