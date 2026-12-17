import crypto from 'crypto';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { MessId, StudentStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { redis, RedisKeys } from '../lib/redis';

export const REQUIRED_COLUMNS = ['rollNumber', 'name', 'collegeEmail', 'allottedMess'] as const;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const VALID_MESSES = new Set<string>(['MESS_A', 'MESS_B']);
const PREVIEW_TTL_SECONDS = 1800; // 30 minutes

export interface RawRosterRow {
  row: number;
  rollNumber: string;
  name: string;
  collegeEmail: string;
  allottedMess: string;
}

export interface ValidatedRosterRow {
  row: number;
  rollNumber: string;
  name: string;
  collegeEmail: string;
  allottedMess: MessId;
  action: 'CREATE' | 'UPDATE' | 'SWITCH_MESS';
  previousMess?: MessId;
}

export interface RosterValidationError {
  row: number;
  rollNumber: string;
  problem: string;
  howToFix: string;
}

export interface RosterPreviewResult {
  batchId: string;
  fileName: string;
  uploadedAt: string;
  requiredColumnsFound: string[];
  totalRows: number;
  readyToCommit: number;
  errorCount: number;
  newStudentsCount: number;
  existingUpdatedCount: number;
  switchingMessCount: number;
  missingActiveCount: number;
  errors: RosterValidationError[];
}

export interface StoredPreviewBatch {
  meta: RosterPreviewResult;
  validRows: ValidatedRosterRow[];
}

export interface ExistingStudentSnapshot {
  rollNumber: string;
  collegeEmail: string;
  allottedMess: MessId;
}

/**
 * Parses an uploaded .xlsx or .csv buffer into normalized row objects (1-based spreadsheet row numbers).
 */
export function parseRosterBuffer(
  buffer: Buffer,
  fileName: string
): { headers: string[]; rows: RawRosterRow[] } {
  const lower = fileName.toLowerCase();
  let rawObjects: Record<string, unknown>[] = [];
  let headers: string[] = [];

  if (lower.endsWith('.csv')) {
    const text = buffer.toString('utf8');
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (h) => h.trim(),
    });
    headers = (parsed.meta.fields ?? []).map((h) => h.trim());
    rawObjects = parsed.data;
  } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('The uploaded workbook contains no worksheets.');
    }
    const sheet = workbook.Sheets[firstSheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    if (matrix.length > 0) {
      headers = (matrix[0] as unknown[]).map((h) => String(h ?? '').trim());
    }
    rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  } else {
    throw new Error('Unsupported file format. Please upload an Excel (.xlsx) or CSV (.csv) file.');
  }

  const rows: RawRosterRow[] = rawObjects.map((obj, idx) => {
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      normalized[k.trim()] = String(v ?? '').trim();
    }
    return {
      row: idx + 2, // Row 1 is the header row in Excel/CSV
      rollNumber: (normalized.rollNumber ?? '').toUpperCase(),
      name: normalized.name ?? '',
      collegeEmail: (normalized.collegeEmail ?? '').toLowerCase(),
      allottedMess: (normalized.allottedMess ?? '').toUpperCase(),
    };
  });

  return { headers, rows };
}

/**
 * Pure validation engine comparing parsed rows against existing DB records.
 * Separated from DB I/O so it can be unit-tested deterministically.
 */
