import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch, ApiError } from '../../lib/api';
import { MessId, StudentStatus } from '../../types/api';
import { AdminLayout } from './AdminLayout';
import { Button } from '../../components/ui/Button';
import { Chip } from '../../components/ui/Chip';
import { Banner } from '../../components/ui/Banner';
import { Field } from '../../components/ui/Field';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { TableSkeleton } from '../../components/ui/TableSkeleton';
import { IconPlus, IconRefresh, IconShield, IconTrash } from '../../components/ui/Icons';

interface StudentListItem {
  id: string;
  rollNumber: string;
  name: string;
  collegeEmail: string;
  allottedMess: MessId;
  status: StudentStatus;
  isVerified: boolean;
  updatedAt: string;
}

interface StudentActivityResponse {
  mealLogs: Array<{
    id: string;
    date: string;
    mealType: string;
    messId: MessId;
    manualOverride: boolean;
    timeLabel: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    actor: string;
    details: Record<string, unknown>;
    createdAt: string;
  }>;
}

interface SemesterPreviewResponse {
  count: number;
  sample: Array<{
    rollNumber: string;
    name: string;
    allottedMess: MessId;
    status: StudentStatus;
  }>;
}

const MESS_OPTIONS: Array<{ value: MessId; label: string }> = [
  { value: 'MESS_A', label: 'Mess A' },
  { value: 'MESS_B', label: 'Mess B' },
];

const STATUS_OPTIONS: Array<{ value: StudentStatus; label: string }> = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'REBATE', label: 'Rebate' },
  { value: 'SUSPENDED', label: 'Suspended' },
];

