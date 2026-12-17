import React, { useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '../../lib/api';
import { StudentProfile, TodayMealItem } from '../../types/api';
import { Button } from '../../components/ui/Button';
import { Field } from '../../components/ui/Field';
import { Banner } from '../../components/ui/Banner';
import { MealRow } from '../../components/ui/MealRow';
import { IconArrowLeft, IconLogOut, IconQr } from '../../components/ui/Icons';
import { MessPassCard } from './MessPassCard';

type Step = 'lookup' | 'otp' | 'home' | 'pass';

interface RequestOtpResponse {
  ok: boolean;
  rollNumber: string;
  maskedEmail: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
}

interface StudentMeResponse {
  student: StudentProfile;
  date: string;
  todayMeals: TodayMealItem[];
}

export const StudentPortalPage: React.FC = () => {
  const [step, setStep] = useState<Step>('lookup');
  const [checkingSession, setCheckingSession] = useState(true);

  const [name, setName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [collegeEmail, setCollegeEmail] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [maskedEmail, setMaskedEmail] = useState('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [remainingTries, setRemainingTries] = useState(3);
  const [cooldown, setCooldown] = useState(0);
  const [otpError, setOtpError] = useState<string | null>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  const [studentData, setStudentData] = useState<StudentMeResponse | null>(null);
  const [cancellingRebate, setCancellingRebate] = useState(false);
  const [qrRotatedNotice, setQrRotatedNotice] = useState(false);
  const [rebates, setRebates] = useState<
    Array<{ id: string; startDate: string; endDate: string; reason: string; approvalStatus: string }>
  >([]);
  const [rebateFormOpen, setRebateFormOpen] = useState(false);
  const [rebateStart, setRebateStart] = useState('');
  const [rebateEnd, setRebateEnd] = useState('');
  const [rebateReason, setRebateReason] = useState('');
  const [rebateMsg, setRebateMsg] = useState<string | null>(null);
  const [rebateErr, setRebateErr] = useState<string | null>(null);

  const loadProfile = async () => {
    const res = await apiFetch<StudentMeResponse>('/api/student/me');
    setStudentData(res);
    const savedTokenKey = `messpass_saved_qr_${res.student.rollNumber}`;
    const lastSaved = localStorage.getItem(savedTokenKey);
    if (lastSaved && lastSaved !== res.student.qrToken) {
      setQrRotatedNotice(true);
    }
    apiFetch<{ rebates: Array<{ id: string; startDate: string; endDate: string; reason: string; approvalStatus: string }> }>(
      '/api/student/rebates'
    )
      .then((r) => setRebates(r.rebates))
      .catch(() => undefined);
    return res;
  };

  useEffect(() => {
    loadProfile()
      .then(() => setStep('home'))
      .catch(() => setStep('lookup'))
      .finally(() => setCheckingSession(false));
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleRequestOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLookupError(null);
    setOtpError(null);
    setSubmitting(true);

    try {
      const res = await apiFetch<RequestOtpResponse>('/api/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          rollNumber: rollNumber.trim().toUpperCase(),
          collegeEmail: collegeEmail.trim().toLowerCase(),
        }),
      });
      setMaskedEmail(res.maskedEmail);
      setRemainingTries(res.maxAttempts);
      setCooldown(res.resendCooldownSeconds);
      setDigits(['', '', '', '', '', '']);
      setStep('otp');
      window.setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } catch (err) {
      if (err instanceof ApiError) {
        setLookupError(err.message);
        if (typeof err.data.retryAfterSeconds === 'number') {
          setCooldown(err.data.retryAfterSeconds);
        }
      } else {
        setLookupError('Could not reach the server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDigitChange = (index: number, value: string) => {
    const clean = value.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    if (clean.length > 1) {
      const pasted = clean.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      pasted.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setDigits(next);
      otpRefs.current[Math.min(pasted.length, 5)]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    if (index < 5) otpRefs.current[index + 1]?.focus();
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const fullOtp = digits.join('');

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullOtp.length !== 6) return;
    setOtpError(null);
    setSubmitting(true);

    try {
      await apiFetch('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({
          rollNumber: rollNumber.trim().toUpperCase(),
          otp: fullOtp,
        }),
      });
      await loadProfile();
      setStep('home');
    } catch (err) {
      if (err instanceof ApiError) {
        setOtpError(err.message);
        if (typeof err.data.remainingAttempts === 'number') {
          setRemainingTries(err.data.remainingAttempts);
        }
      } else {
        setOtpError('Verification failed. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRebate = async () => {
    setCancellingRebate(true);
    try {
      await apiFetch('/api/student/rebate/cancel', { method: 'POST' });
      await loadProfile();
    } finally {
      setCancellingRebate(false);
    }
  };

  const handleSubmitRebate = async (e: React.FormEvent) => {
    e.preventDefault();
    setRebateErr(null);
    setRebateMsg(null);
    try {
      await apiFetch('/api/student/rebate', {
        method: 'POST',
        body: JSON.stringify({
          startDate: rebateStart,
          endDate: rebateEnd,
          reason: rebateReason.trim(),
        }),
      });
      setRebateStart('');
      setRebateEnd('');
      setRebateReason('');
      setRebateFormOpen(false);
      setRebateMsg('Rebate request sent to the Office of the Chief Warden.');
      await loadProfile();
    } catch (err) {
      setRebateErr(err instanceof ApiError ? err.message : 'Unable to submit rebate request.');
    }
  };

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setStudentData(null);
    setStep('lookup');
  };

  const nowHHMM = new Date().toTimeString().slice(0, 5);

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
        <div className="w-full max-w-[416px] rounded-surface bg-white p-6 border border-[#DCE2EA] space-y-4">
          <div className="h-6 w-32 bg-[#EDF0F3] rounded" />
          <div className="h-24 w-full bg-[#EDF0F3] rounded" />
          <div className="h-4 w-2/3 bg-[#EDF0F3] rounded" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas flex flex-col items-center justify-start py-6 px-4">
      <div className="w-full max-w-[416px] rounded-surface bg-white border border-[#DCE2EA] p-6">
        {step !== 'pass' && (
          <header className="flex items-center justify-between mb-6">
            {step === 'otp' ? (
              <button
                type="button"
                onClick={() => setStep('lookup')}
                className="inline-flex items-center gap-2 text-[0.875rem] font-bold text-ink hover:underline min-h-[40px]"
              >
                <IconArrowLeft size={16} />
                <span>Back</span>
              </button>
            ) : (
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/nitdelhi-logo.png"
                  alt="NIT Delhi logo"
                  className="h-10 w-10 object-contain shrink-0"
                />
                <div className="min-w-0 leading-tight">
                  <p className="font-signage text-[1.0625rem] text-ink tracking-tight truncate">
                    NIT Delhi Mess Facility
                  </p>
                  <p className="text-[0.75rem] text-ink-soft">Student Mess Pass</p>
                </div>
              </div>
            )}

            {step === 'home' && (
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign out"
                className="inline-flex items-center gap-2 text-[0.875rem] font-bold text-ink-soft hover:text-ink min-h-[40px] px-2"
              >
                <IconLogOut size={16} />
                <span>Sign out</span>
              </button>
            )}
          </header>
        )}

        {step === 'lookup' && (
          <form onSubmit={handleRequestOtp} className="space-y-4" noValidate>
            <div className="space-y-1">
              <h1 className="font-signage text-[1.75rem] leading-tight text-ink">Get your mess pass</h1>
              <p className="text-[0.9375rem] text-ink-soft">
                Enter the details the Chief Warden&apos;s office has on file. We email a code to your college address.
              </p>
            </div>

            {lookupError && <Banner tone="error">{lookupError}</Banner>}

            <Field
              label="Full name"
              placeholder="Your Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
            />
            <Field
              label="Roll number"
              placeholder="Your Roll Number"
              value={rollNumber}
              onChange={(e) => setRollNumber(e.target.value.toUpperCase())}
              tabular
              required
            />
            <Field
              label="College email"
              type="email"
              placeholder="YourRollNo@nitdelhi.ac.in"
              value={collegeEmail}
              onChange={(e) => setCollegeEmail(e.target.value)}
              helperText="Must match your @nitdelhi.ac.in email in the hostel allotment list."
              autoComplete="email"
              required
            />

            <div className="pt-2 space-y-3">
              <Button
                type="submit"
                fullWidth
                disabled={submitting || !name.trim() || !rollNumber.trim() || !collegeEmail.trim()}
              >
                {submitting ? 'Sending code...' : 'Send code'}
              </Button>
              <p className="text-center text-[0.8125rem] text-ink-soft">
                Not on the list? Ask the OCW office to add you.
              </p>
            </div>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={handleVerifyOtp} className="space-y-5">
            <div className="space-y-1">
              <h1 className="font-signage text-[1.75rem] leading-tight text-ink">Enter the 6-digit code</h1>
              <p className="text-[0.9375rem] text-ink-soft">
                Sent to <strong className="text-ink">{maskedEmail}</strong>. It works for 5 minutes.
              </p>
            </div>

            {otpError && <Banner tone="error">{otpError}</Banner>}

            <div className="space-y-3">
              <div className="grid grid-cols-6 gap-2" role="group" aria-label="6-digit verification code">
                {digits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                    maxLength={6}
                    value={digit}
                    onChange={(e) => handleDigitChange(idx, e.target.value)}
                    onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                    aria-label={`Digit ${idx + 1}`}
                    className="h-14 w-full rounded-control border border-[#B8C2CE] bg-white text-center text-[1.375rem] font-bold tabular-nums text-ink focus:border-[#2563EB]"
                  />
                ))}
              </div>
              <p className="text-[0.8125rem] text-ink-soft">
                {remainingTries} {remainingTries === 1 ? 'try' : 'tries'} left
              </p>
            </div>

            <div className="text-[0.875rem] text-ink-soft space-y-1">
              {cooldown > 0 ? (
                <p className="tabular-nums">
                  Didn&apos;t get it? Resend in 0:{String(cooldown).padStart(2, '0')}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => handleRequestOtp()}
                  disabled={submitting}
                  className="font-bold text-ink underline"
                >
                  Resend verification code
                </button>
              )}
              <p className="text-[0.8125rem]">Check spam. College mail can take a minute.</p>
            </div>

            <div className="pt-2">
              <Button type="submit" fullWidth disabled={fullOtp.length !== 6 || submitting || remainingTries === 0}>
                {submitting ? 'Verifying...' : 'Verify'}
              </Button>
            </div>
          </form>
        )}

        {step === 'home' && studentData && (
          <div className="space-y-5">
            <p className="text-[0.875rem] text-ink-soft tabular-nums">
              {studentData.student.name} &middot; {studentData.student.rollNumber}
            </p>

            <div
              className={[
                'rounded-surface p-5 text-white',
                studentData.student.allottedMess === 'MESS_A' ? 'bg-mess-a' : 'bg-mess-b',
              ].join(' ')}
            >
              <p className="text-[0.8125rem] opacity-90">Your mess</p>
              <div className="mt-1 flex items-end justify-between">
                <p className="font-signage text-[2.25rem] leading-none">
                  {studentData.student.allottedMess === 'MESS_A' ? 'Mess A' : 'Mess B'}
                </p>
                <span className="text-[0.8125rem] opacity-90 text-right">
                  {studentData.student.allottedMess === 'MESS_A' ? 'Dining Hall A' : 'Dining Hall B'}
                </span>
              </div>
            </div>

            {qrRotatedNotice && (
              <Banner tone="caution" title="Your QR pass was rotated">
                OCW issued a new QR token. Your previously saved image stopped working — save the new pass below.
              </Banner>
            )}

            {studentData.student.status === 'REBATE' && (
              <Banner tone="caution" title="Mess entry is paused">
                <p>You&apos;re on rebate. Scanners will turn you away until you return.</p>
                <div className="mt-3">
                  <Button variant="secondary" onClick={handleCancelRebate} disabled={cancellingRebate}>
                    {cancellingRebate ? 'Restoring...' : "Cancel rebate, I'm back"}
                  </Button>
                </div>
              </Banner>
            )}

            {studentData.student.status === 'SUSPENDED' && (
              <Banner tone="error" title="Account suspended">
                Dining entry is blocked. Contact the Office of the Chief Warden.
              </Banner>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-[0.9375rem] font-bold text-ink">Today</h2>
                <span className="text-[0.8125rem] text-ink-soft tabular-nums">{studentData.date}</span>
              </div>

              <div className="divide-y divide-[#DCE2EA] rounded-surface border border-[#DCE2EA] bg-white">
                {studentData.todayMeals.map((meal) => {
                  const mealName = meal.mealType.charAt(0) + meal.mealType.slice(1).toLowerCase();
                  const paused = studentData.student.status !== 'ACTIVE';
                  const isOpenNow =
                    !paused && meal.isActive && nowHHMM >= meal.startTime && nowHHMM <= meal.endTime;

                  let rowStatus: 'eaten' | 'open' | 'upcoming' | 'paused' = 'upcoming';
                  let statusLabel = `Opens ${meal.startTime}`;

                  if (paused) {
                    rowStatus = 'paused';
                    statusLabel = 'Paused';
                  } else if (meal.eaten) {
                    rowStatus = 'eaten';
                    statusLabel = meal.scannedAt
                      ? new Date(meal.scannedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                      : 'Eaten';
                  } else if (isOpenNow) {
                    rowStatus = 'open';
                    statusLabel = 'Open now';
                  }

                  return (
                    <MealRow
                      key={meal.mealType}
                      mealName={mealName}
                      timeRange={`${meal.startTime} – ${meal.endTime}`}
                      status={rowStatus}
                      statusLabel={statusLabel}
                    />
                  );
                })}
              </div>
            </div>

            <Button fullWidth onClick={() => setStep('pass')}>
              <IconQr size={18} />
              <span>Show mess pass</span>
            </Button>

            {/* Leave / Rebate Request Section */}
            <div className="rounded-surface border border-[#DCE2EA] bg-[#F8FAFC] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-[0.875rem] text-ink">Leave &amp; rebate</p>
                  <p className="text-[0.75rem] text-ink-soft">Pause mess meals when away from campus.</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRebateErr(null);
                    setRebateFormOpen((v) => !v);
                  }}
                  className="text-[0.8125rem] font-bold text-ink underline shrink-0"
                >
                  {rebateFormOpen ? 'Close' : 'Apply'}
                </button>
              </div>

              {rebateMsg && <Banner tone="success">{rebateMsg}</Banner>}
              {rebateErr && <Banner tone="error">{rebateErr}</Banner>}

              {rebateFormOpen && (
                <form onSubmit={handleSubmitRebate} className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Field
                      label="From"
                      type="date"
                      value={rebateStart}
                      onChange={(e) => setRebateStart(e.target.value)}
                      required
                    />
                    <Field
                      label="To"
                      type="date"
                      value={rebateEnd}
                      onChange={(e) => setRebateEnd(e.target.value)}
                      required
                    />
                  </div>
                  <Field
                    label="Reason"
                    placeholder="Going home / internship"
                    value={rebateReason}
                    onChange={(e) => setRebateReason(e.target.value)}
                    required
                  />
                  <Button type="submit" fullWidth>
                    Submit rebate request
                  </Button>
                </form>
              )}

              {rebates.length > 0 && (
                <ul className="divide-y divide-[#E6EBF1] text-[0.8125rem]">
                  {rebates.slice(0, 3).map((r) => (
                    <li key={r.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="tabular-nums text-ink">
                        {r.startDate} &rarr; {r.endDate}
                      </span>
                      <span className="font-bold text-ink-soft">{r.approvalStatus}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {step === 'pass' && studentData && (
          <MessPassCard student={studentData.student} onBack={() => setStep('home')} />
        )}
      </div>
    </div>
  );
};