export function validateRosterRows(
  headers: string[],
  rows: RawRosterRow[],
  existingStudents: ExistingStudentSnapshot[]
): {
  missingColumns: string[];
  validRows: ValidatedRosterRow[];
  errors: RosterValidationError[];
  newStudentsCount: number;
  existingUpdatedCount: number;
  switchingMessCount: number;
} {
  const headerSet = new Set(headers.map((h) => h.trim()));
  const missingColumns = REQUIRED_COLUMNS.filter((col) => !headerSet.has(col));
  if (missingColumns.length > 0) {
    return {
      missingColumns,
      validRows: [],
      errors: [
        {
          row: 1,
          rollNumber: '',
          problem: `Missing required columns: ${missingColumns.join(', ')}.`,
          howToFix: `Include headers: ${REQUIRED_COLUMNS.join(', ')}`,
        },
      ],
      newStudentsCount: 0,
      existingUpdatedCount: 0,
      switchingMessCount: 0,
    };
  }

  const existingByRoll = new Map<string, ExistingStudentSnapshot>();
  const existingByEmail = new Map<string, ExistingStudentSnapshot>();
  for (const s of existingStudents) {
    existingByRoll.set(s.rollNumber.toUpperCase(), s);
    existingByEmail.set(s.collegeEmail.toLowerCase(), s);
  }

  const seenRolls = new Map<string, number>(); // rollNumber -> first row number
  const seenEmails = new Map<string, { row: number; rollNumber: string }>();

  const validRows: ValidatedRosterRow[] = [];
  const errors: RosterValidationError[] = [];
  let newStudentsCount = 0;
  let existingUpdatedCount = 0;
  let switchingMessCount = 0;

  for (const r of rows) {
    // 1. Required fields check
    if (!r.rollNumber) {
      errors.push({
        row: r.row,
        rollNumber: '',
        problem: 'Roll number is empty.',
        howToFix: 'Add roll number',
      });
      continue;
    }

    if (!r.name) {
      errors.push({
        row: r.row,
        rollNumber: r.rollNumber,
        problem: 'Name is empty.',
        howToFix: 'Add name',
      });
      continue;
    }

    if (!r.collegeEmail) {
      errors.push({
        row: r.row,
        rollNumber: r.rollNumber,
        problem: 'College email is empty.',
        howToFix: 'Add official college email',
      });
      continue;
    }

    if (!EMAIL_REGEX.test(r.collegeEmail)) {
      errors.push({
        row: r.row,
        rollNumber: r.rollNumber,
        problem: `Email "${r.collegeEmail}" is malformed or missing the domain.`,
        howToFix: 'Correct the email',
      });
      continue;
    }

    if (!r.allottedMess) {
      errors.push({
        row: r.row,
        rollNumber: r.rollNumber,
        problem: 'allottedMess is empty.',
        howToFix: 'Use MESS_A or MESS_B',
      });
      continue;
    }

    if (!VALID_MESSES.has(r.allottedMess)) {
      errors.push({
        row: r.row,
        rollNumber: r.rollNumber,
        problem: `allottedMess "${r.allottedMess}" is not valid.`,
        howToFix: 'Use MESS_A or MESS_B',
      });
      continue;
    }

    // 2. Duplicate roll number within the uploaded file
    const firstRollRow = seenRolls.get(r.rollNumber);
    if (firstRollRow !== undefined) {
      errors.push({
        row: r.row,
        rollNumber: r.rollNumber,
        problem: `Duplicate roll number. Also on row ${firstRollRow}.`,
        howToFix: 'Remove one row',
      });
      continue;
    }

    // 3. Duplicate email within the uploaded file
    const firstEmailEntry = seenEmails.get(r.collegeEmail);
    if (firstEmailEntry !== undefined) {
      errors.push({
        row: r.row,
        rollNumber: r.rollNumber,
        problem: `Email already used on row ${firstEmailEntry.row} (${firstEmailEntry.rollNumber}).`,
        howToFix: 'Check both students',
      });
      continue;
    }

    // 4. Email ownership conflict with a different student already in DB
    const dbEmailOwner = existingByEmail.get(r.collegeEmail);
    if (dbEmailOwner && dbEmailOwner.rollNumber.toUpperCase() !== r.rollNumber) {
      errors.push({
        row: r.row,
        rollNumber: r.rollNumber,
        problem: `Email already belongs to ${dbEmailOwner.rollNumber}.`,
        howToFix: 'Check both students',
      });
      continue;
    }

    seenRolls.set(r.rollNumber, r.row);
    seenEmails.set(r.collegeEmail, { row: r.row, rollNumber: r.rollNumber });

    const messId = r.allottedMess as MessId;
    const existing = existingByRoll.get(r.rollNumber);

    if (!existing) {
      newStudentsCount += 1;
      validRows.push({
        row: r.row,
        rollNumber: r.rollNumber,
        name: r.name,
        collegeEmail: r.collegeEmail,
        allottedMess: messId,
        action: 'CREATE',
      });
    } else if (existing.allottedMess !== messId) {
      existingUpdatedCount += 1;
      switchingMessCount += 1;
      validRows.push({
        row: r.row,
        rollNumber: r.rollNumber,
        name: r.name,
        collegeEmail: r.collegeEmail,
        allottedMess: messId,
        action: 'SWITCH_MESS',
        previousMess: existing.allottedMess,
      });
    } else {
      existingUpdatedCount += 1;
      validRows.push({
        row: r.row,
        rollNumber: r.rollNumber,
        name: r.name,
        collegeEmail: r.collegeEmail,
        allottedMess: messId,
        action: 'UPDATE',
        previousMess: existing.allottedMess,
      });
    }
  }

  return {
    missingColumns: [],
    validRows,
    errors,
    newStudentsCount,
    existingUpdatedCount,
    switchingMessCount,
  };
}

