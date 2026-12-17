import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, wsUrl } from '../../lib/api';
import { AdminLayout } from './AdminLayout';
import { Chip } from '../../components/ui/Chip';

interface MessOverviewStats {
  messId: 'MESS_A' | 'MESS_B';
  entered: number;
  allotted: number;
  onRebate: number;
  expected: number;
  manualCount: number;
  manualPercent: number;
  buckets: Array<{ label: string; count: number }>;
}

interface OverviewResponse {
  date: string;
  campusTime: string;
  activeMeal: { mealType: string; startTime: string; endTime: string } | null;
  nextMeal: { mealType: string; startTime: string; endTime: string } | null;
  messA: MessOverviewStats;
  messB: MessOverviewStats;
  latestEntries: Array<{
    id: string;
    time: string;
    studentName: string;
    rollNumber: string;
    messId: 'MESS_A' | 'MESS_B';
    entryType: string;
  }>;
  needsReview: Array<{ type: string; title: string; detail: string }>;
}

export const AdminOverviewPage: React.FC = () => {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [wsLive, setWsLive] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiFetch<OverviewResponse>('/api/admin/overview');
      setData(res);
    } catch {
      // ignore transient errors
    }
  }, []);

  useEffect(() => {
    loadOverview();
    const ws = new WebSocket(wsUrl('/ws/live-headcount'));
    ws.onopen = () => setWsLive(true);
    ws.onclose = () => setWsLive(false);
    ws.onmessage = () => loadOverview();

    const poll = window.setInterval(loadOverview, 15_000);
    return () => {
      ws.close();
      window.clearInterval(poll);
    };
  }, [loadOverview]);

  const maxBucket = data
    ? Math.max(
        1,
        ...data.messA.buckets.map((b) => b.count),
        ...data.messB.buckets.map((b) => b.count)
      )
    : 1;

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-signage text-[28px] text-ink">Today&apos;s meals</h1>
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span
              className={[
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold whitespace-nowrap',
                wsLive ? 'bg-[#E4F5E9] text-[#14652B]' : 'bg-caution-bg text-caution-text',
              ].join(' ')}
            >
              <span className={`h-2 w-2 rounded-full ${wsLive ? 'bg-entry-ok' : 'bg-[#B4690E]'}`} />
              {wsLive ? 'Live' : 'Reconnecting'}
            </span>
            {data?.activeMeal && (
              <span className="rounded-full bg-white border border-[#DCE2EA] px-3 py-1 font-bold text-ink whitespace-nowrap">
                {data.activeMeal.mealType.charAt(0) + data.activeMeal.mealType.slice(1).toLowerCase()} &middot; open
                until {data.activeMeal.endTime}
              </span>
            )}
          </div>
        </div>

        {/* Two ledgers, one scale (UI Spec Page 18) */}
        {data && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <MessLedgerCard stats={data.messA} maxBucket={maxBucket} />
              <MessLedgerCard stats={data.messB} maxBucket={maxBucket} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
              {/* Latest entries */}
              <div className="lg:col-span-2 rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E6EBF1]">
                  <h2 className="font-bold text-[16px] text-ink">Latest entries</h2>
                </div>
                {data.latestEntries.length === 0 ? (
                  <p className="p-5 text-[14px] text-ink-soft">No meal entries recorded yet today.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[14px] border-collapse">
                      <thead>
                        <tr className="border-b border-[#E6EBF1] text-[13px] text-ink-soft">
                          <th className="py-2.5 px-4 font-bold">Time</th>
                          <th className="py-2.5 px-4 font-bold">Student</th>
                          <th className="py-2.5 px-4 font-bold">Roll number</th>
                          <th className="py-2.5 px-4 font-bold">Mess</th>
                          <th className="py-2.5 px-4 font-bold">Entry</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF2F6]">
                        {data.latestEntries.map((entry) => (
                          <tr key={entry.id}>
                            <td className="py-2.5 px-4 tabular-nums text-ink-soft">{entry.time}</td>
                            <td className="py-2.5 px-4 font-bold text-ink">{entry.studentName}</td>
                            <td className="py-2.5 px-4 tabular-nums text-ink">{entry.rollNumber}</td>
                            <td className="py-2.5 px-4">
                              <Chip tone={entry.messId === 'MESS_A' ? 'mess-a' : 'mess-b'}>
                                {entry.messId === 'MESS_A' ? 'Mess A' : 'Mess B'}
                              </Chip>
                            </td>
                            <td className="py-2.5 px-4">
                              {entry.entryType === 'Manual' ? (
                                <Chip tone="rebate">Manual</Chip>
                              ) : (
                                <span className="text-ink-soft">QR scan</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Needs review */}
              <div className="rounded-surface bg-white border border-[#D8E0E8] p-5 space-y-3">
                <h2 className="font-bold text-[16px] text-ink">Needs review</h2>
                {data.needsReview.length === 0 ? (
                  <p className="text-[14px] text-ink-soft">
                    All meal sessions are within normal limits. No manual-override or offline-conflict alerts.
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {data.needsReview.map((item, idx) => (
                      <li
                        key={idx}
                        className="rounded-control bg-caution-bg/70 border border-[#E3C381] p-3 text-[13px] text-caution-text"
                      >
                        <p className="font-bold">{item.title}</p>
                        <p className="mt-0.5">{item.detail}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AdminLayout>
  );
};

const MessLedgerCard: React.FC<{ stats: MessOverviewStats; maxBucket: number }> = ({
  stats,
  maxBucket,
}) => {
  const isMessA = stats.messId === 'MESS_A';
  const pct = stats.expected > 0 ? Math.min(100, (stats.entered / stats.expected) * 100) : 0;

  return (
    <div className="rounded-surface bg-white border border-[#D8E0E8] p-5 space-y-4">
      <div className="flex items-center gap-2">
        <span className={`h-4 w-1 rounded-full ${isMessA ? 'bg-mess-a' : 'bg-mess-b'}`} />
        <h2 className="font-bold text-[15px] text-ink">{isMessA ? 'Mess A' : 'Mess B'}</h2>
      </div>

      <div className="flex items-baseline gap-2.5">
        <span className="font-signage text-[44px] leading-none text-ink tabular-nums">{stats.entered}</span>
        <span className="text-[14px] text-ink-soft tabular-nums">entered of {stats.expected} expected</span>
      </div>

      <div className="h-2.5 w-full rounded-full bg-[#E6EBF1] overflow-hidden">
        <div
          className={isMessA ? 'h-full bg-mess-a' : 'h-full bg-mess-b'}
          style={{ width: `${pct}%` }}
        />
      </div>

      <p className="text-[13px] text-ink-soft tabular-nums">
        {stats.allotted} allotted &minus; {stats.onRebate} on rebate
      </p>

      <div>
        <p className="text-[12px] text-ink-soft mb-2">Entries per 5 minutes</p>
        <div className="grid grid-cols-10 gap-1 sm:gap-1.5 items-end h-[80px]">
          {stats.buckets.map((b, idx) => (
            <div key={b.label} className="flex flex-col items-center gap-1 h-full justify-end min-w-0">
              <div
                className={`w-full rounded-t ${isMessA ? 'bg-mess-a' : 'bg-mess-b'}`}
                style={{ height: `${Math.max(6, (b.count / maxBucket) * 100)}%` }}
                title={`${b.label}: ${b.count}`}
              />
              <span
                className={[
                  'text-[9px] sm:text-[10px] text-ink-soft tabular-nums whitespace-nowrap',
                  idx % 2 === 0 ? 'visible' : 'invisible sm:visible',
                ].join(' ')}
              >
                {b.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
