import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '../../lib/api';
import { VendorAccount } from '../../types/api';
import { AdminLayout } from './AdminLayout';
import { Button } from '../../components/ui/Button';
import { Chip } from '../../components/ui/Chip';
import { Banner } from '../../components/ui/Banner';
import { Field } from '../../components/ui/Field';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { TableSkeleton } from '../../components/ui/TableSkeleton';
import { IconPlus, IconTrash } from '../../components/ui/Icons';

type MessScope = 'MESS_A' | 'MESS_B' | 'ALL';

const MESS_SCOPE_OPTIONS: Array<{ value: MessScope; label: string }> = [
  { value: 'MESS_A', label: 'Mess A' },
  { value: 'MESS_B', label: 'Mess B' },
  { value: 'ALL', label: 'All messes' },
];

export const AdminVendorsPage: React.FC = () => {
  const [vendors, setVendors] = useState<VendorAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<VendorAccount | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add vendor modal
  const [addOpen, setAddOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newMess, setNewMess] = useState<MessScope>('MESS_A');
  const [addError, setAddError] = useState<string | null>(null);

  // Password reset inline form
  const [resetPassword, setResetPassword] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  const loadVendors = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ vendors: VendorAccount[] }>('/api/admin/vendors');
      setVendors(res.vendors);
      if (res.vendors.length > 0) {
        setSelected((prev) => {
          if (!prev) return res.vendors[0];
          return res.vendors.find((v) => v.id === prev.id) ?? res.vendors[0];
        });
      } else {
        setSelected(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVendors();
  }, [loadVendors]);

  const handleCreateVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ vendor: VendorAccount }>('/api/admin/vendors', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername.trim(),
          password: newPassword,
          assignedMess: newMess,
        }),
      });
      setAddOpen(false);
      setNewUsername('');
      setNewPassword('');
      setNewMess('MESS_A');
      setFeedback(`Created vendor "${res.vendor.username}" for ${formatMessLabel(res.vendor.assignedMess)}.`);
      await loadVendors();
      setSelected(res.vendor);
    } catch (err) {
      setAddError(err instanceof ApiError ? err.message : 'Unable to create vendor.');
    } finally {
      setSaving(false);
    }
  };

  const handlePatchVendor = async (patch: {
    assignedMess?: MessScope;
    isActive?: boolean;
    newPassword?: string;
  }) => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ vendor: VendorAccount }>(`/api/admin/vendors/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setSelected(res.vendor);
      setVendors((prev) => prev.map((v) => (v.id === res.vendor.id ? res.vendor : v)));
      if (patch.newPassword) {
        setResetPassword('');
        setFeedback(`Password updated for "${res.vendor.username}".`);
      } else if (typeof patch.isActive === 'boolean') {
        setFeedback(
          patch.isActive
            ? `Enabled vendor "${res.vendor.username}". They can sign in and scan again.`
            : `Disabled vendor "${res.vendor.username}". Any active scanner session is revoked immediately.`
        );
      } else {
        setFeedback(`Updated "${res.vendor.username}" mess assignment.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to update vendor.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveVendor = async () => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    setConfirmRemove(false);
    try {
      const res = await apiFetch<{ deleted: boolean; deactivated: boolean; message: string }>(
        `/api/admin/vendors/${selected.id}`,
        { method: 'DELETE' }
      );
      setFeedback(res.message);
      await loadVendors();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to remove vendor.');
    } finally {
      setSaving(false);
    }
  };

  const activeCount = vendors.filter((v) => v.isActive).length;
  const messACount = vendors.filter((v) => v.isActive && v.assignedMess === 'MESS_A').length;
  const messBCount = vendors.filter((v) => v.isActive && v.assignedMess === 'MESS_B').length;

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-signage text-[1.75rem] text-ink">Vendors</h1>
            <p className="text-[0.875rem] text-ink-soft">
              Create and manage multiple mess scanner accounts. Disabling or removing a vendor revokes scanner access immediately.
            </p>
          </div>
          <Button
            onClick={() => {
              setAddError(null);
              setAddOpen(true);
            }}
          >
            <span className="inline-flex items-center gap-2">
              <IconPlus size={15} />
              <span>Add vendor</span>
            </span>
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-surface bg-white border border-[#D8E0E8] p-4">
            <p className="font-signage text-[1.75rem] tabular-nums text-ink">{activeCount}</p>
            <p className="text-[0.8125rem] text-ink-soft">Active vendor accounts</p>
          </div>
          <div className="rounded-surface bg-white border border-[#D8E0E8] p-4">
            <p className="font-signage text-[1.75rem] tabular-nums text-mess-a">{messACount}</p>
            <p className="text-[0.8125rem] text-ink-soft">Active Mess A scanners</p>
          </div>
          <div className="rounded-surface bg-white border border-[#D8E0E8] p-4">
            <p className="font-signage text-[1.75rem] tabular-nums text-mess-b">{messBCount}</p>
            <p className="text-[0.8125rem] text-ink-soft">Active Mess B scanners</p>
          </div>
        </div>

        {feedback && <Banner tone="success">{feedback}</Banner>}
        {errorMsg && <Banner tone="error">{errorMsg}</Banner>}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Vendor list */}
          <div className="lg:col-span-7 rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
            {loading ? (
              <TableSkeleton columns={4} rows={4} />
            ) : vendors.length === 0 ? (
              <p className="p-6 text-[0.875rem] text-ink-soft">
                No vendor accounts configured yet. Click &ldquo;Add vendor&rdquo; to create one.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[0.875rem] border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EBF1] text-[0.8125rem] text-ink-soft">
                    <th className="py-3 px-4 font-bold">Username</th>
                    <th className="py-3 px-4 font-bold">Mess scope</th>
                    <th className="py-3 px-4 font-bold">Status</th>
                    <th className="py-3 px-4 font-bold text-right">Scans</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {vendors.map((v) => {
                    const isSelected = selected?.id === v.id;
                    return (
                      <tr
                        key={v.id}
                        onClick={() => setSelected(v)}
                        className={[
                          'cursor-pointer transition-colors',
                          isSelected ? 'bg-[#E9EEF5]' : 'hover:bg-[#F8FAFC]',
                        ].join(' ')}
                      >
                        <td className="py-3 px-4 font-bold text-ink">{v.username}</td>
                        <td className="py-3 px-4">
                          <Chip tone={v.assignedMess === 'MESS_A' ? 'mess-a' : v.assignedMess === 'MESS_B' ? 'mess-b' : 'paused'}>
                            {formatMessLabel(v.assignedMess)}
                          </Chip>
                        </td>
                        <td className="py-3 px-4">
                          <Chip tone={v.isActive ? 'active' : 'suspended'}>
                            {v.isActive ? 'Active' : 'Disabled'}
                          </Chip>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-ink-soft">
                          {v.scansCount}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Right: Vendor Detail */}
          <div className="lg:col-span-5 rounded-surface bg-white border border-[#D8E0E8] p-5 space-y-5">
            {!selected ? (
              <p className="text-[0.875rem] text-ink-soft">
                Select a vendor account to manage its mess scope, status, or password.
              </p>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-signage text-[1.375rem] text-ink">{selected.username}</h2>
                    <p className="text-[0.8125rem] text-ink-soft tabular-nums">
                      {selected.scansCount} meal scan{selected.scansCount === 1 ? '' : 's'} recorded
                    </p>
                  </div>
                  <Chip tone={selected.isActive ? 'active' : 'suspended'}>
                    {selected.isActive ? 'Active' : 'Disabled'}
                  </Chip>
                </div>

                <SegmentedControl
                  label="Assigned mess"
                  options={MESS_SCOPE_OPTIONS}
                  value={selected.assignedMess}
                  disabled={saving}
                  onChange={(m) => handlePatchVendor({ assignedMess: m })}
                  helperText="Vendors can only scan students allotted to their assigned mess (or All for roving counters)."
                />

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (resetPassword.length >= 6) {
                      handlePatchVendor({ newPassword: resetPassword });
                    }
                  }}
                  className="space-y-2.5 pt-2 border-t border-[#E6EBF1]"
                >
                  <Field
                    label="Reset vendor password"
                    type="password"
                    placeholder="New password (min 6 chars)"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={saving || resetPassword.length < 6}
                  >
                    Update password
                  </Button>
                </form>

                <div className="rounded-surface border border-[#E8A5A5] bg-[#FFFBFB] p-4 space-y-3">
                  <div>
                    <p className="font-bold text-[0.875rem] text-ink">Access &amp; removal</p>
                    <p className="text-[0.75rem] text-ink-soft">
                      {selected.scansCount > 0
                        ? 'This vendor has scan history, so removing disables login while preserving billing records.'
                        : 'This vendor has no recorded scans and can be permanently deleted.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      disabled={saving}
                      onClick={() => handlePatchVendor({ isActive: !selected.isActive })}
                    >
                      {selected.isActive ? 'Disable login' : 'Enable login'}
                    </Button>
                    <Button
                      variant="danger-outline"
                      disabled={saving}
                      onClick={() => setConfirmRemove(true)}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <IconTrash size={14} />
                        <span>{selected.scansCount > 0 ? 'Deactivate & remove' : 'Delete vendor'}</span>
                      </span>
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Add Vendor Modal */}
        {addOpen && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleCreateVendor}
              className="w-full max-w-[440px] rounded-surface bg-white p-6 border-2 border-ink space-y-4"
            >
              <div>
                <h3 className="font-signage text-[1.375rem] text-ink">Add vendor account</h3>
                <p className="text-[0.8125rem] text-ink-soft">
                  Vendors sign in at <code>/vendor</code> (via the staff login) to scan QR passes for their mess.
                </p>
              </div>

              {addError && <Banner tone="error">{addError}</Banner>}

              <Field
                label="Username"
                placeholder="e.g. MESS_A_COUNTER2"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                required
              />
              <Field
                label="Password"
                type="password"
                placeholder="Minimum 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <div className="space-y-1">
                <label className="block text-[0.8125rem] font-bold text-ink">Assigned mess</label>
                <select
                  value={newMess}
                  onChange={(e) => setNewMess(e.target.value as MessScope)}
                  className="w-full rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem]"
                >
                  <option value="MESS_A">Mess A</option>
                  <option value="MESS_B">Mess B</option>
                  <option value="ALL">All messes (roving / backup)</option>
                </select>
              </div>

              <div className="pt-2 flex justify-end gap-3">
                <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Creating...' : 'Create vendor'}
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* Confirm Remove Vendor Modal */}
        {confirmRemove && selected && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          >
            <div className="w-full max-w-[420px] rounded-surface bg-white p-6 border-2 border-ink">
              <h3 className="font-signage text-[1.375rem] text-ink">
                {selected.scansCount > 0 ? 'Deactivate' : 'Delete'} vendor {selected.username}?
              </h3>
              <p className="mt-2 text-[0.875rem] text-ink-soft">
                {selected.scansCount > 0
                  ? `This account has ${selected.scansCount} recorded meal scans. Its scanner login will be disabled immediately while preserving meal & billing logs.`
                  : 'This vendor has no recorded scans and will be permanently deleted.'}
              </p>
              <div className="mt-6 flex justify-end gap-3">
                <Button variant="secondary" onClick={() => setConfirmRemove(false)}>
                  Cancel
                </Button>
                <Button variant="danger-outline" onClick={handleRemoveVendor}>
                  Confirm
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};

function formatMessLabel(scope: MessScope): string {
  if (scope === 'MESS_A') return 'Mess A';
  if (scope === 'MESS_B') return 'Mess B';
  return 'All messes';
}