/**
 * Generates a preview summary and stores the validated batch in Redis for 30 minutes.
 */
export async function createRosterPreview(
  buffer: Buffer,
  fileName: string
): Promise<RosterPreviewResult> {
  const { headers, rows } = parseRosterBuffer(buffer, fileName);
  const existingStudents = await prisma.student.findMany({
    select: { rollNumber: true, collegeEmail: true, allottedMess: true, status: true },
  });

  const validation = validateRosterRows(headers, rows, existingStudents);
  if (validation.missingColumns.length > 0) {
    throw new Error(
      `Missing required column(s): ${validation.missingColumns.join(', ')}. Expected: ${REQUIRED_COLUMNS.join(', ')}.`
    );
  }

  const validRollSet = new Set(validation.validRows.map((r) => r.rollNumber));
  const missingActiveCount = existingStudents.filter(
    (s) => s.status !== StudentStatus.SUSPENDED && !validRollSet.has(s.rollNumber.toUpperCase())
  ).length;

  const batchId = crypto.randomUUID();
  const meta: RosterPreviewResult = {
    batchId,
    fileName,
    uploadedAt: new Date().toISOString(),
    requiredColumnsFound: [...REQUIRED_COLUMNS],
    totalRows: rows.length,
    readyToCommit: validation.validRows.length,
    errorCount: validation.errors.length,
    newStudentsCount: validation.newStudentsCount,
    existingUpdatedCount: validation.existingUpdatedCount,
    switchingMessCount: validation.switchingMessCount,
    missingActiveCount,
    errors: validation.errors,
  };

  const payload: StoredPreviewBatch = { meta, validRows: validation.validRows };
  await redis.set(RedisKeys.rosterPreviewBatch(batchId), JSON.stringify(payload), 'EX', PREVIEW_TTL_SECONDS);

  return meta;
}

export async function getStoredPreviewBatch(batchId: string): Promise<StoredPreviewBatch | null> {
  const raw = await redis.get(RedisKeys.rosterPreviewBatch(batchId));
  if (!raw) return null;
  return JSON.parse(raw) as StoredPreviewBatch;
}

/**
 * Commits a validated roster batch atomically:
 * - Inserts new students with a fresh cryptographically random UUID `qrToken` and status `ACTIVE`
 * - Updates existing students' name, collegeEmail, and allottedMess WITHOUT changing `qrToken`
 * - Appends an audit log entry for OCW traceability
 */
