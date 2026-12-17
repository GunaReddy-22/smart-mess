import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { AdminLayout } from './AdminLayout';

interface AuditRow {
  id: string;
  action: string;
  actor: string;
  actorRole: string;
  targetRollNumber: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export const AdminAuditLogPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditRow[]>([]);

  useEffect(() => {
    apiFetch<{ logs: AuditRow[] }>('/api/admin/audit-logs').then((res) => setLogs(res.logs));
  }, []);

  return (
    <AdminLayout>
      <div className="space-y-5">
        <h1 className="font-signage text-[28px] text-ink">Audit log</h1>
        <div className="rounded-surface bg-white border border-[#D8E0E8] overflow-hidden">
          {logs.length === 0 ? (
            <p className="p-6 text-[14px] text-ink-soft">No audit events recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EBF1] text-[13px] text-ink-soft">
                    <th className="py-3 px-4 font-bold">Timestamp</th>
                    <th className="py-3 px-4 font-bold">Actor</th>
                    <th className="py-3 px-4 font-bold">Action</th>
                    <th className="py-3 px-4 font-bold">Target</th>
                    <th className="py-3 px-4 font-bold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F6]">
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 px-4 tabular-nums text-ink-soft whitespace-nowrap">
                        {new Date(l.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-bold text-ink">{l.actor}</td>
                      <td className="py-3 px-4 text-ink">{l.action.replace(/_/g, ' ')}</td>
                      <td className="py-3 px-4 tabular-nums text-ink">{l.targetRollNumber ?? '—'}</td>
                      <td className="py-3 px-4 text-[12px] text-ink-soft font-mono">
                        {JSON.stringify(l.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AdminLayout>
  );
};
