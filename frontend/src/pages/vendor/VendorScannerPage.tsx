import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import { apiFetch, ApiError } from '../../lib/api';
import { StaffProfile } from '../../types/api';
import {
  playEntryOkFeedback,
  playRecentlyScannedFeedback,
  playRejectedFeedback,
} from '../../lib/audio';
import {
  CachedRosterStudent,
  clearQueuedOfflineScans,
  enqueueOfflineScan,
  getQueuedOfflineScans,
  getSnapshotSavedAt,
  lookupOfflineStudent,
  saveRosterSnapshot,
} from '../../lib/offlineDb';
import { ScanOverlayData, ScanResultOverlay } from './ScanResultOverlay';
import { Button } from '../../components/ui/Button';
import { Field } from '../../components/ui/Field';
import { Banner } from '../../components/ui/Banner';
import { IconBarChart, IconCamera, IconKeyboard } from '../../components/ui/Icons';

type VendorTab = 'scan' | 'manual' | 'today';

interface LiveCountResponse {
  date: string;
  assignedMess: 'MESS_A' | 'MESS_B' | 'ALL';
  activeMeal: { mealType: string; startTime: string; endTime: string } | null;
  nextMeal: { mealType: string; startTime: string; endTime: string } | null;
  enteredCount: number;
  manualCount: number;
  manualPercent: number;
  recentScans: Array<{
    id: string;
    rollNumber: string;
    name: string;
    manualOverride: boolean;
    timeLabel: string;
  }>;
}

const SAME_QR_ABSENCE_RESET_MS = 1500;
const CLIENT_DEBOUNCE_MS = 4000;

