import ExcelJS from 'exceljs';
import { MessId } from '@prisma/client';
import { prisma } from '../lib/prisma';

export interface DailyReconciliationRow {
  date: string;
  messId: MessId;
  verifiedQr: number;
  manual: number;
  guest: number;
  payablePlates: number;
  rebateDeducted: number;
}

export interface FlaggedSession {
  date: string;
  messId: MessId;
  mealType: string;
  reasonType: 'HIGH_MANUAL' | 'BURST';
  badge: string;
  detail: string;
}

/**
 * Aggregates daily plate counts and anomaly flags for OCW billing reconciliation (Spec Section 11.1 & UI p.22).
 */
export async function buildBillingSummary(params: {
  startDate: string;
  endDate: string;
  messId?: MessId | 'ALL';
}): Promise<{
  rows: DailyReconciliationRow[];
  totals: {
    verifiedQr: number;
    manual: number;
    guest: number;
    payablePlates: number;
    rebateDeducted: number;
  };
  flaggedSessions: FlaggedSession[];
}> {
  const where: Record<string, unknown> = {
    date: { gte: params.startDate, lte: params.endDate },
  };
  if (params.messId && params.messId !== 'ALL') {
    where.messId = params.messId;
  }

  const [logs, rebateCounts] = await Promise.all([
    prisma.mealLog.findMany({
      where,
      orderBy: [{ date: 'desc' }, { scannedAt: 'asc' }],
      select: {
        date: true,
        messId: true,
        mealType: true,
        manualOverride: true,
        scannedAt: true,
      },
    }),
    prisma.student.groupBy({
      by: ['allottedMess'],
      where: { status: 'REBATE' },
      _count: { id: true },
    }),
  ]);

  const rebateByMess = new Map<MessId, number>();
  for (const r of rebateCounts) {
    rebateByMess.set(r.allottedMess, r._count.id);
  }

  const dailyMap = new Map<string, DailyReconciliationRow>();
  const sessionMap = new Map<
    string,
    { date: string; messId: MessId; mealType: string; total: number; manual: number; timestamps: number[] }
  >();

  for (const log of logs) {
    const dayKey = `${log.date}::${log.messId}`;
    let row = dailyMap.get(dayKey);
    if (!row) {
      row = {
        date: log.date,
        messId: log.messId,
        verifiedQr: 0,
        manual: 0,
        guest: 0,
        payablePlates: 0,
        rebateDeducted: rebateByMess.get(log.messId) ?? 0,
      };
      dailyMap.set(dayKey, row);
    }

    if (log.manualOverride) {
      row.manual += 1;
    } else {
      row.verifiedQr += 1;
    }
    row.payablePlates = row.verifiedQr + row.manual + row.guest;

    // Track per-session stats for anomaly flags (Section 10.2)
    const sessionKey = `${log.date}::${log.messId}::${log.mealType}`;
    let sess = sessionMap.get(sessionKey);
    if (!sess) {
      sess = {
        date: log.date,
        messId: log.messId,
        mealType: log.mealType,
        total: 0,
        manual: 0,
        timestamps: [],
      };
      sessionMap.set(sessionKey, sess);
    }
    sess.total += 1;
    if (log.manualOverride) sess.manual += 1;
    sess.timestamps.push(log.scannedAt.getTime());
  }

  const rows = Array.from(dailyMap.values()).sort((a, b) =>
    a.date === b.date ? a.messId.localeCompare(b.messId) : b.date.localeCompare(a.date)
  );

  const totals = rows.reduce(
    (acc, r) => ({
      verifiedQr: acc.verifiedQr + r.verifiedQr,
      manual: acc.manual + r.manual,
      guest: acc.guest + r.guest,
      payablePlates: acc.payablePlates + r.payablePlates,
      rebateDeducted: acc.rebateDeducted + r.rebateDeducted,
    }),
    { verifiedQr: 0, manual: 0, guest: 0, payablePlates: 0, rebateDeducted: 0 }
  );

  const flaggedSessions: FlaggedSession[] = [];
  for (const sess of sessionMap.values()) {
    const manualPct = sess.total > 0 ? (sess.manual / sess.total) * 100 : 0;
    if (sess.total >= 10 && manualPct > 5) {
      flaggedSessions.push({
        date: sess.date,
        messId: sess.messId,
        mealType: sess.mealType,
        reasonType: 'HIGH_MANUAL',
        badge: `${manualPct.toFixed(1)}% manual`,
        detail: `${sess.manual} of ${sess.total} scans entered by roll number.`,
      });
    }

    // Sliding window check for >= 10 scans within 10 seconds
    sess.timestamps.sort((a, b) => a - b);
    let maxBurst = 0;
    let left = 0;
    for (let right = 0; right < sess.timestamps.length; right++) {
      while (sess.timestamps[right] - sess.timestamps[left] > 10_000) {
        left += 1;
      }
      maxBurst = Math.max(maxBurst, right - left + 1);
    }
    if (maxBurst >= 10) {
      flaggedSessions.push({
        date: sess.date,
        messId: sess.messId,
        mealType: sess.mealType,
        reasonType: 'BURST',
        badge: 'Burst',
        detail: `${maxBurst} scans recorded within 10 seconds.`,
      });
    }
  }

  return { rows, totals, flaggedSessions };
}

