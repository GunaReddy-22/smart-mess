import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, apiUrl } from '../../lib/api';
import { AdminLayout } from './AdminLayout';
import { Chip } from '../../components/ui/Chip';

interface BillingRow {
  date: string;
  messId: 'MESS_A' | 'MESS_B';
  verifiedQr: number;
  manual: number;
  guest: number;
  payablePlates: number;
  rebateDeducted: number;
}

interface BillingSummaryResponse {
  startDate: string;
  endDate: string;
  messId: string;
  rows: BillingRow[];
  totals: {
    verifiedQr: number;
    manual: number;
    guest: number;
    payablePlates: number;
    rebateDeducted: number;
  };
  flaggedSessions: Array<{
    date: string;
    messId: 'MESS_A' | 'MESS_B';
    mealType: string;
    badge: string;
    detail: string;
  }>;
}

export const AdminReportsPage: React.FC = () => {
  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 6 * 86400 * 1000).toISOString().slice(0, 10);

  const [startDate, setStartDate] = useState(weekAgo);
  const [endDate, setEndDate] = useState(today);
  const [messId, setMessId] = useState('ALL');
  const [plateRate, setPlateRate] = useState(55);
  const [guestRate, setGuestRate] = useState(75);
  const [data, setData] = useState<BillingSummaryResponse | null>(null);

  const loadSummary = useCallback(async () => {
    const params = new URLSearchParams({ startDate, endDate, messId });
    const res = await apiFetch<BillingSummaryResponse>(`/api/admin/reports/summary?${params.toString()}`);
    setData(res);
  }, [startDate, endDate, messId]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const exportUrl = apiUrl(
    `/api/admin/reports/export?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(
      endDate
    )}&messId=${encodeURIComponent(messId)}`
  );

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-signage text-[28px] text-ink">Billing reports</h1>
          <a
            href={exportUrl}
            className="inline-flex items-center rounded-control bg-ink px-4 py-2.5 text-[14px] font-bold text-white hover:bg-[#243652]"
          >
            Export Excel
          </a>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap gap-3 items-end">
          <label className="text-[13px] font-bold text-ink flex flex-col gap-1">
            From
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[14px] font-normal tabular-nums"
            />
          </label>
          <label className="text-[13px] font-bold text-ink flex flex-col gap-1">
            To
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[14px] font-normal tabular-nums"
            />
          </label>
          <label className="text-[13px] font-bold text-ink flex flex-col gap-1">
            Mess
            <select
              value={messId}
              onChange={(e) => setMessId(e.target.value)}
              className="rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[14px] font-normal"
            >
              <option value="ALL">Both messes</option>
              <option value="MESS_A">Mess A</option>
              <option value="MESS_B">Mess B</option>
            </select>
          </label>
          <label className="text-[13px] font-bold text-ink flex flex-col gap-1">
            Plate rate (₹)
            <input
              type="number"
              min={0}
              value={plateRate}
              onChange={(e) => setPlateRate(Math.max(0, Number(e.target.value)))}
              className="w-28 rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[14px] font-normal tabular-nums"
            />
          </label>
          <label className="text-[13px] font-bold text-ink flex flex-col gap-1">
            Guest rate (₹)
            <input
              type="number"
              min={0}
              value={guestRate}
              onChange={(e) => setGuestRate(Math.max(0, Number(e.target.value)))}
              className="w-28 rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[14px] font-normal tabular-nums"
            />
          </label>
        </div>

        {data && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-surface bg-white border border-[#D8E0E8] p-4">
              <p className="text-[12px] text-ink-soft font-bold uppercase">Estimated vendor payout</p>
              <p className="mt-1 font-signage text-[26px] text-ink tabular-nums">
                ₹{(
                  (data.totals.verifiedQr + data.totals.manual) * plateRate +
                  data.totals.guest * guestRate
                ).toLocaleString()}
              </p>
              <p className="text-[12px] text-ink-soft tabular-nums">
                {data.totals.payablePlates.toLocaleString()} payable plates
              </p>
            </div>
            <div className="rounded-surface bg-white border border-[#D8E0E8] p-4">
              <p className="text-[12px] text-ink-soft font-bold uppercase">Guest pass billing</p>
              <p className="mt-1 font-signage text-[26px] text-ink tabular-nums">
                ₹{(data.totals.guest * guestRate).toLocaleString()}
              </p>
              <p className="text-[12px] text-ink-soft tabular-nums">
                {data.totals.guest.toLocaleString()} guest coupons redeemed
              </p>
            </div>
            <div className="rounded-surface bg-white border border-[#D8E0E8] p-4">
              <p className="text-[12px] text-ink-soft font-bold uppercase">Rebate deduction value</p>
              <p className="mt-1 font-signage text-[26px] text-ink tabular-nums">
                ₹{(data.totals.rebateDeducted * plateRate).toLocaleString()}
              </p>
              <p className="text-[12px] text-ink-soft tabular-nums">
                {data.totals.rebateDeducted.toLocaleString()} rebate meal-days deducted
              </p>
            </div>
          </div>
        )}

        {/* Reconciliation Table + Flagged Sessions (UI Spec Page 22) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-8 rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-[14px] border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EBF1] text-[13px] text-ink-soft">
                    <th className="py-3 px-4 text-left font-bold">Date</th>
                    <th className="py-3 px-4 text-left font-bold">Mess</th>
                    <th className="py-3 px-4 text-right font-bold">Verified QR</th>
                    <th className="py-3 px-4 text-right font-bold">Manual</th>
                    <th className="py-3 px-4 text-right font-bold">Guest</th>
                    <th className="py-3 px-4 text-right font-bold">Payable plates</th>
                    <th className="py-3 px-4 text-right font-bold">Rebate deducted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {(!data || data.rows.length === 0) ? (
                    <tr>
                      <td colSpan={7} className="py-6 px-4 text-ink-soft">
                        No meal logs recorded in this date range.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {data.rows.map((r) => (
                        <tr key={`${r.date}-${r.messId}`}>
                          <td className="py-3 px-4 tabular-nums text-ink">{r.date}</td>
                          <td className="py-3 px-4">
                            <Chip tone={r.messId === 'MESS_A' ? 'mess-a' : 'mess-b'}>
                              {r.messId === 'MESS_A' ? 'Mess A' : 'Mess B'}
                            </Chip>
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">{r.verifiedQr.toLocaleString()}</td>
                          <td className="py-3 px-4 text-right tabular-nums">{r.manual.toLocaleString()}</td>
                          <td className="py-3 px-4 text-right tabular-nums">{r.guest.toLocaleString()}</td>
                          <td className="py-3 px-4 text-right tabular-nums font-bold">
                            {r.payablePlates.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-ink-soft">
                            {r.rebateDeducted.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#F8FAFC] font-bold border-t-2 border-[#D8E0E8]">
                        <td className="py-3 px-4" colSpan={2}>
                          Total
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {data.totals.verifiedQr.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {data.totals.manual.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {data.totals.guest.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {data.totals.payablePlates.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {data.totals.rebateDeducted.toLocaleString()}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
            <p className="px-4 py-3 text-[12px] text-ink-soft border-t border-[#E6EBF1]">
              Payable plates = verified QR + manual + guest. Rebate days are shown separately and not billed.
            </p>
          </div>

          {/* Flagged Sessions */}
          <div className="lg:col-span-4 rounded-surface bg-white border border-[#D8E0E8] p-5 space-y-3">
            <div>
              <h2 className="font-bold text-[16px] text-ink">Flagged sessions</h2>
              <p className="text-[12px] text-ink-soft">Manual entries above 5% of scans, or 10+ scans in 10 seconds.</p>
            </div>
            {(!data || data.flaggedSessions.length === 0) ? (
              <p className="text-[13px] text-ink-soft">No flagged sessions in this date range.</p>
            ) : (
              <ul className="space-y-3">
                {data.flaggedSessions.map((f, idx) => (
                  <li key={idx} className="rounded-control border border-[#E6EBF1] p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[13px] text-ink">
                        {f.messId === 'MESS_A' ? 'Mess A' : 'Mess B'} &middot; {f.mealType} &middot; {f.date}
                      </span>
                      <Chip tone="rebate">{f.badge}</Chip>
                    </div>
                    <p className="text-[13px] text-ink-soft">{f.detail}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </AdminLayout>
  );
};