export const VendorScannerPage: React.FC = () => {
  const navigate = useNavigate();
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [tab, setTab] = useState<VendorTab>('scan');
  const [online, setOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);

  const [live, setLive] = useState<LiveCountResponse | null>(null);
  const [overlay, setOverlay] = useState<ScanOverlayData | null>(null);

  const [manualRoll, setManualRoll] = useState('');
  const [manualSubmitting, setManualSubmitting] = useState(false);

  const [snapshotTime, setSnapshotTime] = useState<string | null>(null);
  const [queuedCount, setQueuedCount] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraDesired, setCameraDesired] = useState(true);
  const [cameraRetryTick, setCameraRetryTick] = useState(0);

  const lastScanRef = useRef<{ token: string; lastSeenTs: number; completedTs: number }>({
    token: '',
    lastSeenTs: 0,
    completedTs: 0,
  });
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cameraLifecycleRef = useRef<Promise<void>>(Promise.resolve());
  const busyRef = useRef(false);
  const overlayOpenRef = useRef(false);
  const liveRef = useRef<LiveCountResponse | null>(null);
  const queuedCountRef = useRef(0);
  liveRef.current = live;
  queuedCountRef.current = queuedCount;
  overlayOpenRef.current = overlay !== null;

  // Keep screen awake on a stand during peak meal windows (UI Spec Page 23)
  useEffect(() => {
    let wakeLock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          wakeLock = sentinel;
        })
        .catch(() => undefined);
    }
    return () => {
      wakeLock?.release().catch(() => undefined);
    };
  }, []);

  const refreshLiveCount = useCallback(async () => {
    try {
      const data = await apiFetch<LiveCountResponse>('/api/vendor/live-count');
      setLive(data);
    } catch {
      // Retain last known count when offline
    }
  }, []);

  const refreshOfflineSnapshot = useCallback(async () => {
    try {
      const snap = await apiFetch<{ savedAt: string; students: CachedRosterStudent[] }>(
        '/api/vendor/roster-snapshot'
      );
      await saveRosterSnapshot(snap.students, snap.savedAt);
      setSnapshotTime(snap.savedAt);
    } catch {
      const saved = await getSnapshotSavedAt();
      setSnapshotTime(saved);
    }
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    const queued = await getQueuedOfflineScans();
    setQueuedCount(queued.length);
    if (queued.length === 0 || !navigator.onLine) return;

    try {
      await apiFetch('/api/vendor/sync-offline', {
        method: 'POST',
        body: JSON.stringify({
          entries: queued.map((q) => ({
            qrToken: q.qrToken,
            rollNumber: q.rollNumber,
            manualOverride: q.manualOverride,
            scannedAt: q.scannedAt,
          })),
        }),
      });
      await clearQueuedOfflineScans();
      setQueuedCount(0);
      await refreshLiveCount();
    } catch {
      // Retry on next reconnect
    }
  }, [refreshLiveCount]);

  useEffect(() => {
    apiFetch<{ staff: StaffProfile }>('/api/staff/me')
      .then(async (res) => {
        setStaff(res.staff);
        await refreshLiveCount();
        await refreshOfflineSnapshot();
        const q = await getQueuedOfflineScans();
        setQueuedCount(q.length);
      })
      .catch(() => navigate('/admin/login'));
  }, [navigate, refreshLiveCount, refreshOfflineSnapshot]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      syncOfflineQueue();
    };
    const onOffline = () => setOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncOfflineQueue]);

  const messLabel =
    staff?.assignedMess === 'MESS_B' ? 'Mess B' : staff?.assignedMess === 'MESS_A' ? 'Mess A' : 'All Messes';
  const mealLabel = live?.activeMeal
    ? live.activeMeal.mealType.charAt(0) + live.activeMeal.mealType.slice(1).toLowerCase()
    : 'Closed';
  const messLabelRef = useRef(messLabel);
  const mealLabelRef = useRef(mealLabel);
  messLabelRef.current = messLabel;
  mealLabelRef.current = mealLabel;

  const triggerFeedback = (code: ScanOverlayData['code']) => {
    if (code === 'ENTRY_GRANTED') playEntryOkFeedback();
    else if (code === 'RECENTLY_SCANNED') playRecentlyScannedFeedback();
    else playRejectedFeedback();
  };

  const showOverlay = useCallback((data: ScanOverlayData) => {
    if (scannerRef.current?.isScanning) {
      try {
        scannerRef.current.pause(true);
      } catch {
        // Ignore if camera is already paused or stopping
      }
    }
    overlayOpenRef.current = true;
    setOverlay(data);
  }, []);

  const dismissOverlay = useCallback(() => {
    overlayOpenRef.current = false;
    lastScanRef.current.completedTs = Date.now();
    lastScanRef.current.lastSeenTs = Date.now();
    setOverlay(null);
    if (scannerRef.current) {
      try {
        scannerRef.current.resume();
      } catch {
        // Ignore if not paused
      }
    }
  }, []);

  const processScan = useCallback(
    async (payload: { qrToken?: string; rollNumber?: string; manualOverride?: boolean }) => {
      if (busyRef.current) return;
      busyRef.current = true;

      const currentLive = liveRef.current;
      const currentMessLabel = messLabelRef.current;
      const currentMealLabel = mealLabelRef.current;
      const headerLabel = `${currentMessLabel} · ${currentMealLabel}`;
      const baseCount = currentLive?.enteredCount ?? 0;

      if (!navigator.onLine) {
        const student = await lookupOfflineStudent({
          qrToken: payload.qrToken,
          rollNumber: payload.rollNumber,
        });
        const mealKey = `${currentLive?.date ?? new Date().toISOString().slice(0, 10)}::${currentLive?.activeMeal?.mealType ?? 'OFFLINE'}`;

        if (!student) {
          triggerFeedback('INVALID_QR');
          showOverlay({
            code: 'INVALID_QR',
            message: 'Not found in cached offline roster',
            headerLabel,
            count: baseCount,
          });
          busyRef.current = false;
          return;
        }

        if (student.status !== 'ACTIVE') {
          triggerFeedback('ACCOUNT_INACTIVE');
          showOverlay({
            code: 'ACCOUNT_INACTIVE',
            message: student.status === 'REBATE' ? 'Account is on rebate' : 'Account is suspended',
            student,
            headerLabel,
            count: baseCount,
          });
          busyRef.current = false;
          return;
        }

        const existingQueue = await getQueuedOfflineScans();
        const duplicate = existingQueue.find(
          (q) => q.rollNumber === student.rollNumber && q.mealKey === mealKey
        );
        if (duplicate) {
          triggerFeedback('ALREADY_EATEN');
          showOverlay({
            code: 'ALREADY_EATEN',
            message: 'Already scanned offline during this meal',
            student,
            headerLabel,
            count: baseCount,
          });
          busyRef.current = false;
          return;
        }

        await enqueueOfflineScan({
          id: crypto.randomUUID(),
          qrToken: payload.qrToken,
          rollNumber: student.rollNumber,
          studentName: student.name,
          manualOverride: Boolean(payload.manualOverride),
          scannedAt: new Date().toISOString(),
          mealKey,
        });
        setQueuedCount((c) => c + 1);
        triggerFeedback('ENTRY_GRANTED');
        showOverlay({
          code: 'ENTRY_GRANTED',
          message: `${currentMessLabel} · ${currentMealLabel} (Offline)`,
          student,
          headerLabel,
          count: baseCount + queuedCountRef.current + 1,
          offlineQueued: true,
        });
        busyRef.current = false;
        return;
      }

      try {
        const res = await apiFetch<ScanOverlayData & { liveCount?: number }>('/api/vendor/scan', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        triggerFeedback(res.code);
        showOverlay({
          ...res,
          headerLabel,
          count: res.liveCount ?? baseCount + (res.code === 'ENTRY_GRANTED' ? 1 : 0),
        });
        refreshLiveCount();
      } catch (err) {
        if (err instanceof ApiError) {
          const errCode = (err.data.code as ScanOverlayData['code']) ?? 'INVALID_QR';
          triggerFeedback(errCode);
          showOverlay({
            code: errCode,
            message: err.message,
            student: err.data.student as ScanOverlayData['student'],
            actualMess: err.data.actualMess as 'MESS_A' | 'MESS_B' | undefined,
            headerLabel,
            count: baseCount,
          });
        } else {
          triggerFeedback('INVALID_QR');
          showOverlay({
            code: 'INVALID_QR',
            message: 'Connection interrupted. Retrying offline.',
            headerLabel,
            count: baseCount,
          });
        }
      } finally {
        busyRef.current = false;
      }
    },
    [refreshLiveCount, showOverlay]
  );

  const processScanRef = useRef(processScan);
  processScanRef.current = processScan;

  const staffKey = (staff as { id?: string; sub?: string } | null)?.id ?? (staff as { sub?: string } | null)?.sub ?? '';

  useEffect(() => {
    if (!staffKey || tab !== 'scan' || !cameraDesired) {
      setCameraStarting(false);
      setCameraActive(false);
      return;
    }
    let cancelled = false;
    let activeScanner: Html5Qrcode | null = null;
    setCameraError(null);
    setCameraStarting(true);
    setCameraActive(false);

    const onDecode = (decodedText: string) => {
      if (cancelled || overlayOpenRef.current || busyRef.current) return;
      const now = Date.now();
      const prev = lastScanRef.current;

      if (decodedText === prev.token) {
        const awayMs = now - prev.lastSeenTs;
        const sinceClosedMs = now - prev.completedTs;
        // Keep refreshing lastSeenTs while the same QR stays in front of the lens
        // so a stationary card never auto-retriggers in a loop.
        prev.lastSeenTs = now;
        if (awayMs < SAME_QR_ABSENCE_RESET_MS || sinceClosedMs < CLIENT_DEBOUNCE_MS) {
          return;
        }
      }

      lastScanRef.current = { token: decodedText, lastSeenTs: now, completedTs: now };
      processScanRef.current({ qrToken: decodedText });
    };

    const startScanner = async () => {
      const readerId = 'messpass-qr-reader';
      const scanConfig = { fps: 12, qrbox: { width: 240, height: 240 } };

      const html5Qr = new Html5Qrcode(readerId);
      activeScanner = html5Qr;
      scannerRef.current = html5Qr;

      try {
        try {
          await html5Qr.start({ facingMode: 'environment' }, scanConfig, onDecode, () => undefined);
        } catch {
          if (cancelled) return;
          const cameras = await Html5Qrcode.getCameras();
          if (!cameras || cameras.length === 0) {
            throw new Error('NO_CAMERA');
          }
          const preferred =
            cameras.find((c) => /back|rear|environment/i.test(c.label)) ?? cameras[0];
          await html5Qr.start(preferred.id, scanConfig, onDecode, () => undefined);
        }

        if (cancelled) {
          if (html5Qr.isScanning) {
            await html5Qr.stop().catch(() => undefined);
          }
          try {
            html5Qr.clear();
          } catch {
            // ignore
          }
          return;
        }

        setCameraStarting(false);
        setCameraActive(true);
      } catch {
        if (!cancelled) {
          setCameraStarting(false);
          setCameraActive(false);
          setCameraError('Camera permission unavailable. Tap Start camera or use Manual entry.');
        }
      }
    };

    // Serialize across React StrictMode mount/cleanup/remount so two Html5Qrcode instances never race
    cameraLifecycleRef.current = cameraLifecycleRef.current
      .catch(() => undefined)
      .then(() => (cancelled ? undefined : startScanner()));

    return () => {
      cancelled = true;
      scannerRef.current = null;
      setCameraActive(false);
      const stoppingScanner = activeScanner;
      cameraLifecycleRef.current = cameraLifecycleRef.current
        .catch(() => undefined)
        .then(async () => {
          if (!stoppingScanner) return;
          if (stoppingScanner.isScanning) {
            await stoppingScanner.stop().catch(() => undefined);
          }
          try {
            stoppingScanner.clear();
          } catch {
            // ignore
          }
        });
    };
  }, [staffKey, tab, cameraDesired, cameraRetryTick]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualRoll.trim()) return;
    setManualSubmitting(true);
    await processScan({ rollNumber: manualRoll.trim().toUpperCase(), manualOverride: true });
    setManualRoll('');
    setManualSubmitting(false);
  };

  const handleLogout = async () => {
    await apiFetch('/api/staff/logout', { method: 'POST' });
    navigate('/admin/login');
  };

  if (!staff) {
    return <div className="min-h-screen bg-canvas p-6 text-ink-soft">Checking vendor session...</div>;
  }

  const lastStudent = live?.recentScans[0];

  return (
    <div className="min-h-screen bg-canvas flex flex-col items-center">
      {overlay && <ScanResultOverlay result={overlay} onDone={dismissOverlay} />}

      <div className="w-full max-w-[432px] min-h-screen bg-white border-x border-[#DCE2EA] flex flex-col justify-between">
        <header className="px-4 pt-4 pb-3 border-b border-[#DCE2EA]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span
                className={[
                  'rounded-control px-3 py-1 text-[0.8125rem] font-bold text-white',
                  staff.assignedMess === 'MESS_B' ? 'bg-mess-b' : 'bg-mess-a',
                ].join(' ')}
              >
                {messLabel}
              </span>
              <span className="text-[0.875rem] font-bold text-ink">Scanner</span>
            </div>

            <div className="flex items-center gap-3">
              <span
                className={[
                  'inline-flex items-center gap-2 rounded-full px-3 py-1 text-[0.75rem] font-bold',
                  online ? 'bg-[#E4F5E9] text-[#14652B]' : 'bg-caution-bg text-caution-text',
                ].join(' ')}
              >
                <span className={`h-2 w-2 rounded-full ${online ? 'bg-entry-ok' : 'bg-[#B4690E]'}`} />
                {online ? 'Online' : 'Offline'}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="text-[0.75rem] font-bold text-ink-soft hover:text-ink"
              >
                Sign out
              </button>
            </div>
          </div>

          {tab === 'scan' && (
            <div className="mt-4 flex items-end justify-between">
              <div>
                <p className="text-[0.75rem] text-ink-soft">
                  {live?.activeMeal
                    ? `Open until ${live.activeMeal.endTime}`
                    : live?.nextMeal
                    ? `Next: ${live.nextMeal.mealType.toLowerCase()} at ${live.nextMeal.startTime}`
                    : 'No active meal window'}
                </p>
                <p className="font-signage text-[1.75rem] leading-none text-ink mt-1">{mealLabel}</p>
              </div>
              <div className="text-right">
                <p className="font-signage text-[2rem] leading-none text-ink tabular-nums">
                  {(live?.enteredCount ?? 0) + queuedCount}
                </p>
                <p className="text-[0.75rem] text-ink-soft">entered</p>
              </div>
            </div>
          )}
        </header>

        <main className="flex-1 p-4 space-y-4">
          {!online && (
            <Banner tone="caution">
              <strong>You&apos;re offline.</strong> Checking against cached roster
              {snapshotTime
                ? ` saved at ${new Date(snapshotTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : ''}
              . <strong>{queuedCount}</strong> {queuedCount === 1 ? 'entry' : 'entries'} will sync when signal returns.
            </Banner>
          )}

          {tab === 'scan' && (
            <div className="space-y-4">
              <div className="rounded-surface overflow-hidden bg-ink relative min-h-[304px] flex flex-col items-center justify-center">
                <div id="messpass-qr-reader" className="w-full" />
                {/* Crisp viewfinder corner brackets (UI Spec Page 16) */}
                <div className="pointer-events-none absolute inset-10 flex flex-col justify-between" aria-hidden="true">
                  <div className="flex justify-between">
                    <span className="h-6 w-6 border-t-2 border-l-2 border-white/80" />
                    <span className="h-6 w-6 border-t-2 border-r-2 border-white/80" />
                  </div>
                  <div className="flex justify-between">
                    <span className="h-6 w-6 border-b-2 border-l-2 border-white/80" />
                    <span className="h-6 w-6 border-b-2 border-r-2 border-white/80" />
                  </div>
                </div>
                {!cameraDesired && !cameraStarting && !cameraError && (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-[0.875rem] text-white/90">Camera is paused.</p>
                    <Button
                      type="button"
                      onClick={() => {
                        setCameraDesired(true);
                        setCameraRetryTick((n) => n + 1);
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <IconCamera size={16} />
                        <span>Start camera</span>
                      </span>
                    </Button>
                  </div>
                )}
                {cameraStarting && !cameraError && (
                  <p className="px-6 py-2 text-center text-[0.8125rem] text-white/80">
                    Starting camera...
                  </p>
                )}
                {cameraError && (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-[0.875rem] text-white/90">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setCameraDesired(true);
                        setCameraRetryTick((n) => n + 1);
                      }}
                      className="rounded-control bg-white px-4 py-2 text-[0.8125rem] font-bold text-ink"
                    >
                      Start camera
                    </button>
                  </div>
                )}
                <p className="py-2 text-center text-[0.8125rem] font-bold text-white/90 bg-ink/85 w-full">
                  Hold the QR inside the frame
                </p>
              </div>

              <div className="flex gap-2">
                {cameraActive || cameraStarting ? (
                  <Button
                    type="button"
                    variant="secondary"
                    fullWidth
                    onClick={() => setCameraDesired(false)}
                  >
                    Stop camera
                  </Button>
                ) : (
                  <Button
                    type="button"
                    fullWidth
                    onClick={() => {
                      setCameraDesired(true);
                      setCameraRetryTick((n) => n + 1);
                    }}
                  >
                    <span className="inline-flex items-center justify-center gap-2">
                      <IconCamera size={16} />
                      <span>Start camera</span>
                    </span>
                  </Button>
                )}
              </div>

              {lastStudent && (
                <div className="rounded-surface border border-[#DCE2EA] bg-[#F7F9FB] px-4 py-3 flex items-center justify-between">
                  <div>
                    <p className="font-bold text-[0.9375rem] text-ink">{lastStudent.name}</p>
                    <p className="text-[0.8125rem] text-ink-soft tabular-nums">
                      {lastStudent.rollNumber} &middot; {lastStudent.timeLabel}
                    </p>
                  </div>
                  <span className="rounded-full bg-[#E4F5E9] text-[#14652B] px-3 py-1 text-[0.75rem] font-bold">
                    Entered
                  </span>
                </div>
              )}
            </div>
          )}

          {tab === 'manual' && (
            <div className="space-y-5">
              <h1 className="font-signage text-[1.625rem] text-ink">Enter roll number</h1>

              <Banner tone="caution">
                Check the student&apos;s physical college ID first. This entry is logged as a manual override.
              </Banner>

              <form onSubmit={handleManualSubmit} className="space-y-4">
                <Field
                  label="Roll number"
                  placeholder="241310022"
                  value={manualRoll}
                  onChange={(e) => setManualRoll(e.target.value.toUpperCase())}
                  helperText="Letters and digits, as printed on the ID card."
                  tabular
                  required
                />
                <Button type="submit" fullWidth disabled={manualSubmitting || !manualRoll.trim()}>
                  {manualSubmitting ? 'Checking...' : 'Check and admit'}
                </Button>
              </form>

              <div className="rounded-surface border border-[#DCE2EA] p-4 space-y-2">
                <div className="flex items-center justify-between text-[0.8125rem]">
                  <span className="font-bold text-ink">Manual entries this meal</span>
                  <span className="font-bold text-ink tabular-nums">
                    {live?.manualCount ?? 0} of {live?.enteredCount ?? 0}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#DCE2EA] overflow-hidden">
                  <div
                    className={`h-full ${(live?.manualPercent ?? 0) > 5 ? 'bg-rejected' : 'bg-ink'}`}
                    style={{ width: `${Math.min(100, (live?.manualPercent ?? 0) * 10)}%` }}
                  />
                </div>
                <p className="text-[0.75rem] text-ink-soft">
                  {live?.manualPercent ?? 0}% of scans. OCW reviews sessions above 5%.
                </p>
              </div>
            </div>
          )}

          {tab === 'today' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h1 className="font-signage text-[1.5rem] text-ink">Today&apos;s entries</h1>
                <Button variant="secondary" onClick={refreshOfflineSnapshot}>
                  Refresh cache
                </Button>
              </div>

              {queuedCount > 0 && online && (
                <Banner tone="caution">
                  {queuedCount} offline entries waiting to sync.{' '}
                  <button type="button" onClick={syncOfflineQueue} className="underline font-bold">
                    Sync now
                  </button>
                </Banner>
              )}

              <div className="divide-y divide-[#DCE2EA] rounded-surface border border-[#DCE2EA]">
                {(live?.recentScans ?? []).length === 0 ? (
                  <p className="p-4 text-[0.875rem] text-ink-soft">No scans recorded for this meal yet.</p>
                ) : (
                  live?.recentScans.map((s) => (
                    <div key={s.id} className="px-4 py-3 flex items-center justify-between text-[0.875rem]">
                      <div>
                        <p className="font-bold text-ink">{s.name}</p>
                        <p className="text-[0.75rem] text-ink-soft tabular-nums">
                          {s.rollNumber} &middot; {s.timeLabel}
                        </p>
                      </div>
                      <span
                        className={[
                          'rounded-full px-3 py-1 text-[0.75rem] font-bold',
                          s.manualOverride
                            ? 'bg-caution-bg text-caution-text'
                            : 'bg-[#E4F5E9] text-[#14652B]',
                        ].join(' ')}
                      >
                        {s.manualOverride ? 'Manual' : 'QR'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </main>

        <nav className="grid grid-cols-3 border-t border-[#DCE2EA] bg-white" aria-label="Scanner tabs">
          {(
            [
              { id: 'scan', label: 'Scan', Icon: IconCamera },
              { id: 'manual', label: 'Manual entry', Icon: IconKeyboard },
              { id: 'today', label: 'Today', Icon: IconBarChart },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={[
                'min-h-[56px] flex flex-col items-center justify-center gap-1 text-[0.75rem] font-bold border-t-2 transition-colors',
                tab === id
                  ? 'border-ink text-ink bg-[#F7F9FB]'
                  : 'border-transparent text-ink-soft hover:text-ink',
              ].join(' ')}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
};
