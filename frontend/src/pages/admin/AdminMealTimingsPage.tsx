import React, { useEffect, useState } from 'react';
import { apiFetch, ApiError } from '../../lib/api';
import { AdminLayout } from './AdminLayout';
import { Button } from '../../components/ui/Button';
import { Banner } from '../../components/ui/Banner';

interface MealTimingRow {
  mealType: 'BREAKFAST' | 'LUNCH' | 'SNACKS' | 'DINNER';
  startTime: string;
  endTime: string;
  skipCutoffHours: number;
  isActive: boolean;
}

interface DateOverrideRow {
  id: string;
  date: string;
  reason: string;
  changes: Array<{ mealType: string; startTime: string; endTime: string; isActive: boolean }>;
}

export const AdminMealTimingsPage: React.FC = () => {
  const [timings, setTimings] = useState<MealTimingRow[]>([]);
  const [overrides, setOverrides] = useState<DateOverrideRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  // Add date override form
  const [addingOverride, setAddingOverride] = useState(false);
  const [ovDate, setOvDate] = useState('');
  const [ovReason, setOvReason] = useState('');
  const [ovMeal, setOvMeal] = useState<'BREAKFAST' | 'LUNCH' | 'SNACKS' | 'DINNER'>('BREAKFAST');
  const [ovStart, setOvStart] = useState('08:30');
  const [ovEnd, setOvEnd] = useState('10:30');

  useEffect(() => {
    apiFetch<{ timings: MealTimingRow[] }>('/api/admin/meal-timings').then((res) =>
      setTimings(res.timings)
    );
    apiFetch<{ overrides: DateOverrideRow[] }>('/api/admin/date-overrides')
      .then((res) => setOverrides(res.overrides))
      .catch(() => undefined);
  }, []);

  const updateRow = (idx: number, patch: Partial<MealTimingRow>) => {
    setTimings((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ timings: MealTimingRow[] }>('/api/admin/meal-timings', {
        method: 'PUT',
        body: JSON.stringify({ timings }),
      });
      setTimings(res.timings);
      setMessage({ tone: 'success', text: 'Meal timings saved. Scanners use the new windows on the next scan.' });
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to save meal timings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ovDate || !ovReason.trim()) return;
    try {
      const res = await apiFetch<{ override: DateOverrideRow }>('/api/admin/date-overrides', {
        method: 'POST',
        body: JSON.stringify({
          date: ovDate,
          reason: ovReason.trim(),
          changes: [{ mealType: ovMeal, startTime: ovStart, endTime: ovEnd, isActive: true }],
        }),
      });
      setOverrides((prev) => [...prev.filter((o) => o.date !== res.override.date), res.override]);
      setAddingOverride(false);
      setOvDate('');
      setOvReason('');
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof ApiError ? err.message : 'Failed to save override.' });
    }
  };

  const handleDeleteOverride = async (id: string) => {
    await apiFetch(`/api/admin/date-overrides/${id}`, { method: 'DELETE' });
    setOverrides((prev) => prev.filter((o) => o.id !== id));
  };

  const toTimelinePct = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    const mins = h * 60 + m;
    return Math.max(0, Math.min(100, ((mins - 360) / (1380 - 360)) * 100));
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-signage text-[1.75rem] text-ink">Meal timings</h1>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save changes'}
          </Button>
        </div>

        {message && <Banner tone={message.tone}>{message.text}</Banner>}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-6">
            {/* Standard day */}
            <div className="rounded-surface bg-white border border-[#DCE2EA] p-6 space-y-4">
              <div>
                <h2 className="font-bold text-[1rem] text-ink">Standard day</h2>
                <p className="text-[0.8125rem] text-ink-soft">
                  Times are in campus time (IST). Scanners follow these windows.
                </p>
              </div>

              <div className="divide-y divide-[#EEF2F6]">
                {timings.map((row, idx) => (
                  <div key={row.mealType} className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 sm:gap-3 items-center py-3">
                    <div className="col-span-1 sm:col-span-3 font-bold text-[0.875rem] text-ink">
                      {row.mealType.charAt(0) + row.mealType.slice(1).toLowerCase()}
                    </div>
                    <div className="col-span-1 sm:col-span-3 sm:order-last flex items-center justify-end">
                      <label className="text-[0.8125rem] text-ink-soft flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.isActive}
                          onChange={(e) => updateRow(idx, { isActive: e.target.checked })}
                          className="h-4 w-4 accent-entry-ok"
                        />
                        Serving
                      </label>
                    </div>
                    <div className="col-span-1 sm:col-span-3">
                      <input
                        type="time"
                        value={row.startTime}
                        onChange={(e) => updateRow(idx, { startTime: e.target.value })}
                        aria-label={`${row.mealType} opens`}
                        className="w-full h-10 rounded-control border border-[#B8C2CE] px-2.5 sm:px-3 text-[0.875rem] tabular-nums"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-3">
                      <input
                        type="time"
                        value={row.endTime}
                        onChange={(e) => updateRow(idx, { endTime: e.target.value })}
                        aria-label={`${row.mealType} closes`}
                        className="w-full h-10 rounded-control border border-[#B8C2CE] px-2.5 sm:px-3 text-[0.875rem] tabular-nums"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Date overrides for exams & holidays (UI Spec Page 21) */}
            <div className="rounded-surface bg-white border border-[#DCE2EA] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-[1rem] text-ink">Date overrides</h2>
                  <p className="text-[0.8125rem] text-ink-soft">
                    Replace the standard day for exams, holidays, or events.
                  </p>
                </div>
                <Button variant="secondary" onClick={() => setAddingOverride((v) => !v)}>
                  {addingOverride ? 'Close' : 'Add override'}
                </Button>
              </div>

              {addingOverride && (
                <form
                  onSubmit={handleAddOverride}
                  className="rounded-control border border-[#DCE2EA] bg-[#F7F9FB] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3"
                >
                  <input
                    type="date"
                    value={ovDate}
                    onChange={(e) => setOvDate(e.target.value)}
                    required
                    className="h-10 rounded-control border border-[#B8C2CE] bg-white px-3 text-[0.875rem] tabular-nums"
                  />
                  <input
                    type="text"
                    placeholder="Reason (e.g. End-semester exam day)"
                    value={ovReason}
                    onChange={(e) => setOvReason(e.target.value)}
                    required
                    className="h-10 rounded-control border border-[#B8C2CE] bg-white px-3 text-[0.875rem]"
                  />
                  <select
                    value={ovMeal}
                    onChange={(e) => setOvMeal(e.target.value as MealTimingRow['mealType'])}
                    className="h-10 rounded-control border border-[#B8C2CE] bg-white px-3 text-[0.875rem]"
                  >
                    <option value="BREAKFAST">Breakfast</option>
                    <option value="LUNCH">Lunch</option>
                    <option value="SNACKS">Snacks</option>
                    <option value="DINNER">Dinner</option>
                  </select>
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      value={ovStart}
                      onChange={(e) => setOvStart(e.target.value)}
                      className="flex-1 h-10 rounded-control border border-[#B8C2CE] bg-white px-2 text-[0.875rem] tabular-nums"
                    />
                    <span className="text-ink-soft">&ndash;</span>
                    <input
                      type="time"
                      value={ovEnd}
                      onChange={(e) => setOvEnd(e.target.value)}
                      className="flex-1 h-10 rounded-control border border-[#B8C2CE] bg-white px-2 text-[0.875rem] tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end">
                    <Button type="submit">Save override</Button>
                  </div>
                </form>
              )}

              {overrides.length === 0 ? (
                <p className="text-[0.875rem] text-ink-soft">No upcoming date overrides scheduled.</p>
              ) : (
                <div className="divide-y divide-[#EEF2F6]">
                  {overrides.map((ov) => (
                    <div key={ov.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-[0.875rem]">
                      <div className="space-y-0.5">
                        <p className="font-bold text-ink tabular-nums">
                          {ov.date} &middot; {ov.reason}
                        </p>
                        <p className="text-[0.8125rem] text-ink-soft tabular-nums">
                          {ov.changes
                            .map((c) => `${c.mealType} ${c.startTime}–${c.endTime}`)
                            .join(', ')}
                        </p>
                      </div>
                      <Button variant="secondary" onClick={() => handleDeleteOverride(ov.id)}>
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Today at a glance */}
          <div className="lg:col-span-5 rounded-surface bg-white border border-[#DCE2EA] p-6 space-y-4">
            <div>
              <h2 className="font-bold text-[1rem] text-ink">Today at a glance</h2>
              <p className="text-[0.8125rem] text-ink-soft">Preview of the windows above, 6 AM to 11 PM.</p>
            </div>

            <div className="space-y-2">
              <div className="relative h-8 rounded-control bg-[#EDF0F3] overflow-hidden">
                {timings
                  .filter((t) => t.isActive)
                  .map((t) => {
                    const left = toTimelinePct(t.startTime);
                    const right = toTimelinePct(t.endTime);
                    return (
                      <div
                        key={t.mealType}
                        title={`${t.mealType}: ${t.startTime}–${t.endTime}`}
                        className="absolute top-1 bottom-1 rounded bg-mess-a"
                        style={{ left: `${left}%`, width: `${Math.max(2, right - left)}%` }}
                      />
                    );
                  })}
              </div>
              <div className="flex justify-between text-[0.75rem] text-ink-soft tabular-nums">
                <span>6:00</span>
                <span>9:00</span>
                <span>12:00</span>
                <span>15:00</span>
                <span>18:00</span>
                <span>21:00</span>
                <span>23:00</span>
              </div>
            </div>

            <Banner tone="caution">
              Changing a window during a meal takes effect on the next scan. Vendors see the new time without reloading.
            </Banner>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
};
