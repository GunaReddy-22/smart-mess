import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import html2canvas from 'html2canvas';
import { apiFetch, ApiError } from '../../lib/api';
import { MessId } from '../../types/api';
import { AdminLayout } from './AdminLayout';
import { Button } from '../../components/ui/Button';
import { Chip } from '../../components/ui/Chip';
import { Banner } from '../../components/ui/Banner';
import { Field } from '../../components/ui/Field';
import { IconDownload, IconPlus, IconQr, IconX } from '../../components/ui/Icons';

type OpsTab = 'guests' | 'forecast' | 'feedback';
type MealType = 'BREAKFAST' | 'LUNCH' | 'SNACKS' | 'DINNER';

interface GuestCouponRow {
  id: string;
  couponToken: string;
  issuedForMess: MessId;
  validDate: string;
  mealType: MealType;
  hostRollNumber: string;
  status: 'ISSUED' | 'REDEEMED' | 'EXPIRED';
  redeemedAt: string | null;
  createdAt: string;
}

interface ForecastMess {
  messId: MessId;
  activeStudents: number;
  onRebate: number;
  meals: Array<{
    mealType: MealType;
    optedOut: number;
    guestPasses: number;
    expectedPlates: number;
  }>;
}

interface FeedbackResponse {
  averages: Array<{ messId: MessId; avgRating: number | null; count: number }>;
  feedbacks: Array<{
    id: string;
    messId: MessId;
    rating: number;
    comment: string | null;
    ticketStatus: 'NONE' | 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
    rollNumber: string;
    studentName: string;
    mealDate: string;
    mealType: MealType;
    createdAt: string;
  }>;
}

