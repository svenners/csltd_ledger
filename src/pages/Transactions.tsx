import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Trash2, Search, SplitSquareHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatGBP, formatDateUK, poundsToPence, penceToPoundsInput, cn } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';
import { ConfirmDialog, StatusBadge } from '../components/ui/ConfirmDialog';
import type { Category, Transaction, VatTreatment } from '../types';

interface PaginatedTx {
  data: Transaction[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export function Transactions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { notify } = useToast();

  const [categories, setCategories] = useState<Category[]>([]);
  const [rows, setRows] = useState<Transaction[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 50, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(searchInput);
  const statusFilter = searchParams.get('status') || 'all';
  const page = Number(searchParams.get('page')) || 1;

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState<{ ids: number[]; label: string } | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [splitTx, setSplitTx] = useState<Transaction | null>(null);

  // Debounce search input
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput), 280);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    apiRequest<Category[]>('/api/categories').then(setCategories).catch(() => {});
  }, []);

  const fetchTransactions = async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '50',
        status: statusFilter,
      });
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      const res = await apiRequest<PaginatedTx>(`/api/transactions?${qs.toString()}`, { signal });
      setRows(res.data);
      setPagination(res.pagination);
      setSelected(new Set());
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        notify(err instanceof Error ? err.message : 'Failed to load transactions.', 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchTransactions(controller.signal);
    return () => controller.abort();
  }, [page, statusFilter, debouncedSearch]);

  const handleCategoryChange = async (tx: Transaction, rawCatId: string) => {
    const category_id = rawCatId ? Number(rawCatId) : null;
    try {
      await apiRequest(`/api/transactions/${tx.id}/categorize`, {
        method: 'POST',
        body: JSON.stringify({ category_id, is_reviewed: true }),
      });
      notify('Category updated', 'success');
      fetchTransactions();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleConfirmedDelete = async () => {
    if (!confirmDelete) return;
    try {
      if (confirmDelete.ids.length === 1) {
        await apiRequest(`/api/transactions/${confirmDelete.ids[0]}`, { method: 'DELETE' });
      } else {
        await apiRequest('/api/transactions/bulk-delete', {
          method: 'POST',
          body: JSON.stringify({ ids: confirmDelete.ids }),
        });
      }
      notify(`Deleted ${confirmDelete.ids.length} transaction(s)`, 'success');
      setConfirmDelete(null);
      fetchTransactions();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const toggleAll = () => {
    if (selected.size === rows.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(rows.map((r) => r.id)));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
            <label htmlFor="tx-search" className="sr-only">
              Search transactions
            </label>
            <input
              id="tx-search"
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setSearchParams({ status: statusFilter, page: '1' });
              }}
              placeholder="Search description, ref, notes..."
              className="w-full rounded border border-outline-variant bg-surface py-1.5 pr-3 pl-8 text-sm focus:border-primary focus:outline-none"
            />
          </div>

          <label htmlFor="tx-status" className="sr-only">
            Filter by status
          </label>
          <select
            id="tx-status"
            value={statusFilter}
            onChange={(e) => setSearchParams({ status: e.target.value, page: '1' })}
            className="rounded border border-outline-variant bg-surface px-3 py-1.5 text-sm"
          >
            <option value="all">All transactions</option>
            <option value="uncategorized">Uncategorized</option>
            <option value="categorized">Categorized</option>
            <option value="unreviewed">Unreviewed</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {selected.size > 0 && (
            <button
              type="button"
              onClick={() =>
                setConfirmDelete({
                  ids: Array.from(selected),
                  label: `${selected.size} selected transaction(s)`,
                })
              }
              className="inline-flex items-center gap-1.5 rounded bg-error px-3 py-1.5 text-sm font-medium text-white hover:bg-error/90"
            >
              <Trash2 className="h-4 w-4" />
              Delete ({selected.size})
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-sm font-medium text-white hover:bg-primary-container"
          >
            <Plus className="h-4 w-4" />
            Add transaction
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
              <tr>
                <th className="w-10 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Select all transactions on page"
                    checked={rows.length > 0 && selected.size === rows.length}
                    onChange={toggleAll}
                  />
                </th>
                <th className="px-3 py-2.5">Date</th>
                <th className="px-3 py-2.5">Description</th>
                <th className="px-3 py-2.5">Category / Nominal</th>
                <th className="px-3 py-2.5 text-right">Amount</th>
                <th className="w-24 px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-on-surface-variant">
                    Loading transactions...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-on-surface-variant">
                    No transactions match the current filters.
                  </td>
                </tr>
              ) : (
                rows.map((tx, idx) => (
                  <tr
                    key={tx.id}
                    className={cn(
                      'hover:bg-surface-low/60',
                      idx % 2 === 1 && 'bg-slate-50/60'
                    )}
                  >
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Select ${tx.description}`}
                        checked={selected.has(tx.id)}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(tx.id);
                          else next.delete(tx.id);
                          setSelected(next);
                        }}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-on-surface-variant">
                      {formatDateUK(tx.date)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-on-surface">{tx.description}</div>
                      {tx.splits.length > 0 && (
                        <div className="mt-0.5">
                          <StatusBadge label={`Split (${tx.splits.length} lines)`} variant="neutral" />
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <label htmlFor={`cat-${tx.id}`} className="sr-only">
                        Category for {tx.description}
                      </label>
                      <select
                        id={`cat-${tx.id}`}
                        disabled={tx.splits.length > 0}
                        value={tx.category_id ?? ''}
                        onChange={(e) => handleCategoryChange(tx, e.target.value)}
                        className={cn(
                          'max-w-[240px] rounded border px-2 py-1 text-xs',
                          tx.category_id ? 'border-outline-variant bg-surface' : 'border-warning bg-warning-container/40'
                        )}
                      >
                        <option value="">— Uncategorized —</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} · {c.name} ({c.default_vat}%)
                          </option>
                        ))}
                      </select>
                    </td>
                    <td
                      className={cn(
                        'whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums',
                        tx.amount_pence >= 0 ? 'text-secondary' : 'text-on-surface'
                      )}
                    >
                      {formatGBP(tx.amount_pence)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setSplitTx(tx)}
                        aria-label={`Split transaction ${tx.description}`}
                        title="Split across categories"
                        className="rounded p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                      >
                        <SplitSquareHorizontal className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDelete({
                            ids: [tx.id],
                            label: `"${tx.description}" (${formatGBP(tx.amount_pence)})`,
                          })
                        }
                        aria-label={`Delete transaction ${tx.description}`}
                        title="Delete"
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

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-outline-variant bg-surface-low/50 px-4 py-2.5 text-xs text-on-surface-variant">
          <span>
            Showing {rows.length} of {pagination.total} transactions (page {pagination.page} of{' '}
            {pagination.totalPages})
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setSearchParams({ status: statusFilter, page: String(page - 1) })}
              aria-label="Previous page"
              className="rounded border border-outline-variant bg-surface p-1 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setSearchParams({ status: statusFilter, page: String(page + 1) })}
              aria-label="Next page"
              className="rounded border border-outline-variant bg-surface p-1 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <AddTransactionModal
        open={showAdd}
        categories={categories}
        onClose={() => setShowAdd(false)}
        onCreated={() => {
          setShowAdd(false);
          fetchTransactions();
        }}
      />

      {splitTx && (
        <SplitTransactionModal
          tx={splitTx}
          categories={categories}
          onClose={() => setSplitTx(null)}
          onSaved={() => {
            setSplitTx(null);
            fetchTransactions();
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete transactions?"
        message={`This will permanently delete ${confirmDelete?.label ?? ''}. Any split lines will also be removed.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setConfirmDelete(null)}
        onConfirm={handleConfirmedDelete}
      />
    </div>
  );
}

function AddTransactionModal({
  open,
  categories,
  onClose,
  onCreated,
}: {
  open: boolean;
  categories: Category[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const { notify } = useToast();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPence = poundsToPence(amount);
    if (amountPence === 0) {
      notify('Enter a non-zero amount (use negative for expenses).', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          date,
          description,
          amount_pence: amountPence,
          category_id: categoryId ? Number(categoryId) : null,
        }),
      });
      notify('Transaction added', 'success');
      setDescription('');
      setAmount('');
      setCategoryId('');
      onCreated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create transaction.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add Manual Transaction" size="sm">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="new-tx-date" className="mb-1 block text-xs font-medium">Date</label>
          <input id="new-tx-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label htmlFor="new-tx-desc" className="mb-1 block text-xs font-medium">Description</label>
          <input id="new-tx-desc" type="text" required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. AWS Hosting" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label htmlFor="new-tx-amt" className="mb-1 block text-xs font-medium">Amount (£ — negative for expense)</label>
          <input id="new-tx-amt" type="number" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="-120.00" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums" />
        </div>
        <div>
          <label htmlFor="new-tx-cat" className="mb-1 block text-xs font-medium">Category</label>
          <select id="new-tx-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm">
            <option value="">— Uncategorized —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
            ))}
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded border border-outline-variant px-3 py-1.5 text-sm">Cancel</button>
          <button type="submit" disabled={submitting} className="rounded bg-primary px-3.5 py-1.5 text-sm font-medium text-white disabled:opacity-60">Save</button>
        </div>
      </form>
    </Modal>
  );
}

