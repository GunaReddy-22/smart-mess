import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '../../lib/api';
import { StaffProfile } from '../../types/api';
import { Button } from '../../components/ui/Button';
import { Banner } from '../../components/ui/Banner';
import { Field } from '../../components/ui/Field';
import {
  IconBarChart,
  IconClock,
  IconFileText,
  IconMenu,
  IconPause,
  IconQr,
  IconShield,
  IconStore,
  IconUpload,
  IconUsers,
  IconX,
} from '../../components/ui/Icons';

interface AdminLayoutProps {
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { to: '/admin/overview', label: 'Overview', Icon: IconBarChart },
  { to: '/admin/students', label: 'Students', Icon: IconUsers },
  { to: '/admin/vendors', label: 'Vendors', Icon: IconStore },
  { to: '/admin/rebates', label: 'Rebates', Icon: IconPause },
  { to: '/admin/operations', label: 'Guest & Prep', Icon: IconQr },
  { to: '/admin/roster', label: 'Roster upload', Icon: IconUpload },
  { to: '/admin/timings', label: 'Meal timings', Icon: IconClock },
  { to: '/admin/reports', label: 'Reports', Icon: IconFileText },
  { to: '/admin/audit', label: 'Audit log', Icon: IconShield },
];

export const AdminLayout: React.FC<AdminLayoutProps> = ({ children }) => {
  const navigate = useNavigate();
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [quickSearch, setQuickSearch] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    apiFetch<{ staff: StaffProfile }>('/api/staff/me')
      .then((res) => {
        if (res.staff.role !== 'OCW_ADMIN') {
          navigate('/vendor');
          return;
        }
        setStaff(res.staff);
      })
      .catch(() => navigate('/admin/login'));
  }, [navigate]);

  const handleLogout = async () => {
    await apiFetch('/api/staff/logout', { method: 'POST' });
    navigate('/admin/login');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);
    setPwSaving(true);
    try {
      await apiFetch('/api/staff/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setPwFeedback({ tone: 'success', text: 'Password updated.' });
    } catch (err) {
      setPwFeedback({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to update password.',
      });
    } finally {
      setPwSaving(false);
    }
  };

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickSearch.trim()) return;
    setMobileNavOpen(false);
    navigate(`/admin/students?q=${encodeURIComponent(quickSearch.trim())}`);
  };

  if (!staff) {
    return <div className="min-h-screen bg-canvas p-8 text-ink-soft">Checking OCW session...</div>;
  }

  const sidebarContent = (onNavigate?: () => void) => (
    <>
      <div>
        <div className="flex items-center justify-between gap-2 px-2 py-2 mb-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-9 w-9 rounded-control bg-white p-1 flex items-center justify-center shrink-0">
              <img src="/nitdelhi-logo.png" alt="NIT Delhi logo" className="h-full w-full object-contain" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="font-signage text-[0.9375rem] tracking-tight truncate">NIT Delhi</p>
              <p className="text-[0.6875rem] text-white/70 truncate">Mess Facility</p>
            </div>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={onNavigate}
              aria-label="Close navigation menu"
              className="md:hidden h-9 w-9 rounded-control flex items-center justify-center text-white/80 hover:bg-white/10"
            >
              <IconX size={18} />
            </button>
          )}
        </div>

        <nav className="space-y-1 text-[0.875rem]" aria-label="OCW navigation">
          {NAV_ITEMS.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onNavigate}
              className={({ isActive }) =>
                [
                  'flex items-center gap-3 px-3 py-2 rounded-control transition-colors min-h-[40px]',
                  isActive
                    ? 'bg-white text-ink font-bold'
                    : 'text-white/80 hover:bg-white/10 hover:text-white',
                ].join(' ')
              }
            >
              <Icon size={16} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t border-white/15 pt-4 px-3 text-[0.8125rem] space-y-1">
        <p className="text-white/60">Signed in as</p>
        <p className="font-bold text-white">{staff.username}</p>
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => {
              setPwFeedback(null);
              setPwModalOpen(true);
              onNavigate?.();
            }}
            className="text-white/80 hover:text-white underline text-[0.8125rem]"
          >
            Password
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="text-white/80 hover:text-white underline text-[0.8125rem]"
          >
            Sign out
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-canvas overflow-x-clip">
      {/* Fixed desktop sidebar */}
      <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 md:w-56 md:z-30 bg-ink text-white flex-col justify-between p-4 overflow-y-auto">
        {sidebarContent()}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div
            className="fixed inset-0 bg-ink/55"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-ink text-white flex flex-col justify-between p-4 h-full overflow-y-auto">
            {sidebarContent(() => setMobileNavOpen(false))}
          </aside>
        </div>
      )}

      <div className="min-h-screen flex flex-col min-w-0 md:pl-56">
        <header className="sticky top-0 z-20 h-14 bg-white border-b border-[#DCE2EA] px-4 md:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden h-9 w-9 shrink-0 rounded-control border border-[#DCE2EA] bg-[#F7F9FB] text-ink flex items-center justify-center"
            >
              <IconMenu size={18} />
            </button>
            <form onSubmit={handleQuickSearch} className="w-full max-w-[320px] min-w-0">
              <input
                type="search"
                placeholder="Find a roll number"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                className="w-full h-9 rounded-control border border-[#B8C2CE] bg-[#F7F9FB] px-3 text-[0.875rem] text-ink placeholder:text-[#7E8C9E]"
              />
            </form>
          </div>
          <span className="text-[0.75rem] sm:text-[0.8125rem] text-ink-soft whitespace-nowrap tabular-nums shrink-0">
            <span className="hidden sm:inline">Campus time </span>
            {new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </span>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1200px] w-full min-w-0">{children}</main>
      </div>

      {pwModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleChangePassword}
            className="w-full max-w-[400px] rounded-surface bg-white p-6 border-2 border-ink space-y-4"
          >
            <h3 className="font-signage text-[1.25rem] text-ink">Change OCW password</h3>
            {pwFeedback && <Banner tone={pwFeedback.tone}>{pwFeedback.text}</Banner>}
            <Field
              label="Current password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <Field
              label="New password (min 6 chars)"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <div className="flex justify-end gap-3 pt-1">
              <Button type="button" variant="secondary" onClick={() => setPwModalOpen(false)}>
                Close
              </Button>
              <Button type="submit" disabled={pwSaving || newPassword.length < 6}>
                {pwSaving ? 'Saving...' : 'Update'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
