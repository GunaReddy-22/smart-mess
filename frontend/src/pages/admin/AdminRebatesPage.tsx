import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '../../lib/api';
import { MessId, StudentStatus } from '../../types/api';
import { AdminLayout } from './AdminLayout';
import { Button } from '../../components/ui/Button';
import { Chip } from '../../components/ui/Chip';
import { Banner } from '../../components/ui/Banner';
import { TableSkeleton } from '../../components/ui/TableSkeleton';
import { IconCheck, IconRefresh, IconX } from '../../components/ui/Icons';

type ApprovalFilter = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';

interface RebateRow {
  id: string;
  studentId: string;
  rollNumber: string;
  studentName: string;
  allottedMess: MessId;
  studentStatus: StudentStatus;
  startDate: string;
  endDate: string;
  reason: string;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reviewedBy: string | null;
  createdAt: string;
}

function daysInclusive(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00Z`).getTime();
  const e = new Date(`${end}T00:00:00Z`).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 1;
  return Math.round((e - s) / 86400000) + 1;
}

export const AdminRebatesPage: React.FC = () => {
  const [filter, setFilter] = useState<ApprovalFilter>('PENDING');
  const [rebates, setRebates] = useState<RebateRow[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadRebates = useCallback(async () => {
    setLoading(true);
    try {
      const qs = filter === 'ALL' ? '' : `?status=${filter}`;
      const res = await apiFetch<{ pendingCount: number; rebates: RebateRow[] }>(
        `/api/admin/rebates${qs}`
      );
      setRebates(res.rebates);
      setPendingCount(res.pendingCount);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadRebates();
  }, [loadRebates]);

  const handleDecision = async (row: RebateRow, decision: 'APPROVED' | 'REJECTED') => {
    setBusyId(row.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ appliedImmediately: boolean }>(`/api/admin/rebates/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setFeedback(
        decision === 'APPROVED'
          ? res.appliedImmediately
            ? `Approved rebate for ${row.studentName} (${row.rollNumber}). Pass paused immediately.`
            : `Approved rebate for ${row.studentName} (${row.rollNumber}) for ${row.startDate} to ${row.endDate}.`
          : `Rejected rebate request for ${row.studentName} (${row.rollNumber}).`
      );
      await loadRebates();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to update rebate request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncToday = async () => {
    setSyncing(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/rebates/sync-today', {
        method: 'POST',
      });
      setFeedback(res.message);
      await loadRebates();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Rebate sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-signage text-[1.75rem] text-ink">Rebates &amp; leave</h1>
            <p className="text-[0.875rem] text-ink-soft">
              Approve or reject student mess leave requests. Approved leaves covering today pause entry automatically.
            </p>
          </div>
          <Button variant="secondary" onClick={handleSyncToday} disabled={syncing}>
            <span className="inline-flex items-center gap-2">
              <IconRefresh size={14} />
              <span>{syncing ? 'Syncing...' : 'Sync due rebates for today'}</span>
            </span>
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as ApprovalFilter[]).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={[
                'rounded-control px-3.5 py-2 text-[0.8125rem] font-bold border transition-colors',
                filter === tab
                  ? 'bg-ink text-white border-ink'
                  : 'bg-white text-ink border-[#C7D0DB] hover:bg-[#F7F9FB]',
              ].join(' ')}
            >
              {tab === 'PENDING'
                ? `Pending (${pendingCount})`
                : tab === 'ALL'
                ? 'All requests'
                : tab.charAt(0) + tab.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        {feedback && <Banner tone="success">{feedback}</Banner>}
        {errorMsg && <Banner tone="error">{errorMsg}</Banner>}

        <div className="rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
          {loading ? (
            <TableSkeleton columns={5} rows={5} />
          ) : rebates.length === 0 ? (
            <p className="p-6 text-[0.875rem] text-ink-soft">
              No {filter === 'ALL' ? '' : filter.toLowerCase()} rebate requests found.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[0.875rem] border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EBF1] text-[0.8125rem] text-ink-soft">
                    <th className="py-3 px-4 font-bold">Student</th>
                    <th className="py-3 px-4 font-bold">Mess</th>
                    <th className="py-3 px-4 font-bold">Leave dates</th>
                    <th className="py-3 px-4 font-bold">Reason</th>
                    <th className="py-3 px-4 font-bold">Status / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {rebates.map((r) => {
                    const days = daysInclusive(r.startDate, r.endDate);
                    return (
                      <tr key={r.id}>
                        <td className="py-3 px-4">
                          <p className="font-bold text-ink">{r.studentName}</p>
                          <p className="text-[0.75rem] text-ink-soft tabular-nums">{r.rollNumber}</p>
                        </td>
                        <td className="py-3 px-4">
                          <Chip tone={r.allottedMess === 'MESS_A' ? 'mess-a' : 'mess-b'}>
                            {r.allottedMess === 'MESS_A' ? 'Mess A' : 'Mess B'}
                          </Chip>
                        </td>
                        <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                          <p className="font-bold text-ink">
                            {r.startDate} &rarr; {r.endDate}
                          </p>
                          <p className="text-[0.75rem] text-ink-soft">
                            {days} {days === 1 ? 'day' : 'days'}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-ink max-w-[260px]">{r.reason}</td>
                        <td className="py-3 px-4">
                          {r.approvalStatus === 'PENDING' ? (
                            <div className="flex flex-wrap gap-2">
                              <Button
                                disabled={busyId === r.id}
                                onClick={() => handleDecision(r, 'APPROVED')}
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <IconCheck size={14} />
                                  <span>Approve</span>
                                </span>
                              </Button>
                              <Button
                                variant="danger-outline"
                                disabled={busyId === r.id}
                                onClick={() => handleDecision(r, 'REJECTED')}
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <IconX size={14} />
                                  <span>Reject</span>
                                </span>
                              </Button>
                            </div>
                          ) : (
                            <div>
                              <Chip
                                tone={
                                  r.approvalStatus === 'APPROVED'
                                    ? 'active'
                                    : r.approvalStatus === 'REJECTED'
                                    ? 'suspended'
                                    : 'paused'
                                }
                              >
                                {r.approvalStatus}
                              </Chip>
                              {r.reviewedBy && (
                                <p className="mt-1 text-[0.75rem] text-ink-soft">by {r.reviewedBy}</p>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AdminLayout>
  );
};
