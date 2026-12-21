import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Trash2,
  Search,
  ExternalLink,
  ArrowRight,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  Scale,
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatDateUK, formatGBP, cn } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';
import { StatusBadge } from '../components/ui/ConfirmDialog';
import type { UploadedStatement } from '../types';

interface ReconcileResult {
  statement: UploadedStatement;
  summary: {
    count: number;
    sum_pence: number;
    inflow_pence: number;
    outflow_pence: number;
    uncategorized_count: number;
    min_date: string | null;
    max_date: string | null;
    opening_balance_pence: number | null;
    closing_balance_pence: number | null;
    expected_change_pence: number | null;
    calculated_closing_pence: number | null;
    difference_pence: number | null;
    pending_duplicate_count: number;
    pending_duplicate_sum_pence: number;
    all_duplicate_sum_pence: number;
    status: 'unchecked' | 'balanced' | 'mismatch';
  };
  reasons: Array<{ severity: 'error' | 'warning' | 'info'; message: string }>;
  duplicates: Array<{
    id: number;
    date: string;
    description: string;
    amount_pence: number;
    status: string;
  }>;
}

export function Statements({ onDataChange }: { onDataChange?: () => void }) {
  const { notify } = useToast();
  const [rows, setRows] = useState<UploadedStatement[]>([]);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'period' | 'uploaded' | 'filename'>('period');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const [toDelete, setToDelete] = useState<UploadedStatement | null>(null);
  const [deleteLinkedTx, setDeleteLinkedTx] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [reconcileData, setReconcileData] = useState<ReconcileResult | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const load = async (q: string, sb = sortBy, so = sortOrder) => {
    try {
      const qs = new URLSearchParams({ sortBy: sb, sortOrder: so });
      if (q.trim()) qs.set('search', q.trim());
      setRows(await apiRequest<UploadedStatement[]>(`/api/statements?${qs.toString()}`));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load statements.', 'error');
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => load(search, sortBy, sortOrder), 200);
    return () => window.clearTimeout(t);
  }, [search, sortBy, sortOrder]);

  const toggleSort = (col: 'period' | 'uploaded' | 'filename') => {
    if (sortBy === col) {
      setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortOrder('desc');
    }
  };

  const openReconcile = async (s: UploadedStatement) => {
    setReconciling(true);
    setReconcileData(null);
    try {
      const data = await apiRequest<ReconcileResult>(`/api/statements/${s.id}/reconcile`);
      setReconcileData(data);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to reconcile statement.', 'error');
    } finally {
      setReconciling(false);
    }
  };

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
      load(search, sortBy, sortOrder);
      onDataChange?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const sortIcon = (col: 'period' | 'uploaded' | 'filename') => {
    if (sortBy !== col) return <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />;
    return sortOrder === 'desc' ? (
      <ArrowDown className="h-3.5 w-3.5 text-primary" />
    ) : (
      <ArrowUp className="h-3.5 w-3.5 text-primary" />
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
          <label htmlFor="stmt-search" className="sr-only">Search statements</label>
          <input
            id="stmt-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search filename, bank, sort code, account..."
            className="w-full rounded border border-outline-variant bg-surface py-1.5 pr-3 pl-8 text-sm"
          />
        </div>
        <span className="text-xs text-on-surface-variant">
          Sorted by <strong>{sortBy}</strong> ({sortOrder === 'desc' ? 'newest first' : 'oldest first'})
        </span>
      </div>

      <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
              <tr>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('filename')}
                    className="inline-flex items-center gap-1 uppercase hover:text-on-surface"
                  >
                    File {sortIcon('filename')}
                  </button>
                </th>
                <th className="px-3 py-2.5">Format</th>
                <th className="px-3 py-2.5">Bank / Account</th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('period')}
                    className="inline-flex items-center gap-1 uppercase hover:text-on-surface"
                  >
                    Period {sortIcon('period')}
                  </button>
                </th>
                <th className="px-3 py-2.5">Reconciliation</th>
                <th className="px-3 py-2.5">Links</th>
                <th className="px-3 py-2.5 text-right">Imported / Dup</th>
                <th className="w-24 px-3 py-2.5 text-right">Actions</th>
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
                      <button
                        type="button"
                        onClick={() => openReconcile(s)}
                        title="Click to inspect reconciliation details"
                        className="cursor-pointer hover:opacity-80"
                      >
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
                      </button>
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
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => openReconcile(s)}
                        aria-label={`Reconcile statement ${s.filename}`}
                        title="Inspect reconciliation"
                        className="rounded p-1 text-on-surface-variant hover:bg-surface-container hover:text-primary"
                      >
                        <Scale className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteLinkedTx(false);
                          setToDelete(s);
                        }}
                        aria-label={`Delete statement ${s.filename}`}
                        title="Delete statement"
                        className="ml-1 rounded p-1 text-on-surface-variant hover:bg-error-container hover:text-error"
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

      {/* Reconciliation Diagnostics Modal */}
      <Modal
        open={reconciling || Boolean(reconcileData)}
        onClose={() => {
          setReconcileData(null);
          setReconciling(false);
        }}
        title="Statement Reconciliation"
        description={
          reconcileData
            ? `${reconcileData.statement.filename} · ${formatDateUK(reconcileData.statement.period_start)} – ${formatDateUK(reconcileData.statement.period_end)}`
            : 'Loading diagnostics...'
        }
        size="lg"
      >
        {reconciling && !reconcileData ? (
          <div className="py-10 text-center text-sm text-on-surface-variant">
            Analysing statement balances and linked transactions...
          </div>
        ) : reconcileData ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatTile
                label="Opening Balance"
                value={
                  reconcileData.summary.opening_balance_pence !== null
                    ? formatGBP(reconcileData.summary.opening_balance_pence)
                    : 'Not in file'
                }
              />
              <StatTile
                label="Imported Net Movement"
                value={formatGBP(reconcileData.summary.sum_pence)}
              />
              <StatTile
                label="Calculated Closing"
                value={
                  reconcileData.summary.calculated_closing_pence !== null
                    ? formatGBP(reconcileData.summary.calculated_closing_pence)
                    : '—'
                }
              />
              <StatTile
                label="Difference vs Statement"
                value={
                  reconcileData.summary.difference_pence !== null
                    ? formatGBP(reconcileData.summary.difference_pence)
                    : '—'
                }
                tone={
                  reconcileData.summary.status === 'balanced'
                    ? 'success'
                    : reconcileData.summary.status === 'mismatch'
                      ? 'danger'
                      : 'neutral'
                }
              />
            </div>

            {reconcileData.summary.closing_balance_pence !== null && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-surface-low px-3 py-2 text-xs text-on-surface-variant tabular-nums">
                <span>
                  Statement Closing Balance: <strong className="text-on-surface">{formatGBP(reconcileData.summary.closing_balance_pence)}</strong>
                </span>
                <span>
                  Inflows: <strong className="text-secondary">{formatGBP(reconcileData.summary.inflow_pence)}</strong> · Outflows:{' '}
                  <strong className="text-on-surface">{formatGBP(reconcileData.summary.outflow_pence)}</strong> · Linked rows:{' '}
                  <strong className="text-on-surface">{reconcileData.summary.count}</strong>
                </span>
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-semibold tracking-wider text-on-surface-variant uppercase">
                Diagnosis
              </h4>
              {reconcileData.reasons.map((r, i) => (
                <div
                  key={i}
                  className={cn(
                    'flex items-start gap-2 rounded border px-3 py-2 text-xs',
                    r.severity === 'error' && 'border-error/30 bg-error-container text-on-error-container',
                    r.severity === 'warning' && 'border-warning/30 bg-warning-container text-warning',
                    r.severity === 'info' && 'border-outline-variant bg-surface-low text-on-surface'
                  )}
                >
                  {r.severity === 'error' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
                  {r.severity === 'warning' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
                  {r.severity === 'info' && (
                    reconcileData.summary.status === 'balanced'
                      ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-secondary" />
                      : <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <span>{r.message}</span>
                </div>
              ))}
            </div>

            {reconcileData.duplicates.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold tracking-wider text-on-surface-variant uppercase">
                    Quarantined / Detected Duplicates ({reconcileData.duplicates.length})
                  </h4>
                  <Link
                    to="/statements?tab=duplicates"
                    onClick={() => setReconcileData(null)}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Open Duplicates tab →
                  </Link>
                </div>
                <div className="max-h-48 overflow-auto rounded border border-outline-variant">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-outline-variant bg-surface-low font-semibold uppercase text-on-surface-variant">
                      <tr>
                        <th className="px-2 py-1.5">Date</th>
                        <th className="px-2 py-1.5">Description</th>
                        <th className="px-2 py-1.5">Status</th>
                        <th className="px-2 py-1.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant/60">
                      {reconcileData.duplicates.map((d) => (
                        <tr key={d.id}>
                          <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{formatDateUK(d.date)}</td>
                          <td className="px-2 py-1.5">{d.description}</td>
                          <td className="px-2 py-1.5">
                            <StatusBadge label={d.status} variant={d.status === 'pending' ? 'warning' : 'neutral'} />
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right font-medium tabular-nums">
                            {formatGBP(d.amount_pence)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Link
                to={`/transactions?statementId=${reconcileData.statement.id}`}
                onClick={() => setReconcileData(null)}
                className="rounded border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface hover:bg-surface-low"
              >
                View linked transactions
              </Link>
              <button
                type="button"
                onClick={() => setReconcileData(null)}
                className="rounded bg-primary px-4 py-1.5 text-xs font-medium text-white"
              >
                Close
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Delete Statement Modal */}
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

function StatTile({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'success' | 'danger';
}) {
  return (
    <div className="rounded border border-outline-variant bg-surface p-2.5">
      <div className="text-[10px] font-semibold tracking-wider text-on-surface-variant uppercase">
        {label}
      </div>
      <div
        className={cn(
          'mt-1 text-sm font-bold tabular-nums',
          tone === 'success' && 'text-secondary',
          tone === 'danger' && 'text-error',
          tone === 'neutral' && 'text-on-surface'
        )}
      >
        {value}
      </div>
    </div>
  );
}