export async function commitRosterBatch(
  batchId: string,
  actorId: string,
  options?: {
    invalidateMissing?: boolean;
    reactivateSuspended?: boolean;
  }
): Promise<{
  committedCount: number;
  createdCount: number;
  updatedCount: number;
  switchedMessCount: number;
  skippedErrorCount: number;
  invalidatedMissingCount: number;
}> {
  const batch = await getStoredPreviewBatch(batchId);
  if (!batch) {
    throw new Error('Preview batch expired or not found. Please upload the file again.');
  }

  const { meta, validRows } = batch;
  const invalidateMissing = Boolean(options?.invalidateMissing);
  const reactivateSuspended = Boolean(options?.reactivateSuspended);
  let invalidatedMissingCount = 0;

  await prisma.$transaction(
    async (tx) => {
      const rollList = validRows.map((r) => r.rollNumber);
      const existingRows =
        rollList.length > 0
          ? await tx.student.findMany({
              where: { rollNumber: { in: rollList } },
              select: { rollNumber: true },
            })
          : [];
      const existingSet = new Set(existingRows.map((r) => r.rollNumber));

      const toCreate = validRows.filter((r) => !existingSet.has(r.rollNumber));
      const toUpdate = validRows.filter((r) => existingSet.has(r.rollNumber));

      if (toCreate.length > 0) {
        await tx.student.createMany({
          data: toCreate.map((row) => ({
            rollNumber: row.rollNumber,
            name: row.name,
            collegeEmail: row.collegeEmail,
            allottedMess: row.allottedMess,
            qrToken: crypto.randomUUID(),
            status: StudentStatus.ACTIVE,
            isVerified: false,
          })),
          skipDuplicates: true,
        });
      }

      const CHUNK_SIZE = 25;
      for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
        const chunk = toUpdate.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          chunk.map((row) =>
            tx.student.update({
              where: { rollNumber: row.rollNumber },
              data: {
                name: row.name,
                collegeEmail: row.collegeEmail,
                allottedMess: row.allottedMess,
                // qrToken is intentionally NOT modified so existing student passes keep working immediately
              },
            })
          )
        );
      }

      if (reactivateSuspended && rollList.length > 0) {
        await tx.student.updateMany({
          where: {
            rollNumber: { in: rollList },
            status: StudentStatus.SUSPENDED,
          },
          data: { status: StudentStatus.ACTIVE },
        });
      }

      if (invalidateMissing) {
        const missingStudents = await tx.student.findMany({
          where: {
            status: { in: [StudentStatus.ACTIVE, StudentStatus.REBATE] },
            ...(rollList.length > 0 ? { rollNumber: { notIn: rollList } } : {}),
          },
          select: { id: true, rollNumber: true },
        });

        const now = new Date();
        for (let i = 0; i < missingStudents.length; i += CHUNK_SIZE) {
          const chunk = missingStudents.slice(i, i + CHUNK_SIZE);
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
        invalidatedMissingCount = missingStudents.length;
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'ROSTER_UPLOAD_COMMIT',
          targetRollNumber: null,
          details: {
            fileName: meta.fileName,
            totalRows: meta.totalRows,
            committedCount: validRows.length,
            createdCount: meta.newStudentsCount,
            updatedCount: meta.existingUpdatedCount,
            switchedMessCount: meta.switchingMessCount,
            skippedErrorCount: meta.errorCount,
            invalidateMissing,
            invalidatedMissingCount,
          },
        },
      });
    },
    { maxWait: 15000, timeout: 60000 }
  );

  await redis.del(RedisKeys.rosterPreviewBatch(batchId));

  return {
    committedCount: validRows.length,
    createdCount: meta.newStudentsCount,
    updatedCount: meta.existingUpdatedCount,
    switchedMessCount: meta.switchingMessCount,
    skippedErrorCount: meta.errorCount,
    invalidatedMissingCount,
  };
}

/**
 * Formats validation errors as a downloadable CSV matching the OCW error table columns.
 */
export function buildErrorsCsv(errors: RosterValidationError[]): string {
  return Papa.unparse(
    errors.map((e) => ({
      Row: e.row,
      'Roll number': e.rollNumber,
      Problem: e.problem,
      'How to fix': e.howToFix,
    }))
  );
}