/**
 * Generates a formatted Excel reconciliation workbook (.xlsx) using ExcelJS (Spec Section 3.1 & 11.1).
 */
export async function generateBillingWorkbook(params: {
  startDate: string;
  endDate: string;
  messId?: MessId | 'ALL';
}): Promise<ExcelJS.Workbook> {
  const { rows, totals } = await buildBillingSummary(params);
  const where: Record<string, unknown> = {
    date: { gte: params.startDate, lte: params.endDate },
  };
  if (params.messId && params.messId !== 'ALL') {
    where.messId = params.messId;
  }

  const detailedLogs = await prisma.mealLog.findMany({
    where,
    orderBy: [{ date: 'desc' }, { scannedAt: 'desc' }],
    include: {
      student: { select: { name: true, rollNumber: true } },
      scannedByVendor: { select: { username: true } },
    },
    take: 20_000,
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Mess Pass — Office of the Chief Warden';
  wb.created = new Date();

  // Sheet 1: Reconciliation Summary
  const summarySheet = wb.addWorksheet('Reconciliation Summary');
  summarySheet.columns = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Mess', key: 'mess', width: 12 },
    { header: 'Verified QR', key: 'verifiedQr', width: 14 },
    { header: 'Manual Overrides', key: 'manual', width: 18 },
    { header: 'Guest Coupons', key: 'guest', width: 16 },
    { header: 'Payable Plates', key: 'payablePlates', width: 16 },
    { header: 'Rebate Deducted', key: 'rebateDeducted', width: 18 },
  ];

  summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summarySheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1B2A41' },
  };

  for (const r of rows) {
    summarySheet.addRow({
      date: r.date,
      mess: r.messId === 'MESS_A' ? 'Mess A' : 'Mess B',
      verifiedQr: r.verifiedQr,
      manual: r.manual,
      guest: r.guest,
      payablePlates: r.payablePlates,
      rebateDeducted: r.rebateDeducted,
    });
  }

  const totalRow = summarySheet.addRow({
    date: 'TOTAL',
    mess: '',
    verifiedQr: totals.verifiedQr,
    manual: totals.manual,
    guest: totals.guest,
    payablePlates: totals.payablePlates,
    rebateDeducted: totals.rebateDeducted,
  });
  totalRow.font = { bold: true };

  // Sheet 2: Detailed Meal Logs
  const detailSheet = wb.addWorksheet('Detailed Meal Logs');
  detailSheet.columns = [
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Meal', key: 'mealType', width: 14 },
    { header: 'Mess', key: 'mess', width: 12 },
    { header: 'Roll Number', key: 'rollNumber', width: 16 },
    { header: 'Student Name', key: 'name', width: 24 },
    { header: 'Entry Mode', key: 'mode', width: 14 },
    { header: 'Vendor Account', key: 'vendor', width: 18 },
    { header: 'Scanned At (UTC)', key: 'scannedAt', width: 24 },
  ];

  detailSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  detailSheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1B2A41' },
  };

  for (const log of detailedLogs) {
    detailSheet.addRow({
      date: log.date,
      mealType: log.mealType,
      mess: log.messId === 'MESS_A' ? 'Mess A' : 'Mess B',
      rollNumber: log.rollNumber,
      name: log.student.name,
      mode: log.manualOverride ? 'Manual' : 'QR Scan',
      vendor: log.scannedByVendor.username,
      scannedAt: log.scannedAt.toISOString(),
    });
  }

  return wb;
}
