import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { AlertTriangle, ArrowRight, RefreshCw } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatGBP, cn } from '../utils/format';
import type { BankBalance } from '../types';

interface StatsData {
  period: { startDate: string; endDate: string };
  totalIncomeNetPence: number;
  totalExpenseNetPence: number;
  netProfitPence: number;
  netVatDuePence: number;
  totalTransactions: number;
  uncategorizedCount: number;
  unreviewedCount: number;
  pendingDuplicates: number;
  unpaidInvoicesPence: number;
  overdueInvoicesCount: number;
  monthlyCashflow: Array<{ month: string; inflow_pence: number; outflow_pence: number }>;
}

function getCurrentYearOptions() {
  const y = new Date().getFullYear();
  return [
    { label: `Calendar ${y}`, startDate: `${y}-01-01`, endDate: `${y}-12-31` },
    { label: `UK Tax ${y - 1}/${String(y).slice(2)}`, startDate: `${y - 1}-04-06`, endDate: `${y}-04-05` },
    { label: `UK Tax ${y}/${String(y + 1).slice(2)}`, startDate: `${y}-04-06`, endDate: `${y + 1}-04-05` },
    { label: `Calendar ${y - 1}`, startDate: `${y - 1}-01-01`, endDate: `${y - 1}-12-31` },
  ];
}

export function Dashboard() {
  const periods = getCurrentYearOptions();
  const [periodIdx, setPeriodIdx] = useState(0);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [balances, setBalances] = useState<BankBalance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const period = periods[periodIdx];

  const load = async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const [s, b] = await Promise.all([
        apiRequest<StatsData>(
          `/api/stats?startDate=${period.startDate}&endDate=${period.endDate}`,
          { signal }
        ),
        apiRequest<BankBalance[]>('/api/bank-balances', { signal }),
      ]);
      setStats(s);
      setBalances(b);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [period.startDate, period.endDate]);

  const chartData = (stats?.monthlyCashflow ?? []).map((m) => ({
    month: m.month,
    Inflow: Number((m.inflow_pence / 100).toFixed(2)),
    Outflow: Number((m.outflow_pence / 100).toFixed(2)),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-on-surface">Financial Overview</h2>
          <p className="text-xs text-on-surface-variant">
            {period.startDate} to {period.endDate} · Includes transaction splits and net refunds
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="dash-period" className="sr-only">
            Reporting period
          </label>
          <select
            id="dash-period"
            value={periodIdx}
            onChange={(e) => setPeriodIdx(Number(e.target.value))}
            className="rounded border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface"
          >
            {periods.map((p, i) => (
              <option key={p.label} value={i}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => load()}
            aria-label="Refresh dashboard"
            className="rounded border border-outline-variant bg-surface p-1.5 text-on-surface-variant hover:bg-surface-low"
          >
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded border border-error/30 bg-error-container px-4 py-3 text-sm text-on-error-container">
          {error}
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Net Income (ex VAT)"
          value={stats ? formatGBP(stats.totalIncomeNetPence) : '—'}
          accent="secondary"
        />
        <KpiCard
          label="Net Expenses (ex VAT)"
          value={stats ? formatGBP(stats.totalExpenseNetPence) : '—'}
          accent="neutral"
        />
        <KpiCard
          label="Net Profit"
          value={stats ? formatGBP(stats.netProfitPence) : '—'}
          accent={stats && stats.netProfitPence >= 0 ? 'secondary' : 'danger'}
        />
        <KpiCard
          label="Estimated VAT Due (Box 5)"
          value={stats ? formatGBP(stats.netVatDuePence) : '—'}
          accent="primary"
        />
      </div>

      {/* Action alerts */}
      {stats && (stats.uncategorizedCount > 0 || stats.pendingDuplicates > 0 || stats.overdueInvoicesCount > 0) && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {stats.uncategorizedCount > 0 && (
            <Link
              to="/transactions?status=uncategorized"
              className="flex items-center justify-between rounded-lg border border-warning/30 bg-warning-container px-4 py-3 text-sm text-warning hover:opacity-90"
            >
              <span className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />
                {stats.uncategorizedCount} uncategorized transactions
              </span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
          {stats.pendingDuplicates > 0 && (
            <Link
              to="/duplicates"
              className="flex items-center justify-between rounded-lg border border-outline-variant bg-surface px-4 py-3 text-sm text-on-surface hover:bg-surface-low"
            >
              <span className="font-medium">{stats.pendingDuplicates} potential duplicates to review</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
          {stats.overdueInvoicesCount > 0 && (
            <Link
              to="/invoices"
              className="flex items-center justify-between rounded-lg border border-error/30 bg-error-container px-4 py-3 text-sm text-on-error-container hover:opacity-90"
            >
              <span className="font-medium">{stats.overdueInvoicesCount} overdue invoices</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      )}

      {/* Cashflow Chart + Bank Balances */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-lg border border-outline-variant bg-surface p-4 lg:col-span-2">
          <h3 className="mb-3 text-sm font-semibold text-on-surface">Monthly Cashflow (Gross GBP)</h3>
          {chartData.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-on-surface-variant">
              No transactions in this period yet.{' '}
              <Link to="/import" className="ml-1 font-medium text-primary underline">
                Import a statement
              </Link>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#44474c' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#44474c' }} />
                  <Tooltip formatter={(v) => `£${Number(v).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`} />
                  <Bar dataKey="Inflow" fill="#316948" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="Outflow" fill="#041627" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-outline-variant bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-on-surface">Bank Balances</h3>
            <Link to="/settings" className="text-xs font-medium text-primary hover:underline">
              Configure
            </Link>
          </div>
          {balances.length === 0 ? (
            <p className="text-xs text-on-surface-variant">
              No bank accounts configured yet. Add opening balances in Settings.
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant/60">
              {balances.map((acc) => (
                <li key={acc.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <div className="font-medium text-on-surface">{acc.name}</div>
                    <div className="font-mono text-xs text-on-surface-variant">
                      {acc.sort_code} · {acc.account_number}
                    </div>
                  </div>
                  <div className="text-right font-semibold tabular-nums text-on-surface">
                    {formatGBP(acc.current_balance_pence)}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 border-t border-outline-variant/60 pt-3">
            <div className="flex items-center justify-between text-xs text-on-surface-variant">
              <span>Unpaid invoices</span>
              <span className="font-semibold tabular-nums text-on-surface">
                {stats ? formatGBP(stats.unpaidInvoicesPence) : '—'}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs text-on-surface-variant">
              <span>Transactions in period</span>
              <span className="font-semibold tabular-nums text-on-surface">
                {stats?.totalTransactions ?? '—'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: 'primary' | 'secondary' | 'danger' | 'neutral';
}) {
  return (
    <div className="rounded-lg border border-outline-variant bg-surface p-4">
      <div className="text-xs font-semibold tracking-wider text-on-surface-variant uppercase">
        {label}
      </div>
      <div
        className={cn(
          'mt-2 text-2xl font-bold tabular-nums',
          accent === 'secondary' && 'text-secondary',
          accent === 'danger' && 'text-error',
          accent === 'primary' && 'text-primary',
          accent === 'neutral' && 'text-on-surface'
        )}
      >
        {value}
      </div>
    </div>
  );
}
