import React, { useState } from 'react';
import { apiFetch, ApiError, apiUrl } from '../../lib/api';
import { RosterCommitResponse, RosterPreviewResponse } from '../../types/api';
import { AdminLayout } from './AdminLayout';
import { Button } from '../../components/ui/Button';
import { Banner } from '../../components/ui/Banner';
import { IconCheck, IconDownload, IconUpload } from '../../components/ui/Icons';

export const AdminRosterUploadPage: React.FC = () => {
  const [uploading, setUploading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<RosterPreviewResponse | null>(null);
  const [commitResult, setCommitResult] = useState<RosterCommitResponse | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [invalidateMissing, setInvalidateMissing] = useState(false);
  const [reactivateSuspended, setReactivateSuspended] = useState(true);

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setCommitResult(null);
    setUploading(true);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await apiFetch<RosterPreviewResponse>('/api/admin/roster/preview', {
        method: 'POST',
        body: formData,
      });
      setPreview(res);
      setInvalidateMissing(false);
      setReactivateSuspended(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to parse roster file.');
    } finally {
      setUploading(false);
    }
  };

  const handleCommit = async () => {
    if (!preview) return;
    setConfirmOpen(false);
    setCommitting(true);
    setError(null);

    try {
      const res = await apiFetch<RosterCommitResponse>('/api/admin/roster/upload', {
        method: 'POST',
        body: JSON.stringify({
          batchId: preview.batchId,
          invalidateMissing,
          reactivateSuspended,
        }),
      });
      setCommitResult(res);
      setPreview(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Commit failed. Please try again.');
    } finally {
      setCommitting(false);
    }
  };

  const currentStep = commitResult ? 3 : preview ? 2 : 1;

  return (
    <AdminLayout>
      <div className="space-y-6">
        <h1 className="font-signage text-[1.75rem] text-ink">Upload roster</h1>

        <div className="flex items-center gap-6 text-[0.875rem]">
          <StepBadge number={1} label="Choose file" active={currentStep === 1} done={currentStep > 1} />
          <StepBadge number={2} label="Review" active={currentStep === 2} done={currentStep > 2} />
          <StepBadge number={3} label="Commit" active={currentStep === 3} done={false} />
        </div>

        {error && <Banner tone="error">{error}</Banner>}

        {commitResult && (
          <Banner tone="success" title="Roster committed to database">
            {commitResult.committedCount} student records saved ({commitResult.createdCount} new QR passes issued,{' '}
            {commitResult.updatedCount} existing students updated, {commitResult.switchedMessCount} mess switches).
            {commitResult.invalidatedMissingCount && commitResult.invalidatedMissingCount > 0
              ? ` ${commitResult.invalidatedMissingCount} absent students from prior semester were suspended & had their QR tokens invalidated.`
              : ''}
            {commitResult.skippedErrorCount > 0 &&
              ` ${commitResult.skippedErrorCount} invalid rows were skipped and can be fixed and re-uploaded.`}
          </Banner>
        )}

        {!preview && (
          <section className="rounded-surface bg-white border border-[#D8E0E8] p-8">
            <h2 className="text-[1.0625rem] font-bold text-ink">Select semester hostel allotment file</h2>
            <p className="mt-1 text-[0.875rem] text-ink-soft">
              Upload an Excel (<code>.xlsx</code>) or CSV (<code>.csv</code>) file containing four required columns:{' '}
              <code>rollNumber</code>, <code>name</code>, <code>collegeEmail</code>, and <code>allottedMess</code>{' '}
              (<code>MESS_A</code> or <code>MESS_B</code>). Nothing is written to the database until you review and commit.
            </p>

            <label className="mt-6 flex flex-col items-center justify-center rounded-surface border-2 border-dashed border-[#B8C2CE] bg-[#F8FAFC] p-10 cursor-pointer hover:border-ink transition-colors">
              <IconUpload size={24} className="text-ink-soft mb-2" />
              <span className="font-bold text-[0.9375rem] text-ink">
                {uploading ? 'Validating spreadsheet...' : 'Choose an .xlsx or .csv file'}
              </span>
              <span className="mt-1 text-[0.8125rem] text-ink-soft">Maximum file size: 10 MB</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                disabled={uploading}
                onChange={(e) => handleFileSelected(e.target.files?.[0])}
                className="sr-only"
              />
            </label>
          </section>
        )}

        {preview && (
          <div className="space-y-5">
            <div className="rounded-surface bg-white border border-[#D8E0E8] px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="font-bold text-ink">{preview.fileName}</p>
                <p className="text-[0.8125rem] text-ink-soft">
                  4 required columns found: {preview.requiredColumnsFound.join(', ')}
                </p>
              </div>
              <Button variant="secondary" onClick={() => setPreview(null)}>
                Choose a different file
              </Button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard value={preview.totalRows} label="rows in file" tone="ink" />
              <StatCard value={preview.readyToCommit} label="ready to commit" tone="ok" />
              <StatCard value={preview.errorCount} label="need fixing" tone={preview.errorCount > 0 ? 'error' : 'ink'} />
              <StatCard value={preview.switchingMessCount} label="students switching mess" tone="ink" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
              <div className="lg:col-span-2 rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E6EBF1] flex items-center justify-between">
                  <h2 className="font-bold text-[1rem] text-ink">
                    {preview.errorCount > 0
                      ? `${preview.errorCount} ${preview.errorCount === 1 ? 'row' : 'rows'} will be skipped`
                      : 'No errors found'}
                  </h2>
                  {preview.errorCount > 0 && (
                    <a
                      href={apiUrl(`/api/admin/roster/errors/${preview.batchId}`)}
                      className="inline-flex items-center gap-2 rounded-control border border-[#C7D0DB] bg-white px-3 py-2 text-[0.8125rem] font-bold text-ink hover:bg-[#F7F9FB]"
                    >
                      <IconDownload size={14} />
                      <span>Download error list</span>
                    </a>
                  )}
                </div>

                {preview.errorCount === 0 ? (
                  <p className="p-5 text-[0.875rem] text-ink-soft">
                    Every row in this file passed validation and is ready to commit.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[0.875rem] border-collapse">
                      <thead>
                        <tr className="border-b border-[#E6EBF1] text-[0.8125rem] text-ink-soft">
                          <th className="py-3 px-4 font-bold">Row</th>
                          <th className="py-3 px-4 font-bold">Roll number</th>
                          <th className="py-3 px-4 font-bold">Problem</th>
                          <th className="py-3 px-4 font-bold">How to fix</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF2F6]">
                        {preview.errors.map((err, idx) => (
                          <tr key={`${err.row}-${idx}`}>
                            <td className="py-3 px-4 tabular-nums text-ink-soft">{err.row}</td>
                            <td className="py-3 px-4 tabular-nums font-bold text-ink">{err.rollNumber || '—'}</td>
                            <td className="py-3 px-4 text-ink">{err.problem}</td>
                            <td className="py-3 px-4 text-ink-soft">{err.howToFix}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="rounded-surface bg-white border border-[#D8E0E8] p-5 space-y-4">
                <h2 className="font-bold text-[1rem] text-ink">When you commit</h2>
                <ul className="space-y-2 text-[0.875rem] text-ink list-disc pl-5">
                  <li>
                    <strong className="tabular-nums">{preview.newStudentsCount}</strong> new students get a QR pass
                  </li>
                  <li>
                    <strong className="tabular-nums">{preview.existingUpdatedCount}</strong> existing students are updated
                  </li>
                  <li>
                    <strong className="tabular-nums">{preview.switchingMessCount}</strong> switch mess. Their current QR
                    keeps working
                  </li>
                </ul>

                <div className="space-y-2.5 pt-2 border-t border-[#E6EBF1] text-[0.8125rem]">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reactivateSuspended}
                      onChange={(e) => setReactivateSuspended(e.target.checked)}
                      className="mt-0.5 rounded border-[#B8C2CE]"
                    />
                    <span className="text-ink">
                      Reactivate any <strong>Suspended</strong> students listed in this file
                    </span>
                  </label>

                  {preview.missingActiveCount > 0 && (
                    <label className="flex items-start gap-2 cursor-pointer rounded-control bg-[#FFF8EB] border border-[#F0D39A] p-2.5">
                      <input
                        type="checkbox"
                        checked={invalidateMissing}
                        onChange={(e) => setInvalidateMissing(e.target.checked)}
                        className="mt-0.5 rounded border-[#B8C2CE]"
                      />
                      <span className="text-ink">
                        <strong>Semester rollover:</strong> invalidate &amp; suspend{' '}
                        <strong className="tabular-nums">{preview.missingActiveCount}</strong> currently active
                        students not in this file
                      </span>
                    </label>
                  )}
                </div>

                <div className="space-y-2 pt-2">
                  <Button
                    fullWidth
                    disabled={preview.readyToCommit === 0 || committing}
                    onClick={() => setConfirmOpen(true)}
                  >
                    {committing ? 'Committing...' : `Commit ${preview.readyToCommit} valid rows`}
                  </Button>
                  <Button variant="secondary" fullWidth onClick={() => setPreview(null)} disabled={committing}>
                    Cancel upload
                  </Button>
                </div>

                {preview.errorCount > 0 && (
                  <p className="text-[0.75rem] text-ink-soft">Skipped rows can be fixed and uploaded again later.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {confirmOpen && preview && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="commit-dialog-title"
            className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4"
          >
            <div className="w-full max-w-[440px] rounded-surface bg-white p-6 border-2 border-ink">
              <h3 id="commit-dialog-title" className="font-signage text-[1.375rem] text-ink">
                Commit {preview.readyToCommit} rows from {preview.fileName}?
              </h3>
              <p className="mt-2 text-[0.875rem] text-ink-soft">
                This will provision QR tokens for {preview.newStudentsCount} new students and update{' '}
                {preview.existingUpdatedCount} existing allotments immediately. Existing passes remain valid.
              </p>
              <div className="mt-6 flex justify-end gap-3">
                <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button onClick={handleCommit}>Confirm commit</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
};

const StepBadge: React.FC<{ number: number; label: string; active: boolean; done: boolean }> = ({
  number,
  label,
  active,
  done,
}) => (
  <div className="flex items-center gap-2">
    <span
      className={[
        'inline-flex h-6 w-6 items-center justify-center rounded-full text-[0.8125rem] font-bold tabular-nums',
        done ? 'bg-entry-ok text-white' : active ? 'bg-ink text-white' : 'bg-[#D8E0E8] text-ink-soft',
      ].join(' ')}
    >
      {done ? <IconCheck size={14} /> : number}
    </span>
    <span className={active || done ? 'font-bold text-ink' : 'text-ink-soft'}>{label}</span>
  </div>
);

const StatCard: React.FC<{ value: number; label: string; tone: 'ink' | 'ok' | 'error' }> = ({
  value,
  label,
  tone,
}) => {
  const color = tone === 'ok' ? 'text-entry-ok' : tone === 'error' ? 'text-rejected' : 'text-ink';
  return (
    <div className="rounded-surface bg-white border border-[#D8E0E8] px-5 py-4">
      <p className={`font-signage text-[2.125rem] leading-none tabular-nums ${color}`}>{value}</p>
      <p className="mt-2 text-[0.8125rem] text-ink-soft">{label}</p>
    </div>
  );
};
