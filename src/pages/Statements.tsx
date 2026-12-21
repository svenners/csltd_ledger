import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2, Search, ExternalLink, ArrowRight } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatDateUK } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';
import { StatusBadge } from '../components/ui/ConfirmDialog';
import type { UploadedStatement } from '../types';

export function Statements() {
  const { notify } = useToast();
  const [rows, setRows] = useState<UploadedStatement[]>([]);
  const [search, setSearch] = useState('');
  const [toDelete, setToDelete] = useState<UploadedStatement | null>(null);
  const [deleteLinkedTx, setDeleteLinkedTx] = useState(false);
  const [deleting, setDeleting] = useState(false);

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
    setDeleting(true);
    try {
      const qs = deleteLinkedTx ? '?deleteTransactions=true' : '';
      const res = await apiRequest<{ success: boolean; deletedTransactions: number }>(
        `/api/statements/${toDelete.id}${qs}`,
        { method: 'DELETE' }
      );
      notify(
        deleteLinkedTx
          ? `Deleted statement and ${res.deletedTransactions} linked transaction(s).`
          : 'Statement removed from register (transactions kept).',
        'success'
      );
      setToDelete(null);
      setDeleteLinkedTx(false);
      load(search);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setDeleting(false);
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
                <th className="px-3 py-2.5">Links</th>
                <th className="px-3 py-2.5 text-right">Imported / Dup</th>
                <th className="w-16 px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-on-surface-variant">
                    No uploaded statements recorded yet.
                  </td>
                </tr>
              ) : (
                rows.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-low/50">
                    <td className="px-3 py-2 font-medium text-on-surface">{s.filename}</td>
                    <td className="px-3 py-2"><StatusBadge label={s.file_format} /></td>
                    <td className="px-3 py-2 text-xs">
                      {s.bank_name || s.sort_code || s.account_number ? (
                        <div>
                          <div className="font-medium text-on-surface">{s.bank_name || 'Bank Account'}</div>
                          <div className="font-mono text-[11px] text-on-surface-variant">
                            {[s.sort_code, s.account_number].filter(Boolean).join(' · ') || '—'}
                          </div>
                        </div>
                      ) : (
                        <span className="text-on-surface-variant">—</span>
                      )}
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
                    <td className="whitespace-nowrap px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/transactions?statementId=${s.id}`}
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        >
                          Transactions ({s.linked_tx_count ?? s.imported_count})
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                        {s.drive_file_url && (
                          <a
                            href={s.drive_file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-secondary hover:underline"
                          >
                            Drive <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right text-xs tabular-nums">
                      {s.imported_count} / {s.duplicate_count}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteLinkedTx(false);
                          setToDelete(s);
                        }}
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

      <Modal
        open={Boolean(toDelete)}
        onClose={() => {
          setToDelete(null);
          setDeleteLinkedTx(false);
        }}
        title="Delete statement record?"
        size="sm"
      >
        <p className="text-sm text-on-surface-variant">
          Remove <strong>"{toDelete?.filename}"</strong> from the Statement Register?
        </p>

        <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded border border-outline-variant bg-surface-low/50 p-3 text-xs text-on-surface">
          <input
            type="checkbox"
            checked={deleteLinkedTx}
            onChange={(e) => setDeleteLinkedTx(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            <strong>Also delete linked transactions</strong> imported from this statement (
            {toDelete?.linked_tx_count ?? toDelete?.imported_count ?? 0} transaction(s)).
            {!deleteLinkedTx && (
              <span className="mt-0.5 block text-on-surface-variant">
                If unchecked, transactions stay in your ledger with their statement link cleared.
              </span>
            )}
          </span>
        </label>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setToDelete(null);
              setDeleteLinkedTx(false);
            }}
            className="rounded border border-outline-variant bg-surface px-3.5 py-1.5 text-sm font-medium text-on-surface hover:bg-surface-low"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleDelete}
            className="rounded bg-error px-3.5 py-1.5 text-sm font-medium text-white hover:bg-error/90 disabled:opacity-60"
          >
            {deleting
              ? 'Deleting...'
              : deleteLinkedTx
                ? 'Delete statement & transactions'
                : 'Delete statement only'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