function SplitTransactionModal({
  tx,
  categories,
  onClose,
  onSaved,
}: {
  tx: Transaction;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { notify } = useToast();
  const [lines, setLines] = useState<Array<{ category_id: number; amount: string; vat_rate: number; vat_treatment: VatTreatment; description: string }>>(
    tx.splits.length > 0
      ? tx.splits.map((s) => ({
          category_id: s.category_id,
          amount: penceToPoundsInput(s.amount_pence),
          vat_rate: s.vat_rate,
          vat_treatment: s.vat_treatment,
          description: s.description ?? '',
        }))
      : [
          {
            category_id: tx.category_id ?? categories[0]?.id ?? 1,
            amount: penceToPoundsInput(tx.amount_pence),
            vat_rate: tx.effective_vat_rate,
            vat_treatment: tx.effective_vat_treatment,
            description: '',
          },
        ]
  );

  const currentSumPence = lines.reduce((s, l) => s + poundsToPence(l.amount), 0);
  const diffPence = tx.amount_pence - currentSumPence;

  const handleSave = async () => {
    if (diffPence !== 0) {
      notify(`Split total must equal ${formatGBP(tx.amount_pence)} (diff: ${formatGBP(diffPence)}).`, 'error');
      return;
    }
    try {
      await apiRequest(`/api/transactions/${tx.id}/categorize`, {
        method: 'POST',
        body: JSON.stringify({
          category_id: lines.length === 1 ? lines[0].category_id : tx.category_id,
          splits:
            lines.length > 1
              ? lines.map((l) => ({
                  category_id: l.category_id,
                  amount_pence: poundsToPence(l.amount),
                  vat_rate: l.vat_rate,
                  vat_treatment: l.vat_treatment,
                  description: l.description,
                }))
              : [],
        }),
      });
      notify('Transaction splits saved', 'success');
      onSaved();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save splits.', 'error');
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Split Transaction"
      description={`${tx.description} · Target total: ${formatGBP(tx.amount_pence)}`}
      size="lg"
    >
      <div className="space-y-2.5">
        {lines.map((line, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 rounded border border-outline-variant p-2.5 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <select
                aria-label={`Split line ${i + 1} category`}
                value={line.category_id}
                onChange={(e) => {
                  const cat = categories.find((c) => c.id === Number(e.target.value));
                  setLines((prev) =>
                    prev.map((l, idx) =>
                      idx === i
                        ? {
                            ...l,
                            category_id: Number(e.target.value),
                            vat_rate: cat?.default_vat ?? l.vat_rate,
                            vat_treatment: cat?.vat_treatment ?? l.vat_treatment,
                          }
                        : l
                    )
                  );
                }}
                className="w-full rounded border border-outline-variant px-2 py-1 text-xs"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <input
                type="number"
                step="0.01"
                aria-label={`Split line ${i + 1} amount`}
                value={line.amount}
                onChange={(e) =>
                  setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, amount: e.target.value } : l)))
                }
                className="w-full rounded border border-outline-variant px-2 py-1 text-xs tabular-nums"
              />
            </div>
            <div className="sm:col-span-3">
              <input
                type="text"
                aria-label={`Split line ${i + 1} note`}
                value={line.description}
                onChange={(e) =>
                  setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, description: e.target.value } : l)))
                }
                placeholder="Note"
                className="w-full rounded border border-outline-variant px-2 py-1 text-xs"
              />
            </div>
            <div className="flex items-center justify-end sm:col-span-1">
              <button
                type="button"
                disabled={lines.length <= 1}
                aria-label={`Remove split line ${i + 1}`}
                onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))}
                className="rounded p-1 text-on-surface-variant hover:text-error disabled:opacity-30"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between text-xs">
        <button
          type="button"
          onClick={() =>
            setLines((prev) => [
              ...prev,
              {
                category_id: categories[0]?.id ?? 1,
                amount: penceToPoundsInput(diffPence),
                vat_rate: categories[0]?.default_vat ?? 20,
                vat_treatment: categories[0]?.vat_treatment ?? 'STANDARD',
                description: '',
              },
            ])
          }
          className="font-medium text-primary hover:underline"
        >
          + Add split line
        </button>
        <span className={cn('font-semibold tabular-nums', diffPence === 0 ? 'text-secondary' : 'text-error')}>
          Remaining: {formatGBP(diffPence)}
        </span>
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded border border-outline-variant px-3 py-1.5 text-sm">Cancel</button>
        <button type="button" onClick={handleSave} className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white">Save splits</button>
      </div>
    </Modal>
  );
}
