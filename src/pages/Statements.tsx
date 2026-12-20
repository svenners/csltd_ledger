import React, { useEffect, useState } from 'react';
import { Trash2, Search } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatDateUK } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import { ConfirmDialog, StatusBadge } from '../components/ui/ConfirmDialog';
import type { UploadedStatement } from '../types';

export function Statements() {
  const { notify } = useToast();
  const [rows, setRows] = useState<UploadedStatement[]>([]);
  const [search, setSearch] = useState('');
  const [toDelete, setToDelete] = useState<UploadedStatement | null>(null);

  const load = async (q: string) => {
    try {
      const qs = q.trim() ? `?search=${encodeURIComponent(q.trim())}` : '';
      setRows(await apiRequest<UploadedStatement[]>(`/api/statements${qs}`));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load statements.', 'error');
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => load(search), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const handleDelete = async () => {
    if (!toDelete) return;
    try {
      await apiRequest(`/api/statements/${toDelete.id}`, { method: 'DELETE' });
      notify('Statement removed from register', 'success');
      setToDelete(null);
      load(search);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
        <label htmlFor="stmt-search" className="sr-only">Search statements</label>
        <input
          id="stmt-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search filename, bank, account..."
          className="w-full rounded border border-outline-variant bg-surface py-1.5 pr-3 pl-8 text-sm"
        />
      </div>

      <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
              <tr>
                <th className="px-3 py-2.5">File</th>
                <th className="px-3 py-2.5">Format</th>
                <th className="px-3 py-2.5">Bank / Account</th>
                <th className="px-3 py-2.5">Period</th>
                <th className="px-3 py-2.5">Reconciliation</th>
                <th className="px-3 py-2.5 text-right">Imported / Dup</th>
                <th className="w-16 px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-on-surface-variant">
                    No uploaded statements recorded yet.
                  </td>
                </tr>
              ) : (
                rows.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-low/50">
                    <td className="px-3 py-2 font-medium text-on-surface">{s.filename}</td>
                    <td className="px-3 py-2"><StatusBadge label={s.file_format} /></td>
                    <td className="px-3 py-2 text-xs text-on-surface-variant">
                      {s.bank_name || '—'} {s.sort_code ? `(${s.sort_code})` : ''}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-on-surface-variant">
                      {formatDateUK(s.period_start)} – {formatDateUK(s.period_end)}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge
                        label={s.reconciliation_status}
                        variant={
                          s.reconciliation_status === 'balanced'
                            ? 'success'
                            : s.reconciliation_status === 'mismatch'
                              ? 'danger'
                              : 'neutral'
                        }
                      />
                    </td>
                    <td className="px-3 py-2 text-right text-xs tabular-nums">
                      {s.imported_count} / {s.duplicate_count}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setToDelete(s)}
                        aria-label={`Delete statement ${s.filename}`}
                        className="rounded p-1 text-on-surface-variant hover:bg-error-container hover:text-error"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete statement record?"
        message={`Remove "${toDelete?.filename}" from the register? Imported transactions are kept (their statement link is cleared).`}
        confirmLabel="Remove"
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
