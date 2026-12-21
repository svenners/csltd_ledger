import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Trash2,
  Search,
  SplitSquareHorizontal,
  ChevronLeft,
  ChevronRight,
  Landmark,
  Calendar,
  Clock,
  FileText,
  MessageSquareText,
  Tags,
  ExternalLink,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatGBP, formatDateUK, poundsToPence, penceToPoundsInput, cn } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';
import { ConfirmDialog, StatusBadge } from '../components/ui/ConfirmDialog';
import { CategorySelect } from '../components/ui/CategorySelect';
import type { Category, Transaction, VatTreatment } from '../types';

interface PaginatedTx {
  data: Transaction[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

interface FilterOptions {
  accounts: Array<{ value: string; label: string; bank_name: string; sort_code: string; account_number: string }>;
  years: string[];
  statements: Array<{ id: number; filename: string; period_start: string | null; period_end: string | null }>;
}

const MONTHS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

export function Transactions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { notify } = useToast();

  const [categories, setCategories] = useState<Category[]>([]);
  const [filterOptions, setFilterOptions] = useState<FilterOptions>({
    accounts: [],
    years: [],
    statements: [],
  });
  const [rows, setRows] = useState<Transaction[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 50, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(searchInput);
  const [bankSearchInput, setBankSearchInput] = useState(searchParams.get('bankSearch') || '');
  const [debouncedBankSearch, setDebouncedBankSearch] = useState(bankSearchInput);

  const statusFilter = searchParams.get('status') || 'all';
  const accountFilter = searchParams.get('account') || 'all';
  const categoryFilter = searchParams.get('categoryId') || 'all';
  const yearFilter = searchParams.get('year') || 'all';
  const monthFilter = searchParams.get('month') || 'all';
  const statementFilter = searchParams.get('statementId') || 'all';
  const page = Number(searchParams.get('page')) || 1;

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState<{ ids: number[]; label: string } | null>(null);
  const [confirmClearFiltered, setConfirmClearFiltered] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [splitTx, setSplitTx] = useState<Transaction | null>(null);
  const [editTx, setEditTx] = useState<Transaction | null>(null);

  const updateParams = (updates: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (!v || v === 'all') next.delete(k);
      else next.set(k, v);
    }
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchInput), 280);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedBankSearch(bankSearchInput), 280);
    return () => window.clearTimeout(t);
  }, [bankSearchInput]);

  const loadMetadata = () => {
    apiRequest<Category[]>('/api/categories').then(setCategories).catch(() => {});
    apiRequest<FilterOptions>('/api/transactions/filter-options').then(setFilterOptions).catch(() => {});
  };

  useEffect(() => {
    loadMetadata();
  }, []);

  const buildActiveFilterObj = () => {
    const obj: Record<string, string> = {};
    if (debouncedSearch.trim()) obj.search = debouncedSearch.trim();
    if (debouncedBankSearch.trim()) obj.bankSearch = debouncedBankSearch.trim();
    if (statusFilter && statusFilter !== 'all') obj.status = statusFilter;
    if (accountFilter && accountFilter !== 'all') obj.account = accountFilter;
    if (categoryFilter && categoryFilter !== 'all') obj.categoryId = categoryFilter;
    if (yearFilter && yearFilter !== 'all') obj.year = yearFilter;
    if (monthFilter && monthFilter !== 'all') obj.month = monthFilter;
    if (statementFilter && statementFilter !== 'all') obj.statementId = statementFilter;
    return obj;
  };

  const fetchTransactions = async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '50',
        ...buildActiveFilterObj(),
      });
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
  }, [page, statusFilter, accountFilter, categoryFilter, yearFilter, monthFilter, statementFilter, debouncedSearch, debouncedBankSearch]);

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
      loadMetadata();
      fetchTransactions();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleClearFiltered = async () => {
    try {
      const filters = buildActiveFilterObj();
      const res = await apiRequest<{ deleted: number }>('/api/transactions/filter-delete', {
        method: 'POST',
        body: JSON.stringify(filters),
      });
      notify(`Deleted ${res.deleted} filtered transaction(s)`, 'success');
      setConfirmClearFiltered(false);
      loadMetadata();
      fetchTransactions();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to clear filtered transactions.', 'error');
    }
  };

  const toggleAll = () => {
    if (selected.size === rows.length) setSelected(new Set());
    else setSelected(new Set(rows.map((r) => r.id)));
  };

  const activeToggleValue =
    statusFilter === 'pending' || statusFilter === 'unreviewed'
      ? 'pending'
      : statusFilter === 'reviewed'
        ? 'reviewed'
        : 'all';

  return (
    <div className="space-y-4">
      {/* Filter Card matching requested layout */}
      <div className="space-y-3 rounded-lg border border-outline-variant bg-surface p-3.5">
        {/* Row 1: searches + clear filtered + status toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
              <label htmlFor="tx-search" className="sr-only">Search description or payee</label>
              <input
                id="tx-search"
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  updateParams({ search: e.target.value, page: '1' });
                }}
                placeholder="Search description or payee..."
                className="w-full rounded border border-outline-variant bg-surface py-1.5 pr-3 pl-8 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div className="relative min-w-[190px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
              <label htmlFor="tx-bank-search" className="sr-only">Search sort code or account</label>
              <input
                id="tx-bank-search"
                type="search"
                value={bankSearchInput}
                onChange={(e) => {
                  setBankSearchInput(e.target.value);
                  updateParams({ bankSearch: e.target.value, page: '1' });
                }}
                placeholder="Search sort code / account..."
                className="w-full rounded border border-outline-variant bg-surface py-1.5 pr-3 pl-8 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={pagination.total === 0}
              onClick={() => setConfirmClearFiltered(true)}
              className="inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase hover:bg-error-container hover:text-error disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear filtered
            </button>

            <div className="inline-flex rounded border border-outline-variant bg-surface-low p-0.5" role="group" aria-label="Review status filter">
              {([
                { id: 'all', label: 'ALL' },
                { id: 'pending', label: 'PENDING' },
                { id: 'reviewed', label: 'REVIEWED' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateParams({ status: opt.id, page: '1' })}
                  className={cn(
                    'rounded px-3 py-1 text-[11px] font-semibold tracking-wider uppercase transition-colors',
                    activeToggleValue === opt.id
                      ? 'bg-surface text-on-surface shadow-xs'
                      : 'text-on-surface-variant hover:text-on-surface'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <hr className="border-outline-variant/60" />

        {/* Row 2: Account, Year, Month, Statement dropdowns + action buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Account */}
            <label className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface px-2.5 py-1.5 text-xs">
              <Landmark className="h-3.5 w-3.5 text-on-surface-variant" />
              <span className="font-semibold tracking-wider text-on-surface-variant uppercase text-[10px]">Account:</span>
              <select
                aria-label="Filter by bank account"
                value={accountFilter}
                onChange={(e) => updateParams({ account: e.target.value, page: '1' })}
                className="bg-transparent font-medium text-on-surface focus:outline-none"
              >
                <option value="all">All Accounts</option>
                {filterOptions.accounts.map((a) => (
                  <option key={a.value} value={a.value}>{a.label}</option>
                ))}
                <option value="none">No Bank Account</option>
              </select>
            </label>

            {/* Category */}
            <div className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface px-2.5 py-1 text-xs">
              <Tags className="h-3.5 w-3.5 text-on-surface-variant" />
              <span className="font-semibold tracking-wider text-on-surface-variant uppercase text-[10px]">Category:</span>
              <CategorySelect
                ariaLabel="Filter by category"
                categories={categories}
                value={categoryFilter}
                onChange={(val) => updateParams({ categoryId: val, page: '1' })}
                allowEmpty={false}
                extraOptions={[
                  { value: 'all', label: 'All Categories' },
                  { value: 'none', label: 'Uncategorized' },
                ]}
                compact
                className="max-w-[200px] border-0 bg-transparent px-1 py-0.5 font-medium hover:bg-transparent focus:ring-0"
              />
            </div>

            {/* Year */}
            <label className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface px-2.5 py-1.5 text-xs">
              <Calendar className="h-3.5 w-3.5 text-on-surface-variant" />
              <span className="font-semibold tracking-wider text-on-surface-variant uppercase text-[10px]">Year:</span>
              <select
                aria-label="Filter by year"
                value={yearFilter}
                onChange={(e) => updateParams({ year: e.target.value, page: '1' })}
                className="bg-transparent font-medium text-on-surface focus:outline-none"
              >
                <option value="all">All Years</option>
                {filterOptions.years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </label>

            {/* Month */}
            <label className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface px-2.5 py-1.5 text-xs">
              <Clock className="h-3.5 w-3.5 text-on-surface-variant" />
              <span className="font-semibold tracking-wider text-on-surface-variant uppercase text-[10px]">Month:</span>
              <select
                aria-label="Filter by month"
                value={monthFilter}
                onChange={(e) => updateParams({ month: e.target.value, page: '1' })}
                className="bg-transparent font-medium text-on-surface focus:outline-none"
              >
                <option value="all">All Months</option>
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </label>

            {/* Statement */}
            <label className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface px-2.5 py-1.5 text-xs">
              <FileText className="h-3.5 w-3.5 text-on-surface-variant" />
              <span className="font-semibold tracking-wider text-on-surface-variant uppercase text-[10px]">Statement:</span>
              <select
                aria-label="Filter by statement"
                value={statementFilter}
                onChange={(e) => updateParams({ statementId: e.target.value, page: '1' })}
                className="max-w-[200px] bg-transparent font-medium text-on-surface focus:outline-none"
              >
                <option value="all">All Statements</option>
                {filterOptions.statements.map((s) => (
                  <option key={s.id} value={String(s.id)}>{s.filename}</option>
                ))}
                <option value="none">Manual / Unlinked</option>
              </select>
            </label>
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
                className="inline-flex items-center gap-1.5 rounded bg-error px-3 py-1.5 text-xs font-medium text-white hover:bg-error/90"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete ({selected.size})
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-xs font-medium text-white hover:bg-primary-container"
            >
              <Plus className="h-3.5 w-3.5" />
              Add transaction
            </button>
          </div>
        </div>
      </div>

      {/* Ledger table */}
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
                <th className="px-3 py-2.5">Bank Account</th>
                <th className="px-3 py-2.5">Category / Nominal</th>
                <th className="px-3 py-2.5 text-right">Amount</th>
                <th className="w-32 px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-on-surface-variant">
                    Loading transactions...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-on-surface-variant">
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
                      <div className="font-medium text-on-surface">
                        {tx.description}
                        {tx.reference && !tx.description.toLowerCase().includes(tx.reference.toLowerCase())
                          ? ` ${tx.reference}`
                          : ''}
                      </div>
                      {tx.statement_id && tx.statement_filename && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-variant">
                          <button
                            type="button"
                            onClick={() => updateParams({ statementId: String(tx.statement_id), page: '1' })}
                            title={`Filter transactions from ${tx.statement_filename}`}
                            className="inline-flex items-center gap-1 rounded bg-surface-low px-1.5 py-0.5 text-[11px] text-on-surface-variant hover:bg-outline-variant/40 hover:text-primary"
                          >
                            <FileText className="h-3 w-3 shrink-0" />
                            <span className="max-w-[260px] truncate">{tx.statement_filename}</span>
                          </button>
                          {tx.statement_drive_file_url && (
                            <a
                              href={tx.statement_drive_file_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open source file in Google Drive"
                              aria-label={`Open ${tx.statement_filename} in Google Drive`}
                              className="inline-flex items-center text-primary hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      )}
                      {tx.notes && (
                        <div className="mt-0.5 flex items-start gap-1 text-xs text-on-surface-variant">
                          <MessageSquareText className="mt-0.5 h-3 w-3 shrink-0 text-primary/70" />
                          <span>{tx.notes}</span>
                        </div>
                      )}
                      {tx.splits.length > 0 && (
                        <div className="mt-0.5">
                          <StatusBadge label={`Split (${tx.splits.length} lines)`} variant="neutral" />
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">
                      {tx.bank_name || tx.sort_code || tx.account_number ? (
                        <div>
                          <div className="font-medium text-on-surface">{tx.bank_name || 'Bank Account'}</div>
                          <div className="font-mono text-[11px] text-on-surface-variant">
                            {[tx.sort_code, tx.account_number].filter(Boolean).join(' · ') || '—'}
                          </div>
                        </div>
                      ) : (
                        <span className="text-on-surface-variant">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <CategorySelect
                        id={`cat-${tx.id}`}
                        ariaLabel={`Category for ${tx.description}`}
                        categories={categories}
                        disabled={tx.splits.length > 0}
                        value={tx.category_id ?? ''}
                        onChange={(val) => handleCategoryChange(tx, val)}
                        showVat
                        compact
                        highlightEmpty
                        className="w-[220px] max-w-[230px]"
                      />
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
                        onClick={() => setEditTx(tx)}
                        aria-label={`Add note or edit details for ${tx.description}`}
                        title={tx.notes ? 'Edit note / details' : 'Add note / edit details'}
                        className={cn(
                          'rounded p-1 hover:bg-surface-container hover:text-on-surface',
                          tx.notes ? 'text-primary' : 'text-on-surface-variant'
                        )}
                      >
                        <MessageSquareText className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSplitTx(tx)}
                        aria-label={`Split transaction ${tx.description}`}
                        title="Split across categories"
                        className="ml-1 rounded p-1 text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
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
              onClick={() => updateParams({ page: String(page - 1) })}
              aria-label="Previous page"
              className="rounded border border-outline-variant bg-surface p-1 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => updateParams({ page: String(page + 1) })}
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
          loadMetadata();
          fetchTransactions();
        }}
      />

      {editTx && (
        <TransactionDetailsModal
          tx={editTx}
          onClose={() => setEditTx(null)}
          onSaved={() => {
            setEditTx(null);
            loadMetadata();
            fetchTransactions();
          }}
        />
      )}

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

      <ConfirmDialog
        open={confirmClearFiltered}
        title="Clear all filtered transactions?"
        message={`This will permanently delete all ${pagination.total} transaction(s) matching the current filters. This cannot be undone.`}
        confirmLabel={`Delete ${pagination.total}`}
        danger
        onCancel={() => setConfirmClearFiltered(false)}
        onConfirm={handleClearFiltered}
      />
    </div>
  );
}

function TransactionDetailsModal({
  tx,
  onClose,
  onSaved,
}: {
  tx: Transaction;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { notify } = useToast();
  const [notes, setNotes] = useState(tx.notes ?? '');
  const [reference, setReference] = useState(tx.reference ?? '');
  const [bankName, setBankName] = useState(tx.bank_name ?? '');
  const [sortCode, setSortCode] = useState(tx.sort_code ?? '');
  const [accountNumber, setAccountNumber] = useState(tx.account_number ?? '');
  const [isReviewed, setIsReviewed] = useState(tx.is_reviewed === 1);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest(`/api/transactions/${tx.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          notes,
          reference,
          bank_name: bankName,
          sort_code: sortCode,
          account_number: accountNumber,
          is_reviewed: isReviewed,
        }),
      });
      notify('Transaction details saved', 'success');
      onSaved();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save note.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Transaction Note & Details"
      description={`${formatDateUK(tx.date)} · ${tx.description} (${formatGBP(tx.amount_pence)})`}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {tx.statement_filename && (
          <div className="flex items-center justify-between gap-2 rounded border border-outline-variant bg-surface-low/60 px-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-1.5 text-on-surface-variant">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              <span className="shrink-0 font-medium text-on-surface">Source file:</span>
              <span className="truncate font-mono text-[11px]">{tx.statement_filename}</span>
            </div>
            {tx.statement_drive_file_url && (
              <a
                href={tx.statement_drive_file_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
              >
                Drive <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}
        <div>
          <label htmlFor="tx-edit-notes" className="mb-1 block text-xs font-medium">
            Explanatory Note
          </label>
          <textarea
            id="tx-edit-notes"
            rows={4}
            maxLength={1000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Add context for your accountant or future review (e.g. invoice paid, reason for expense, client project)..."
            className="w-full rounded border border-outline-variant px-3 py-2 text-sm focus:border-primary focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="tx-edit-ref" className="mb-1 block text-xs font-medium">Reference</label>
          <input
            id="tx-edit-ref"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="Optional reference"
            className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="tx-edit-bank" className="mb-1 block text-xs font-medium">Bank Name</label>
            <input
              id="tx-edit-bank"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Barclays Business"
              className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="tx-edit-sort" className="mb-1 block text-xs font-medium">Sort Code</label>
            <input
              id="tx-edit-sort"
              value={sortCode}
              onChange={(e) => setSortCode(e.target.value)}
              placeholder="20-00-00"
              className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm font-mono"
            />
          </div>
          <div>
            <label htmlFor="tx-edit-acc" className="mb-1 block text-xs font-medium">Account Number</label>
            <input
              id="tx-edit-acc"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="12345678"
              className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm font-mono"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-on-surface">
          <input
            type="checkbox"
            checked={isReviewed}
            onChange={(e) => setIsReviewed(e.target.checked)}
          />
          Mark as reviewed
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded border border-outline-variant px-3 py-1.5 text-sm">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60">
            {saving ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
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
  const [bankName, setBankName] = useState('');
  const [sortCode, setSortCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [notes, setNotes] = useState('');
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
          bank_name: bankName.trim() || null,
          sort_code: sortCode.trim() || null,
          account_number: accountNumber.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      notify('Transaction added', 'success');
      setDescription('');
      setAmount('');
      setCategoryId('');
      setNotes('');
      onCreated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create transaction.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add Manual Transaction" size="md">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="new-tx-date" className="mb-1 block text-xs font-medium">Date</label>
            <input id="new-tx-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="new-tx-amt" className="mb-1 block text-xs font-medium">Amount (£ — negative for expense)</label>
            <input id="new-tx-amt" type="number" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="-120.00" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums" />
          </div>
        </div>
        <div>
          <label htmlFor="new-tx-desc" className="mb-1 block text-xs font-medium">Description</label>
          <input id="new-tx-desc" type="text" required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. AWS Hosting" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label htmlFor="new-tx-cat" className="mb-1 block text-xs font-medium">Category</label>
          <CategorySelect
            id="new-tx-cat"
            categories={categories}
            value={categoryId}
            onChange={(val) => setCategoryId(val)}
            showVat
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="new-tx-bank" className="mb-1 block text-xs font-medium">Bank Name</label>
            <input id="new-tx-bank" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Optional" className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="new-tx-sort" className="mb-1 block text-xs font-medium">Sort Code</label>
            <input id="new-tx-sort" value={sortCode} onChange={(e) => setSortCode(e.target.value)} placeholder="20-00-00" className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="new-tx-acc" className="mb-1 block text-xs font-medium">Account Number</label>
            <input id="new-tx-acc" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} placeholder="12345678" className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm font-mono" />
          </div>
        </div>
        <div>
          <label htmlFor="new-tx-notes" className="mb-1 block text-xs font-medium">Explanatory Note (optional)</label>
          <textarea id="new-tx-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional context or explanation..." className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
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
              <CategorySelect
                ariaLabel={`Split line ${i + 1} category`}
                categories={categories}
                value={line.category_id}
                onChange={(val) => {
                  const cat = categories.find((c) => c.id === Number(val));
                  setLines((prev) =>
                    prev.map((l, idx) =>
                      idx === i
                        ? {
                            ...l,
                            category_id: Number(val),
                            vat_rate: cat?.default_vat ?? l.vat_rate,
                            vat_treatment: cat?.vat_treatment ?? l.vat_treatment,
                          }
                        : l
                    )
                  );
                }}
                allowEmpty={false}
                showVat
                compact
                className="w-full"
              />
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