export const AdminStudentsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [messFilter, setMessFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [students, setStudents] = useState<StudentListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<StudentListItem | null>(null);
  const [selectedRolls, setSelectedRolls] = useState<Set<string>>(new Set());
  const [activity, setActivity] = useState<StudentActivityResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmRegen, setConfirmRegen] = useState(false);

  // Inline edit name/email
  const [editingDetails, setEditingDetails] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');

  // Manual student creation modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newRoll, setNewRoll] = useState('');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newMess, setNewMess] = useState<MessId>('MESS_A');
  const [newStatus, setNewStatus] = useState<StudentStatus>('ACTIVE');
  const [addError, setAddError] = useState<string | null>(null);

  // Semester invalidation modal
  const [semModalOpen, setSemModalOpen] = useState(false);
  const [semMode, setSemMode] = useState<'ROLL_PREFIX' | 'ROLL_LIST' | 'ALL_ACTIVE'>('ROLL_PREFIX');
  const [semPrefix, setSemPrefix] = useState('');
  const [semRollText, setSemRollText] = useState('');
  const [semMess, setSemMess] = useState<'ALL' | MessId>('ALL');
  const [semRotateQr, setSemRotateQr] = useState(true);
  const [semReason, setSemReason] = useState('Semester completion');
  const [semPreview, setSemPreview] = useState<SemesterPreviewResponse | null>(null);
  const [semError, setSemError] = useState<string | null>(null);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (messFilter) params.set('mess', messFilter);
      if (statusFilter) params.set('status', statusFilter);

      const res = await apiFetch<{ students: StudentListItem[]; total: number }>(
        `/api/admin/students?${params.toString()}`
      );
      setStudents(res.students);
      setTotal(res.total);
      if (res.students.length > 0) {
        setSelected((prev) => {
          if (!prev) return res.students[0];
          return res.students.find((s) => s.rollNumber === prev.rollNumber) ?? res.students[0];
        });
      } else {
        setSelected(null);
      }
    } finally {
      setLoading(false);
    }
  }, [query, messFilter, statusFilter]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  useEffect(() => {
    setEditingDetails(false);
    if (!selected) {
      setActivity(null);
      return;
    }
    setEditName(selected.name);
    setEditEmail(selected.collegeEmail);
    apiFetch<StudentActivityResponse>(`/api/admin/student/${selected.rollNumber}/activity`)
      .then(setActivity)
      .catch(() => setActivity(null));
  }, [selected]);

  const handlePatch = async (patch: {
    name?: string;
    collegeEmail?: string;
    allottedMess?: MessId;
    status?: StudentStatus;
    regenerateQr?: boolean;
    invalidatePass?: boolean;
  }) => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    setConfirmRegen(false);

    try {
      const res = await apiFetch<{ student: StudentListItem }>(
        `/api/admin/student/${selected.rollNumber}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        }
      );
      setSelected(res.student);
      setEditingDetails(false);
      setStudents((prev) =>
        prev.map((s) => (s.rollNumber === res.student.rollNumber ? res.student : s))
      );
      setFeedback(
        patch.invalidatePass
          ? `Pass invalidated for ${res.student.name}. Status set to Suspended and old QR rotated.`
          : patch.regenerateQr
          ? `New QR token generated for ${res.student.name}. Their previous pass stopped working immediately.`
          : `Updated ${res.student.name}. Changes take effect on the next scan.`
      );
      const act = await apiFetch<StudentActivityResponse>(
        `/api/admin/student/${res.student.rollNumber}/activity`
      );
      setActivity(act);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to update student.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStudent = async () => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/admin/student/${selected.rollNumber}`, { method: 'DELETE' });
      setFeedback(`Removed ${selected.name} (${selected.rollNumber}) from the roster.`);
      setSelectedRolls((prev) => {
        const next = new Set(prev);
        next.delete(selected.rollNumber);
        return next;
      });
      await loadStudents();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to remove student.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ student: StudentListItem }>('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({
          rollNumber: newRoll.trim().toUpperCase(),
          name: newName.trim(),
          collegeEmail: newEmail.trim().toLowerCase(),
          allottedMess: newMess,
          status: newStatus,
        }),
      });
      setAddModalOpen(false);
      setNewRoll('');
      setNewName('');
      setNewEmail('');
      setNewMess('MESS_A');
      setNewStatus('ACTIVE');
      setFeedback(`Added ${res.student.name} (${res.student.rollNumber}) and generated a QR pass.`);
      await loadStudents();
      setSelected(res.student);
    } catch (err) {
      setAddError(err instanceof ApiError ? err.message : 'Unable to add student.');
    } finally {
      setSaving(false);
    }
  };

  const toggleRoll = (roll: string) => {
    setSelectedRolls((prev) => {
      const next = new Set(prev);
      if (next.has(roll)) next.delete(roll);
      else next.add(roll);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    if (students.length === 0) return;
    const allChecked = students.every((s) => selectedRolls.has(s.rollNumber));
    setSelectedRolls((prev) => {
      const next = new Set(prev);
      if (allChecked) {
        students.forEach((s) => next.delete(s.rollNumber));
      } else {
        students.forEach((s) => next.add(s.rollNumber));
      }
      return next;
    });
  };

  const handleBulkInvalidateSelected = async () => {
    if (selectedRolls.size === 0) return;
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ invalidatedCount: number; message: string }>(
        '/api/admin/students/semester-invalidate',
        {
          method: 'POST',
          body: JSON.stringify({
            mode: 'ROLL_LIST',
            rollNumbers: Array.from(selectedRolls),
            rotateQr: true,
            reason: 'Bulk OCW selection invalidation',
          }),
        }
      );
      setSelectedRolls(new Set());
      setFeedback(res.message);
      await loadStudents();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Bulk invalidation failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkStatusSelected = async (status: StudentStatus) => {
    if (selectedRolls.size === 0) return;
    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await Promise.all(
        Array.from(selectedRolls).map((roll) =>
          apiFetch(`/api/admin/student/${roll}`, {
            method: 'PATCH',
            body: JSON.stringify({ status }),
          })
        )
      );
      const count = selectedRolls.size;
      setSelectedRolls(new Set());
      setFeedback(`Updated ${count} selected students to ${status.toLowerCase()}.`);
      await loadStudents();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Bulk status update failed.');
    } finally {
      setSaving(false);
    }
  };

  const buildSemPayload = () => ({
    mode: semMode,
    rollPrefix: semMode === 'ROLL_PREFIX' ? semPrefix.trim().toUpperCase() : undefined,
    rollNumbers:
      semMode === 'ROLL_LIST'
        ? semRollText
            .split(/[\s,;]+/)
            .map((r) => r.trim().toUpperCase())
            .filter(Boolean)
        : undefined,
    messId: semMess,
    rotateQr: semRotateQr,
    reason: semReason.trim() || 'Semester completion',
  });

  const handleSemesterPreview = async () => {
    setSemError(null);
    setSemPreview(null);
    setSaving(true);
    try {
      const res = await apiFetch<SemesterPreviewResponse>(
        '/api/admin/students/semester-invalidate/preview',
        {
          method: 'POST',
          body: JSON.stringify(buildSemPayload()),
        }
      );
      setSemPreview(res);
    } catch (err) {
      setSemError(err instanceof ApiError ? err.message : 'Preview failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleSemesterCommit = async () => {
    setSemError(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ invalidatedCount: number; message: string }>(
        '/api/admin/students/semester-invalidate',
        {
          method: 'POST',
          body: JSON.stringify(buildSemPayload()),
        }
      );
      setSemModalOpen(false);
      setSemPreview(null);
      setFeedback(res.message);
      await loadStudents();
    } catch (err) {
      setSemError(err instanceof ApiError ? err.message : 'Semester invalidation failed.');
    } finally {
      setSaving(false);
    }
  };

  const allVisibleSelected = students.length > 0 && students.every((s) => selectedRolls.has(s.rollNumber));

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-signage text-[1.75rem] text-ink">Students</h1>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              onClick={() => {
                setSemError(null);
                setSemPreview(null);
                setSemModalOpen(true);
              }}
            >
              <span className="inline-flex items-center gap-2">
                <IconShield size={15} />
                <span>Semester invalidation</span>
              </span>
            </Button>
            <Button
              onClick={() => {
                setAddError(null);
                setAddModalOpen(true);
              }}
            >
              <span className="inline-flex items-center gap-2">
                <IconPlus size={15} />
                <span>Add student</span>
              </span>
            </Button>
          </div>
        </div>

        {feedback && <Banner tone="success">{feedback}</Banner>}
        {errorMsg && <Banner tone="error">{errorMsg}</Banner>}

        {selectedRolls.size > 0 && (
          <div className="rounded-surface bg-white border border-ink px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[0.875rem] font-bold text-ink tabular-nums">
              {selectedRolls.size} student{selectedRolls.size === 1 ? '' : 's'} selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" disabled={saving} onClick={() => handleBulkStatusSelected('ACTIVE')}>
                Set Active
              </Button>
              <Button variant="secondary" disabled={saving} onClick={() => handleBulkStatusSelected('REBATE')}>
                Set Rebate
              </Button>
              <Button variant="danger-outline" disabled={saving} onClick={handleBulkInvalidateSelected}>
                Invalidate &amp; rotate QR
              </Button>
              <button
                type="button"
                onClick={() => setSelectedRolls(new Set())}
                className="text-[0.8125rem] text-ink-soft underline px-2"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Split-pane Search + Detail Panel (UI Spec Page 20) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Search + Table */}
          <div className="lg:col-span-7 rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
            <div className="p-4 border-b border-[#E6EBF1] flex flex-wrap gap-3">
              <input
                type="search"
                placeholder="Search roll number or name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="flex-1 min-w-[180px] rounded-control border border-[#B8C2CE] px-3 py-2 text-[0.875rem] tabular-nums"
              />
              <select
                value={messFilter}
                onChange={(e) => setMessFilter(e.target.value)}
                aria-label="Filter by mess"
                className="rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem]"
              >
                <option value="">Any mess</option>
                <option value="MESS_A">Mess A</option>
                <option value="MESS_B">Mess B</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
                className="rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem]"
              >
                <option value="">Any status</option>
                <option value="ACTIVE">Active</option>
                <option value="REBATE">Rebate</option>
                <option value="SUSPENDED">Suspended</option>
              </select>
            </div>

            {loading ? (
              <TableSkeleton columns={5} rows={6} />
            ) : students.length === 0 ? (
              <p className="p-6 text-[0.875rem] text-ink-soft">
                No students match. Check the roll number or clear filters.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[0.875rem] border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EBF1] text-[0.8125rem] text-ink-soft">
                    <th className="py-3 pl-4 pr-2 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all visible students"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        className="rounded border-[#B8C2CE]"
                      />
                    </th>
                    <th className="py-3 px-3 font-bold">Roll number</th>
                    <th className="py-3 px-3 font-bold">Name</th>
                    <th className="py-3 px-3 font-bold">Mess</th>
                    <th className="py-3 px-3 font-bold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {students.map((stu) => {
                    const isSelected = selected?.rollNumber === stu.rollNumber;
                    const isChecked = selectedRolls.has(stu.rollNumber);
                    return (
                      <tr
                        key={stu.id}
                        onClick={() => setSelected(stu)}
                        className={[
                          'cursor-pointer transition-colors',
                          isSelected ? 'bg-[#E9EEF5]' : 'hover:bg-[#F8FAFC]',
                        ].join(' ')}
                      >
                        <td
                          className="py-3 pl-4 pr-2"
                          onClick={(e) => {
                            e.stopPropagation();
                          }}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Select ${stu.rollNumber}`}
                            checked={isChecked}
                            onChange={() => toggleRoll(stu.rollNumber)}
                            className="rounded border-[#B8C2CE]"
                          />
                        </td>
                        <td className="py-3 px-3 tabular-nums font-bold text-ink">{stu.rollNumber}</td>
                        <td className="py-3 px-3 text-ink">{stu.name}</td>
                        <td className="py-3 px-3">
                          <Chip tone={stu.allottedMess === 'MESS_A' ? 'mess-a' : 'mess-b'}>
                            {stu.allottedMess === 'MESS_A' ? 'Mess A' : 'Mess B'}
                          </Chip>
                        </td>
                        <td className="py-3 px-3">
                          <Chip
                            tone={
                              stu.status === 'ACTIVE'
                                ? 'active'
                                : stu.status === 'REBATE'
                                ? 'rebate'
                                : 'suspended'
                            }
                          >
                            {stu.status.charAt(0) + stu.status.slice(1).toLowerCase()}
                          </Chip>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                </table>
              </div>
            )}

            <div className="px-4 py-3 border-t border-[#E6EBF1] text-[0.75rem] text-ink-soft tabular-nums">
              Showing {students.length} of {total} matching students
            </div>
          </div>

          {/* Right: Selected Student Detail Panel */}
          <div className="lg:col-span-5 rounded-surface bg-white border border-[#D8E0E8] p-5 space-y-5">
            {!selected ? (
              <p className="text-[0.875rem] text-ink-soft">
                Select a student row to manage their mess allotment or pass.
              </p>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-signage text-[1.375rem] text-ink">{selected.name}</h2>
                    <p className="text-[0.8125rem] text-ink-soft tabular-nums break-all">
                      {selected.rollNumber} &middot; {selected.collegeEmail}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Chip tone={selected.isVerified ? 'active' : 'paused'}>
                      {selected.isVerified ? 'Verified' : 'Unverified'}
                    </Chip>
                  </div>
                </div>

                {editingDetails ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handlePatch({ name: editName.trim(), collegeEmail: editEmail.trim().toLowerCase() });
                    }}
                    className="rounded-surface border border-[#D8E0E8] bg-[#F8FAFC] p-4 space-y-3"
                  >
                    <Field
                      label="Full name"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                    />
                    <Field
                      label="College email"
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      required
                    />
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="secondary" onClick={() => setEditingDetails(false)}>
                        Cancel
                      </Button>
                      <Button type="submit" disabled={saving}>
                        Save details
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div>
                    <button
                      type="button"
                      onClick={() => setEditingDetails(true)}
                      className="text-[0.8125rem] font-bold text-ink underline"
                    >
                      Edit name or email
                    </button>
                  </div>
                )}

                {/* Segmented Control: Allotted Mess */}
                <SegmentedControl
                  label="Allotted mess"
                  options={MESS_OPTIONS}
                  value={selected.allottedMess}
                  disabled={saving}
                  onChange={(m) => handlePatch({ allottedMess: m })}
                />

                {/* Segmented Control: Account Status */}
                <SegmentedControl
                  label="Status"
                  options={STATUS_OPTIONS}
                  value={selected.status}
                  disabled={saving}
                  onChange={(st) => handlePatch({ status: st })}
                  helperText="Rebate and Suspended block entry at every scanner straight away."
                />

                {/* Contained Danger Box: Regenerate QR / Invalidate Pass */}
                <div className="rounded-surface border border-[#E8A5A5] bg-[#FFFBFB] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-bold text-[0.875rem] text-ink">QR pass &amp; invalidation</p>
                      <p className="text-[0.75rem] text-ink-soft">
                        Regenerate rotates the QR token; Invalidate also suspends the pass for semester exit.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="danger-outline" onClick={() => setConfirmRegen(true)} disabled={saving}>
                      <span className="inline-flex items-center gap-2">
                        <IconRefresh size={14} />
                        <span>Regenerate QR</span>
                      </span>
                    </Button>
                    {selected.status !== 'SUSPENDED' && (
                      <Button
                        variant="danger-outline"
                        onClick={() => handlePatch({ invalidatePass: true })}
                        disabled={saving}
                      >
                        Invalidate pass
                      </Button>
                    )}
                    <Button variant="secondary" onClick={handleDeleteStudent} disabled={saving}>
                      <span className="inline-flex items-center gap-1.5">
                        <IconTrash size={14} />
                        <span>Remove</span>
                      </span>
                    </Button>
                  </div>
                </div>

                {/* Recent Activity */}
                <div className="space-y-2">
                  <h3 className="text-[0.875rem] font-bold text-ink">Recent activity</h3>
                  {!activity || (activity.mealLogs.length === 0 && activity.auditLogs.length === 0) ? (
                    <p className="text-[0.8125rem] text-ink-soft">No scans or administrative changes recorded yet.</p>
                  ) : (
                    <ul className="divide-y divide-[#EEF2F6] text-[0.8125rem]">
                      {activity.mealLogs.slice(0, 4).map((m) => (
                        <li key={m.id} className="py-2 flex justify-between gap-2">
                          <span className="text-ink-soft tabular-nums">
                            {m.date} {m.timeLabel}
                          </span>
                          <span className="text-ink">
                            {m.mealType} &middot; {m.messId === 'MESS_A' ? 'Mess A' : 'Mess B'} &middot;{' '}
                            {m.manualOverride ? 'Manual' : 'QR'}
                          </span>
                        </li>
                      ))}
                      {activity.auditLogs.slice(0, 4).map((a) => (
                        <li key={a.id} className="py-2 flex justify-between gap-2">
                          <span className="text-ink-soft tabular-nums">{a.createdAt.slice(0, 10)}</span>
                          <span className="text-ink">
                            {a.action.replace(/_/g, ' ')} by {a.actor}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Confirm Regenerate QR Dialog (UI Spec Page 23) */}
        {confirmRegen && selected && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          >
            <div className="w-full max-w-[420px] rounded-surface bg-white p-6 border-2 border-ink">
              <h3 className="font-signage text-[1.375rem] text-ink">
                Regenerate QR for {selected.name} ({selected.rollNumber})?
              </h3>
              <p className="mt-2 text-[0.875rem] text-ink-soft">
                Their previous pass stops working immediately at all scanners. They will need to save the new pass from
                the Student portal. This action is recorded in the audit log.
              </p>
              <div className="mt-6 flex justify-end gap-3">
                <Button variant="secondary" onClick={() => setConfirmRegen(false)}>
                  Cancel
                </Button>
                <Button variant="danger-outline" onClick={() => handlePatch({ regenerateQr: true })}>
                  Regenerate QR
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Manual Student Addition Modal */}
        {addModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleAddStudent}
              className="w-full max-w-[460px] rounded-surface bg-white p-6 border-2 border-ink space-y-4"
            >
              <div>
                <h3 className="font-signage text-[1.375rem] text-ink">Add student manually</h3>
                <p className="text-[0.8125rem] text-ink-soft">
                  For mid-semester admissions or late hostel allotments. A QR token is provisioned immediately.
                </p>
              </div>

              {addError && <Banner tone="error">{addError}</Banner>}

              <Field
                label="Roll number"
                placeholder="e.g. 241310022"
                value={newRoll}
                onChange={(e) => setNewRoll(e.target.value)}
                required
              />
              <Field
                label="Full name"
                placeholder="e.g. Aarav Mehta"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
              <Field
                label="College email"
                type="email"
                placeholder="e.g. 241310022@nitdelhi.ac.in"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                required
              />

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[0.8125rem] font-bold text-ink">Allotted mess</label>
                  <select
                    value={newMess}
                    onChange={(e) => setNewMess(e.target.value as MessId)}
                    className="w-full rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem]"
                  >
                    <option value="MESS_A">Mess A</option>
                    <option value="MESS_B">Mess B</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-[0.8125rem] font-bold text-ink">Initial status</label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as StudentStatus)}
                    className="w-full rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem]"
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="REBATE">Rebate</option>
                    <option value="SUSPENDED">Suspended</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-3">
                <Button type="button" variant="secondary" onClick={() => setAddModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? 'Adding...' : 'Add student'}
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* Semester Completion Invalidation Modal */}
        {semModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          >
            <div className="w-full max-w-[540px] rounded-surface bg-white p-6 border-2 border-ink space-y-4 max-h-[90vh] overflow-y-auto">
              <div>
                <h3 className="font-signage text-[1.375rem] text-ink">Semester completion invalidation</h3>
                <p className="text-[0.8125rem] text-ink-soft">
                  Suspends completed/graduating students and rotates their QR tokens so old passes and offline caches
                  are blocked immediately, while keeping all meal logs and billing reports intact.
                </p>
              </div>

              {semError && <Banner tone="error">{semError}</Banner>}

              <div className="space-y-1">
                <label className="block text-[0.8125rem] font-bold text-ink">Target scope</label>
                <select
                  value={semMode}
                  onChange={(e) => {
                    setSemMode(e.target.value as 'ROLL_PREFIX' | 'ROLL_LIST' | 'ALL_ACTIVE');
                    setSemPreview(null);
                  }}
                  className="w-full rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem]"
                >
                  <option value="ROLL_PREFIX">By roll number prefix / graduating batch (e.g. 2212 or ME22)</option>
                  <option value="ROLL_LIST">Specific roll numbers (comma or newline separated)</option>
                  <option value="ALL_ACTIVE">All currently active &amp; rebate students (full semester reset)</option>
                </select>
              </div>

              {semMode === 'ROLL_PREFIX' && (
                <Field
                  label="Roll number prefix"
                  placeholder="e.g. 2212 or ME22"
                  value={semPrefix}
                  onChange={(e) => {
                    setSemPrefix(e.target.value);
                    setSemPreview(null);
                  }}
                />
              )}

              {semMode === 'ROLL_LIST' && (
                <div className="space-y-1">
                  <label className="block text-[0.8125rem] font-bold text-ink">Roll numbers</label>
                  <textarea
                    rows={3}
                    placeholder="221210003, 221210016..."
                    value={semRollText}
                    onChange={(e) => {
                      setSemRollText(e.target.value);
                      setSemPreview(null);
                    }}
                    className="w-full rounded-control border border-[#B8C2CE] px-3 py-2 text-[0.875rem] tabular-nums"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[0.8125rem] font-bold text-ink">Mess filter</label>
                  <select
                    value={semMess}
                    onChange={(e) => {
                      setSemMess(e.target.value as 'ALL' | MessId);
                      setSemPreview(null);
                    }}
                    className="w-full rounded-control border border-[#B8C2CE] bg-white px-3 py-2 text-[0.875rem]"
                  >
                    <option value="ALL">Both Mess A &amp; B</option>
                    <option value="MESS_A">Mess A only</option>
                    <option value="MESS_B">Mess B only</option>
                  </select>
                </div>
                <Field
                  label="Reason / semester label"
                  value={semReason}
                  onChange={(e) => setSemReason(e.target.value)}
                />
              </div>

              <label className="flex items-start gap-2 text-[0.8125rem] cursor-pointer">
                <input
                  type="checkbox"
                  checked={semRotateQr}
                  onChange={(e) => setSemRotateQr(e.target.checked)}
                  className="mt-0.5 rounded border-[#B8C2CE]"
                />
                <span className="text-ink">
                  Also rotate QR tokens so saved pass PNGs and cached offline snapshots cannot match
                </span>
              </label>

              {semPreview && (
                <div className="rounded-surface border border-[#D8E0E8] bg-[#F8FAFC] p-4 space-y-2">
                  <p className="text-[0.875rem] font-bold text-ink tabular-nums">
                    {semPreview.count} student{semPreview.count === 1 ? '' : 's'} will be suspended &amp; invalidated
                  </p>
                  {semPreview.sample.length > 0 && (
                    <ul className="text-[0.8125rem] text-ink-soft space-y-1 max-h-36 overflow-y-auto">
                      {semPreview.sample.map((s) => (
                        <li key={s.rollNumber} className="tabular-nums">
                          <strong>{s.rollNumber}</strong> &middot; {s.name} ({s.allottedMess === 'MESS_A' ? 'Mess A' : 'Mess B'})
                        </li>
                      ))}
                      {semPreview.count > semPreview.sample.length && (
                        <li>...and {semPreview.count - semPreview.sample.length} more</li>
                      )}
                    </ul>
                  )}
                </div>
              )}

              <div className="pt-2 flex justify-end gap-3">
                <Button type="button" variant="secondary" onClick={() => setSemModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="button" variant="secondary" disabled={saving} onClick={handleSemesterPreview}>
                  Preview affected
                </Button>
                <Button
                  type="button"
                  variant="danger-outline"
                  disabled={saving || !semPreview || semPreview.count === 0}
                  onClick={handleSemesterCommit}
                >
                  {saving ? 'Invalidating...' : 'Confirm invalidation'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};