export const AdminOperationsPage: React.FC = () => {
  const today = new Date().toISOString().slice(0, 10);
  const [tab, setTab] = useState<OpsTab>('guests');
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Guest coupons
  const [coupons, setCoupons] = useState<GuestCouponRow[]>([]);
  const [guestMess, setGuestMess] = useState<MessId>('MESS_A');
  const [guestDate, setGuestDate] = useState(today);
  const [guestMeal, setGuestMeal] = useState<MealType>('LUNCH');
  const [guestHostRoll, setGuestHostRoll] = useState('');
  const [guestQty, setGuestQty] = useState(1);
  const [issuing, setIssuing] = useState(false);
  const [activeQrCoupon, setActiveQrCoupon] = useState<GuestCouponRow | null>(null);
  const qrCardRef = useRef<HTMLDivElement | null>(null);

  // Prep forecast
  const [forecastDate, setForecastDate] = useState(today);
  const [forecast, setForecast] = useState<ForecastMess[]>([]);

  // Feedback
  const [feedbackData, setFeedbackData] = useState<FeedbackResponse | null>(null);

  const loadCoupons = useCallback(async () => {
    const res = await apiFetch<{ coupons: GuestCouponRow[] }>('/api/admin/guest-coupons');
    setCoupons(res.coupons);
  }, []);

  const loadForecast = useCallback(async () => {
    const res = await apiFetch<{ forecast: ForecastMess[] }>(
      `/api/admin/operations/forecast?date=${encodeURIComponent(forecastDate)}`
    );
    setForecast(res.forecast);
  }, [forecastDate]);

  const loadFeedback = useCallback(async () => {
    const res = await apiFetch<FeedbackResponse>('/api/admin/feedback');
    setFeedbackData(res);
  }, []);

  useEffect(() => {
    loadCoupons();
    loadForecast();
    loadFeedback();
  }, [loadCoupons, loadForecast, loadFeedback]);

  const handleIssueGuestPass = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setFeedbackBanner(null);
    setIssuing(true);
    try {
      const res = await apiFetch<{ coupons: GuestCouponRow[] }>('/api/admin/guest-coupon', {
        method: 'POST',
        body: JSON.stringify({
          issuedForMess: guestMess,
          validDate: guestDate,
          mealType: guestMeal,
          hostRollNumber: guestHostRoll.trim().toUpperCase(),
          quantity: Number(guestQty) || 1,
        }),
      });
      setGuestHostRoll('');
      setFeedbackBanner(
        `Issued ${res.coupons.length} guest pass${res.coupons.length === 1 ? '' : 'es'} for ${
          guestMess === 'MESS_A' ? 'Mess A' : 'Mess B'
        } (${guestDate} · ${guestMeal}).`
      );
      if (res.coupons[0]) setActiveQrCoupon(res.coupons[0]);
      await Promise.all([loadCoupons(), loadForecast()]);
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Unable to issue guest pass.');
    } finally {
      setIssuing(false);
    }
  };

  const handleRevokeCoupon = async (id: string) => {
    setErrorBanner(null);
    setFeedbackBanner(null);
    try {
      await apiFetch(`/api/admin/guest-coupons/${id}/revoke`, { method: 'PATCH' });
      setFeedbackBanner('Guest pass revoked immediately.');
      await Promise.all([loadCoupons(), loadForecast()]);
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Unable to revoke guest pass.');
    }
  };

  const handleDownloadGuestPng = async () => {
    if (!qrCardRef.current || !activeQrCoupon) return;
    const canvas = await html2canvas(qrCardRef.current, { scale: 3, backgroundColor: '#FFFFFF' });
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `GuestPass_${activeQrCoupon.hostRollNumber}_${activeQrCoupon.validDate}.png`;
    link.click();
  };

  const handleTicketStatus = async (id: string, ticketStatus: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED') => {
    setErrorBanner(null);
    try {
      await apiFetch(`/api/admin/feedback/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ticketStatus }),
      });
      await loadFeedback();
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Unable to update ticket status.');
    }
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div>
          <h1 className="font-signage text-[1.75rem] text-ink">Guest passes &amp; prep</h1>
          <p className="text-[0.875rem] text-ink-soft">
            Issue single-use guest QR passes, monitor kitchen plate forecasts, and resolve verified diner hygiene tickets.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'guests', label: 'Guest passes' },
              { id: 'forecast', label: 'Kitchen prep forecast' },
              { id: 'feedback', label: 'Diner feedback & tickets' },
            ] as Array<{ id: OpsTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={[
                'rounded-control px-3.5 py-2 text-[0.8125rem] font-bold border transition-colors',
                tab === t.id
                  ? 'bg-ink text-white border-ink'
                  : 'bg-white text-ink border-[#C7D0DB] hover:bg-[#F7F9FB]',
              ].join(' ')}
            >
              {t.label}
            </button>
          ))}
        </div>

        {feedbackBanner && <Banner tone="success">{feedbackBanner}</Banner>}
        {errorBanner && <Banner tone="error">{errorBanner}</Banner>}

        {/* TAB 1: Guest Passes */}
        {tab === 'guests' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <form
              onSubmit={handleIssueGuestPass}
              className="lg:col-span-4 rounded-surface bg-white border border-[#D8E0E8] p-5 space-y-4"
            >
              <h2 className="font-bold text-[1rem] text-ink">Issue guest QR pass</h2>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[0.8125rem] font-bold text-ink">Mess</label>
                  <select
                    value={guestMess}
                    onChange={(e) => setGuestMess(e.target.value as MessId)}
                    className="w-full rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem]"
                  >
                    <option value="MESS_A">Mess A</option>
                    <option value="MESS_B">Mess B</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-[0.8125rem] font-bold text-ink">Meal</label>
                  <select
                    value={guestMeal}
                    onChange={(e) => setGuestMeal(e.target.value as MealType)}
                    className="w-full rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem]"
                  >
                    <option value="BREAKFAST">Breakfast</option>
                    <option value="LUNCH">Lunch</option>
                    <option value="SNACKS">Snacks</option>
                    <option value="DINNER">Dinner</option>
                  </select>
                </div>
              </div>

              <Field
                label="Valid date"
                type="date"
                value={guestDate}
                onChange={(e) => setGuestDate(e.target.value)}
                required
              />

              <Field
                label="Host roll number / department"
                placeholder="e.g. 241310022 or GUEST-CSE"
                value={guestHostRoll}
                onChange={(e) => setGuestHostRoll(e.target.value)}
                required
              />

              <Field
                label="Quantity (1–20)"
                type="number"
                min={1}
                max={20}
                value={guestQty}
                onChange={(e) => setGuestQty(Number(e.target.value))}
                required
              />

              <Button type="submit" fullWidth disabled={issuing || !guestHostRoll.trim()}>
                <span className="inline-flex items-center justify-center gap-2">
                  <IconPlus size={15} />
                  <span>{issuing ? 'Issuing...' : 'Generate guest QR'}</span>
                </span>
              </Button>
            </form>

            <div className="lg:col-span-8 rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E6EBF1]">
                <h2 className="font-bold text-[1rem] text-ink">Issued guest passes</h2>
              </div>
              {coupons.length === 0 ? (
                <p className="p-5 text-[0.875rem] text-ink-soft">No guest passes issued yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[0.875rem] border-collapse">
                    <thead>
                      <tr className="border-b border-[#E6EBF1] text-[0.8125rem] text-ink-soft">
                        <th className="py-3 px-4 font-bold">Host</th>
                        <th className="py-3 px-4 font-bold">Mess</th>
                        <th className="py-3 px-4 font-bold">Valid for</th>
                        <th className="py-3 px-4 font-bold">Status</th>
                        <th className="py-3 px-4 font-bold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F6]">
                      {coupons.map((c) => (
                        <tr key={c.id}>
                          <td className="py-3 px-4 font-bold text-ink tabular-nums">{c.hostRollNumber}</td>
                          <td className="py-3 px-4">
                            <Chip tone={c.issuedForMess === 'MESS_A' ? 'mess-a' : 'mess-b'}>
                              {c.issuedForMess === 'MESS_A' ? 'Mess A' : 'Mess B'}
                            </Chip>
                          </td>
                          <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                            {c.validDate} &middot; {c.mealType}
                          </td>
                          <td className="py-3 px-4">
                            <Chip
                              tone={
                                c.status === 'ISSUED'
                                  ? 'active'
                                  : c.status === 'REDEEMED'
                                  ? 'paused'
                                  : 'suspended'
                              }
                            >
                              {c.status}
                            </Chip>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => setActiveQrCoupon(c)}
                              className="inline-flex items-center gap-1 text-[0.8125rem] font-bold text-ink underline"
                            >
                              <IconQr size={14} />
                              <span>QR</span>
                            </button>
                            {c.status === 'ISSUED' && (
                              <button
                                type="button"
                                onClick={() => handleRevokeCoupon(c.id)}
                                className="text-[0.8125rem] font-bold text-rejected underline"
                              >
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: Kitchen Prep Forecast */}
        {tab === 'forecast' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-[0.8125rem] font-bold text-ink flex flex-col gap-1">
                Forecast date
                <input
                  type="date"
                  value={forecastDate}
                  onChange={(e) => setForecastDate(e.target.value)}
                  className="rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem] font-normal tabular-nums"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {forecast.map((m) => (
                <div key={m.messId} className="rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#E6EBF1] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-4 w-1 rounded-full ${m.messId === 'MESS_A' ? 'bg-mess-a' : 'bg-mess-b'}`}
                      />
                      <h2 className="font-bold text-[1rem] text-ink">
                        {m.messId === 'MESS_A' ? 'Mess A' : 'Mess B'}
                      </h2>
                    </div>
                    <span className="text-[0.8125rem] text-ink-soft tabular-nums">
                      {m.activeStudents} active &middot; {m.onRebate} on rebate
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[0.875rem] border-collapse">
                      <thead>
                        <tr className="border-b border-[#E6EBF1] text-[0.8125rem] text-ink-soft">
                          <th className="py-2.5 px-4 font-bold">Meal</th>
                          <th className="py-2.5 px-4 text-right font-bold">Opt-outs</th>
                          <th className="py-2.5 px-4 text-right font-bold">Guest passes</th>
                          <th className="py-2.5 px-4 text-right font-bold">Expected plates</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF2F6]">
                        {m.meals.map((row) => (
                          <tr key={row.mealType}>
                            <td className="py-2.5 px-4 font-bold text-ink">{row.mealType}</td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-ink-soft">
                              {row.optedOut}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-ink-soft">
                              {row.guestPasses}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums font-bold text-ink">
                              {row.expectedPlates}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: Feedback & Hygiene Tickets */}
        {tab === 'feedback' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(['MESS_A', 'MESS_B'] as MessId[]).map((mId) => {
                const avg = feedbackData?.averages.find((a) => a.messId === mId);
                return (
                  <div key={mId} className="rounded-surface bg-white border border-[#D8E0E8] p-5">
                    <p className="font-bold text-[0.875rem] text-ink">
                      {mId === 'MESS_A' ? 'Mess A' : 'Mess B'} average rating
                    </p>
                    <p className="mt-1 font-signage text-[2rem] text-ink tabular-nums">
                      {avg?.avgRating ? `${avg.avgRating} / 5` : 'No ratings yet'}
                    </p>
                    <p className="text-[0.8125rem] text-ink-soft tabular-nums">
                      {avg?.count ?? 0} verified diner review{(avg?.count ?? 0) === 1 ? '' : 's'}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
              {!feedbackData || feedbackData.feedbacks.length === 0 ? (
                <p className="p-6 text-[0.875rem] text-ink-soft">
                  No verified meal ratings or hygiene tickets submitted yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[0.875rem] border-collapse">
                    <thead>
                      <tr className="border-b border-[#E6EBF1] text-[0.8125rem] text-ink-soft">
                        <th className="py-3 px-4 font-bold">Diner</th>
                        <th className="py-3 px-4 font-bold">Mess / Meal</th>
                        <th className="py-3 px-4 font-bold">Rating &amp; Comment</th>
                        <th className="py-3 px-4 font-bold">Ticket</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F6]">
                      {feedbackData.feedbacks.map((f) => (
                        <tr key={f.id}>
                          <td className="py-3 px-4">
                            <p className="font-bold text-ink">{f.studentName}</p>
                            <p className="text-[0.75rem] text-ink-soft tabular-nums">{f.rollNumber}</p>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <p className="font-bold text-ink">{f.messId === 'MESS_A' ? 'Mess A' : 'Mess B'}</p>
                            <p className="text-[0.75rem] text-ink-soft tabular-nums">
                              {f.mealDate} &middot; {f.mealType}
                            </p>
                          </td>
                          <td className="py-3 px-4 max-w-[320px]">
                            <p className="font-bold text-ink tabular-nums">{f.rating} / 5</p>
                            {f.comment && <p className="text-ink-soft">{f.comment}</p>}
                          </td>
                          <td className="py-3 px-4">
                            {f.ticketStatus === 'NONE' ? (
                              <span className="text-[0.8125rem] text-ink-soft">No issue</span>
                            ) : (
                              <select
                                value={f.ticketStatus}
                                onChange={(e) =>
                                  handleTicketStatus(
                                    f.id,
                                    e.target.value as 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'
                                  )
                                }
                                className="rounded-control border border-[#B8C2CE] bg-white px-2.5 py-1.5 text-[0.8125rem] font-bold"
                              >
                                <option value="OPEN">OPEN</option>
                                <option value="IN_PROGRESS">IN PROGRESS</option>
                                <option value="RESOLVED">RESOLVED</option>
                              </select>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Guest QR Pass Preview Modal */}
        {activeQrCoupon && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          >
            <div className="w-full max-w-[380px] rounded-surface bg-white p-5 border-2 border-ink space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-signage text-[1.25rem] text-ink">Guest QR pass</h3>
                <button
                  type="button"
                  onClick={() => setActiveQrCoupon(null)}
                  aria-label="Close"
                  className="text-ink-soft hover:text-ink"
                >
                  <IconX size={18} />
                </button>
              </div>

              <div ref={qrCardRef} className="rounded-pass overflow-hidden border-2 border-ink bg-white">
                <div
                  className={`px-4 py-3 text-white flex items-center justify-between ${
                    activeQrCoupon.issuedForMess === 'MESS_A' ? 'bg-mess-a' : 'bg-mess-b'
                  }`}
                >
                  <span className="font-signage text-[1.375rem]">
                    {activeQrCoupon.issuedForMess === 'MESS_A' ? 'Mess A' : 'Mess B'}
                  </span>
                  <span className="text-[0.75rem] font-bold uppercase">Single-Use Guest</span>
                </div>
                <div className="p-5 flex flex-col items-center bg-white">
                  <QRCodeCanvas
                    value={activeQrCoupon.couponToken}
                    size={200}
                    level="H"
                    includeMargin={true}
                    bgColor="#FFFFFF"
                    fgColor="#000000"
                  />
                  <p className="mt-3 font-bold text-ink tabular-nums">
                    Host: {activeQrCoupon.hostRollNumber}
                  </p>
                  <p className="text-[0.8125rem] text-ink-soft tabular-nums">
                    {activeQrCoupon.validDate} &middot; {activeQrCoupon.mealType}
                  </p>
                </div>
              </div>

              <Button fullWidth onClick={handleDownloadGuestPng}>
                <span className="inline-flex items-center justify-center gap-2">
                  <IconDownload size={16} />
                  <span>Download guest pass PNG</span>
                </span>
              </Button>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};
