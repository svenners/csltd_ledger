import React, { useEffect, useState } from 'react';
import { Download, Printer, Plus, Trash2, FileText, ExternalLink } from 'lucide-react';
import { apiRequest, withBase } from '../utils/api';
import {
  formatGBP,
  formatGBPWhole,
  formatDateUK,
  formatFileSize,
  poundsToPence,
  downloadCsv,
  cn,
} from '../utils/format';
import { getFiscalYearOptions } from '../utils/fiscalYear';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';
import { ConfirmDialog, StatusBadge } from '../components/ui/ConfirmDialog';
import type { VatPayment, VatReport } from '../types';

interface PnlData {
  income: Array<{ category_id: number; code: string; name: string; net_pence: number; vat_pence: number; tx_count: number }>;
  expenses: Array<{ category_id: number; code: string; name: string; net_pence: number; vat_pence: number; tx_count: number }>;
  totalIncomeNetPence: number;
  totalExpenseNetPence: number;
  netProfitPence: number;
  uncategorizedCount: number;
}

interface BoxLine {
  transaction_id: number;
  split_id: number | null;
  date: string;
  description: string;
  category_code: string;
  category_name: string;
  vat_treatment: string;
  net_pence: number;
  vat_pence: number;
  gross_pence: number;
}

function getQuarterPreset(fyStartMonth = 4, fyStartDay = 6) {
  const y = new Date().getFullYear();
  const fyPresets = getFiscalYearOptions(fyStartMonth, fyStartDay)
    .filter((o) => o.label.startsWith('FY '))
    .map((o) => ({ label: `Statutory ${o.label}`, start: o.startDate, end: o.endDate }));
  return [
    { label: `Q1 ${y} (Jan–Mar)`, start: `${y}-01-01`, end: `${y}-03-31` },
    { label: `Q2 ${y} (Apr–Jun)`, start: `${y}-04-01`, end: `${y}-06-30` },
    { label: `Q3 ${y} (Jul–Sep)`, start: `${y}-07-01`, end: `${y}-09-30` },
    { label: `Q4 ${y} (Oct–Dec)`, start: `${y}-10-01`, end: `${y}-12-31` },
    ...fyPresets,
    { label: `Calendar Year ${y}`, start: `${y}-01-01`, end: `${y}-12-31` },
  ];
}

export function Reports() {
  const { notify } = useToast();
  const [fyConfig, setFyConfig] = useState({ month: 4, day: 6 });
  const presets = getQuarterPreset(fyConfig.month, fyConfig.day);
  const [tab, setTab] = useState<'vat' | 'pnl'>('vat');
  const [startDate, setStartDate] = useState(presets[0].start);
  const [endDate, setEndDate] = useState(presets[0].end);

  useEffect(() => {
    apiRequest<Record<string, string>>('/api/settings')
      .then((s) => {
        setFyConfig({
          month: Number(s.financial_year_start_month) || 4,
          day: Number(s.financial_year_start_day) || 6,
        });
      })
      .catch(() => {});
  }, []);

  const [vat, setVat] = useState<VatReport | null>(null);
  const [pnl, setPnl] = useState<PnlData | null>(null);
  const [drillBox, setDrillBox] = useState<{ box: number; lines: BoxLine[] } | null>(null);
  const [showPayModal, setShowPayModal] = useState(false);
  const [viewReceipt, setViewReceipt] = useState<VatPayment | null>(null);
  const [deletePay, setDeletePay] = useState<VatPayment | null>(null);

  const load = async (signal?: AbortSignal) => {
    try {
      const [v, p] = await Promise.all([
        apiRequest<VatReport>(`/api/reports/vat?startDate=${startDate}&endDate=${endDate}`, { signal }),
        apiRequest<PnlData>(`/api/reports/pnl?startDate=${startDate}&endDate=${endDate}`, { signal }),
      ]);
      setVat(v);
      setPnl(p);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        notify(err instanceof Error ? err.message : 'Failed to load reports.', 'error');
      }
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [startDate, endDate]);

  const openDrillDown = async (box: number) => {
    try {
      const lines = await apiRequest<BoxLine[]>(
        `/api/reports/vat-box-lines?startDate=${startDate}&endDate=${endDate}&box=${box}`
      );
      setDrillBox({ box, lines });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load box breakdown.', 'error');
    }
  };

  const handleExportCsv = () => {
    if (!vat) return;
    downloadCsv(
      `vat-return-${startDate}-to-${endDate}.csv`,
      ['Box', 'Description', 'Exact GBP', 'HMRC Return GBP'],
      [
        ['Box 1', 'VAT due on sales and other outputs', (vat.box1 / 100).toFixed(2), (vat.box1 / 100).toFixed(2)],
        ['Box 2', 'VAT due on acquisitions', (vat.box2 / 100).toFixed(2), (vat.box2 / 100).toFixed(2)],
        ['Box 3', 'Total VAT due', (vat.box3 / 100).toFixed(2), (vat.box3 / 100).toFixed(2)],
        ['Box 4', 'VAT reclaimed on purchases', (vat.box4 / 100).toFixed(2), (vat.box4 / 100).toFixed(2)],
        ['Box 5', 'Net VAT to pay or reclaim', (vat.box5 / 100).toFixed(2), (vat.box5 / 100).toFixed(2)],
        ['Box 6', 'Total value of sales ex VAT', (vat.box6 / 100).toFixed(2), String(Math.trunc(vat.box6 / 100))],
        ['Box 7', 'Total value of purchases ex VAT (incl. zero/exempt)', (vat.box7 / 100).toFixed(2), String(Math.trunc(vat.box7 / 100))],
        ['Box 8', 'Total supplies of goods to NI/EU ex VAT', (vat.box8 / 100).toFixed(2), String(Math.trunc(vat.box8 / 100))],
        ['Box 9', 'Total acquisitions of goods from NI/EU ex VAT', (vat.box9 / 100).toFixed(2), String(Math.trunc(vat.box9 / 100))],
      ]
    );
    notify('CSV exported (formula-safe)', 'success');
  };

  const handleDeletePayment = async () => {
    if (!deletePay) return;
    try {
      await apiRequest(`/api/vat-payments/${deletePay.id}`, { method: 'DELETE' });
      notify('VAT payment deleted', 'success');
      setDeletePay(null);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-outline-variant bg-surface p-0.5">
            <button
              type="button"
              onClick={() => setTab('vat')}
              className={cn('rounded px-3 py-1 text-sm font-medium', tab === 'vat' ? 'bg-primary text-white' : 'text-on-surface-variant')}
            >
              VAT Return (Boxes 1–9)
            </button>
            <button
              type="button"
              onClick={() => setTab('pnl')}
              className={cn('rounded px-3 py-1 text-sm font-medium', tab === 'pnl' ? 'bg-primary text-white' : 'text-on-surface-variant')}
            >
              Profit &amp; Loss
            </button>
          </div>

          <select
            aria-label="Quarter preset"
            onChange={(e) => {
              const p = presets[Number(e.target.value)];
              if (p) {
                setStartDate(p.start);
                setEndDate(p.end);
              }
            }}
            className="rounded border border-outline-variant bg-surface px-2.5 py-1.5 text-sm"
          >
            {presets.map((p, i) => (
              <option key={p.label} value={i}>{p.label}</option>
            ))}
          </select>

          <input type="date" aria-label="Start date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rounded border border-outline-variant bg-surface px-2.5 py-1.5 text-sm" />
          <input type="date" aria-label="End date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rounded border border-outline-variant bg-surface px-2.5 py-1.5 text-sm" />
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={handleExportCsv} className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface px-3 py-1.5 text-sm hover:bg-surface-low">
            <Download className="h-4 w-4" /> CSV
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded border border-outline-variant bg-surface px-3 py-1.5 text-sm hover:bg-surface-low">
            <Printer className="h-4 w-4" /> Print
          </button>
        </div>
      </div>

      {tab === 'vat' && vat && (
        <div className="print-container space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface p-4">
            <div>
              <h2 className="text-base font-semibold text-on-surface">
                HMRC VAT Return Summary ({formatDateUK(vat.periodStart)} – {formatDateUK(vat.periodEnd)})
              </h2>
              <p className="mt-0.5 text-xs text-on-surface-variant">
                Basis: <strong>{vat.accountingBasis}</strong> · Statutory filing due date:{' '}
                <strong>{formatDateUK(vat.filingDueDate)}</strong> (1 calendar month + 7 days)
              </p>
            </div>
            <div className="flex items-center gap-2">
              {vat.uncategorizedCount > 0 && (
                <StatusBadge label={`${vat.uncategorizedCount} uncategorized excluded`} variant="warning" />
              )}
              <a
                href="https://mytaxdigital.co.uk/"
                target="_blank"
                rel="noopener noreferrer"
                className="no-print inline-flex items-center gap-1.5 rounded border border-primary/30 bg-surface px-3 py-1.5 text-xs font-medium text-primary hover:bg-surface-low"
              >
                File via MyTaxDigital <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => setShowPayModal(true)}
                className="no-print inline-flex items-center gap-1.5 rounded bg-secondary px-3 py-1.5 text-xs font-medium text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Record VAT payment
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {[
              { box: 1, title: 'VAT due on sales and other outputs', value: vat.box1, whole: false },
              { box: 2, title: 'VAT due on acquisitions (Reverse Charge)', value: vat.box2, whole: false },
              { box: 3, title: 'Total VAT due (Box 1 + Box 2)', value: vat.box3, whole: false },
              { box: 4, title: 'VAT reclaimed on purchases', value: vat.box4, whole: false },
              { box: 5, title: 'Net VAT to pay HMRC or reclaim', value: vat.box5, whole: false, highlight: true },
              { box: 6, title: 'Total value of sales ex VAT', value: vat.box6, whole: true },
              { box: 7, title: 'Total purchases ex VAT (incl. 0% & exempt)', value: vat.box7, whole: true },
              { box: 8, title: 'Total supplies of goods ex VAT (NI/EU)', value: vat.box8, whole: true },
              { box: 9, title: 'Total acquisitions of goods ex VAT (NI/EU)', value: vat.box9, whole: true },
            ].map((item) => (
              <button
                key={item.box}
                type="button"
                onClick={() => openDrillDown(item.box)}
                className={cn(
                  'rounded-lg border p-4 text-left transition-colors hover:bg-surface-low',
                  item.highlight ? 'border-primary bg-surface-low/60' : 'border-outline-variant bg-surface'
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wider text-on-surface-variant uppercase">
                    Box {item.box}
                  </span>
                  <span className="text-[11px] text-primary">View lines →</span>
                </div>
                <div className="mt-1 text-xs text-on-surface-variant">{item.title}</div>
                <div className={cn('mt-2 text-xl font-bold tabular-nums', item.highlight ? 'text-primary' : 'text-on-surface')}>
                  {item.whole ? formatGBPWhole(item.value) : formatGBP(item.value)}
                </div>
                {item.whole && (
                  <div className="text-[11px] text-on-surface-variant tabular-nums">
                    Exact: {formatGBP(item.value)}
                  </div>
                )}
              </button>
            ))}
          </div>

          {vat.payments.length > 0 && (
            <div className="rounded-lg border border-outline-variant bg-surface p-4">
              <h3 className="mb-3 text-sm font-semibold text-on-surface">Recorded VAT Payments</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-outline-variant text-[11px] font-semibold text-on-surface-variant uppercase">
                    <tr>
                      <th className="py-2">Date</th>
                      <th className="py-2">Reference</th>
                      <th className="py-2">Receipt</th>
                      <th className="py-2 text-right">Amount</th>
                      <th className="no-print w-16 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant/60">
                    {vat.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 tabular-nums">{formatDateUK(p.payment_date)}</td>
                        <td className="py-2 text-on-surface-variant">{p.reference || '—'}</td>
                        <td className="py-2">
                          {p.receipt_filename ? (
                            <button
                              type="button"
                              onClick={() => setViewReceipt(p)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              {p.receipt_filename}
                            </button>
                          ) : (
                            <span className="text-xs text-on-surface-variant">None</span>
                          )}
                        </td>
                        <td className="py-2 text-right font-semibold tabular-nums">{formatGBP(p.amount_pence)}</td>
                        <td className="no-print py-2 text-right">
                          <button
                            type="button"
                            onClick={() => setDeletePay(p)}
                            aria-label="Delete VAT payment"
                            className="rounded p-1 text-on-surface-variant hover:text-error"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'pnl' && pnl && (
        <div className="print-container space-y-5 rounded-lg border border-outline-variant bg-surface p-5">
          <div>
            <h2 className="text-base font-semibold text-on-surface">
              Profit &amp; Loss ({formatDateUK(startDate)} – {formatDateUK(endDate)})
            </h2>
            <p className="text-xs text-on-surface-variant">
              Net figures (ex VAT) · Refunds net against their original category · Splits included
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold text-on-surface-variant uppercase">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Account</th>
                  <th className="px-3 py-2 text-right">Lines</th>
                  <th className="px-3 py-2 text-right">Net (£)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                <tr className="bg-secondary-container/40 font-semibold text-on-secondary-container">
                  <td colSpan={4} className="px-3 py-1.5 text-xs uppercase">Income</td>
                </tr>
                {pnl.income.map((r) => (
                  <tr key={r.category_id}>
                    <td className="px-3 py-1.5 font-mono text-xs">{r.code}</td>
                    <td className="px-3 py-1.5">{r.name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-on-surface-variant">{r.tx_count}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatGBP(r.net_pence)}</td>
                  </tr>
                ))}
                <tr className="bg-surface-low font-semibold">
                  <td colSpan={3} className="px-3 py-2">Total Income</td>
                  <td className="px-3 py-2 text-right tabular-nums text-secondary">{formatGBP(pnl.totalIncomeNetPence)}</td>
                </tr>

                <tr className="bg-warning-container/40 font-semibold text-warning">
                  <td colSpan={4} className="px-3 py-1.5 text-xs uppercase">Expenses</td>
                </tr>
                {pnl.expenses.map((r) => (
                  <tr key={r.category_id}>
                    <td className="px-3 py-1.5 font-mono text-xs">{r.code}</td>
                    <td className="px-3 py-1.5">{r.name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-on-surface-variant">{r.tx_count}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatGBP(r.net_pence)}</td>
                  </tr>
                ))}
                <tr className="bg-surface-low font-semibold">
                  <td colSpan={3} className="px-3 py-2">Total Expenses</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatGBP(pnl.totalExpenseNetPence)}</td>
                </tr>

                <tr className="border-t-2 border-primary bg-surface-low text-base font-bold">
                  <td colSpan={3} className="px-3 py-3">Net Profit / (Loss)</td>
                  <td className={cn('px-3 py-3 text-right tabular-nums', pnl.netProfitPence >= 0 ? 'text-secondary' : 'text-error')}>
                    {formatGBP(pnl.netProfitPence)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VAT Box Drill-down Modal */}
      <Modal
        open={Boolean(drillBox)}
        onClose={() => setDrillBox(null)}
        title={`VAT Box ${drillBox?.box ?? ''} Breakdown`}
        description={`${drillBox?.lines.length ?? 0} ledger line(s) included`}
        size="xl"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-outline-variant bg-surface-low font-semibold uppercase text-on-surface-variant">
              <tr>
                <th className="px-2 py-2">Date</th>
                <th className="px-2 py-2">Description</th>
                <th className="px-2 py-2">Nominal</th>
                <th className="px-2 py-2">Treatment</th>
                <th className="px-2 py-2 text-right">Net</th>
                <th className="px-2 py-2 text-right">VAT</th>
                <th className="px-2 py-2 text-right">Gross</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {drillBox?.lines.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-on-surface-variant">
                    No lines contribute to this box in the selected period.
                  </td>
                </tr>
              ) : (
                drillBox?.lines.map((l, idx) => (
                  <tr key={`${l.transaction_id}-${l.split_id ?? idx}`}>
                    <td className="whitespace-nowrap px-2 py-1.5 tabular-nums">{formatDateUK(l.date)}</td>
                    <td className="px-2 py-1.5">{l.description}</td>
                    <td className="px-2 py-1.5 font-mono">{l.category_code}</td>
                    <td className="px-2 py-1.5 font-mono text-[11px]">{l.vat_treatment}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatGBP(l.net_pence)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatGBP(l.vat_pence)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{formatGBP(l.gross_pence)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* Record VAT Payment Modal */}
      <RecordVatPaymentModal
        open={showPayModal}
        periodStart={startDate}
        periodEnd={endDate}
        defaultAmountPence={vat?.box5 ?? 0}
        onClose={() => setShowPayModal(false)}
        onSaved={() => {
          setShowPayModal(false);
          load();
        }}
      />

      {/* Safe Sandboxed Receipt Viewer */}
      <Modal
        open={Boolean(viewReceipt)}
        onClose={() => setViewReceipt(null)}
        title={viewReceipt?.receipt_filename || 'Receipt'}
        description={
          viewReceipt
            ? `${formatGBP(viewReceipt.amount_pence)} · ${formatFileSize(viewReceipt.receipt_size)}`
            : undefined
        }
        size="xl"
      >
        {viewReceipt && viewReceipt.receipt_mime?.startsWith('image/') ? (
          <img
            src={withBase(`/api/vat-payments/${viewReceipt.id}/receipt`)}
            alt={viewReceipt.receipt_filename || 'VAT receipt'}
            className="mx-auto max-h-[70vh] rounded border border-outline-variant"
          />
        ) : viewReceipt ? (
          <iframe
            title="VAT receipt PDF preview"
            sandbox=""
            src={withBase(`/api/vat-payments/${viewReceipt.id}/receipt`)}
            className="h-[70vh] w-full rounded border border-outline-variant"
          />
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deletePay)}
        title="Delete VAT payment record?"
        message="This will remove the payment and any attached receipt file."
        confirmLabel="Delete"
        danger
        onCancel={() => setDeletePay(null)}
        onConfirm={handleDeletePayment}
      />
    </div>
  );
}

function RecordVatPaymentModal({
  open,
  periodStart,
  periodEnd,
  defaultAmountPence,
  onClose,
  onSaved,
}: {
  open: boolean;
  periodStart: string;
  periodEnd: string;
  defaultAmountPence: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { notify } = useToast();
  const [amount, setAmount] = useState((defaultAmountPence / 100).toFixed(2));
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAmount((defaultAmountPence / 100).toFixed(2));
  }, [defaultAmountPence, open]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const form = new FormData();
      form.append('period_start', periodStart);
      form.append('period_end', periodEnd);
      form.append('amount_pence', String(poundsToPence(amount)));
      form.append('payment_date', paymentDate);
      if (reference.trim()) form.append('reference', reference.trim());
      if (file) form.append('receipt', file);

      await apiRequest('/api/vat-payments', { method: 'POST', body: form });
      notify('VAT payment recorded', 'success');
      setFile(null);
      setReference('');
      onSaved();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save payment.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Record HMRC VAT Payment" size="sm">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label htmlFor="vp-amt" className="mb-1 block text-xs font-medium">Amount (£)</label>
          <input id="vp-amt" type="number" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums" />
        </div>
        <div>
          <label htmlFor="vp-date" className="mb-1 block text-xs font-medium">Payment Date</label>
          <input id="vp-date" type="date" required value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label htmlFor="vp-ref" className="mb-1 block text-xs font-medium">HMRC Reference</label>
          <input id="vp-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. VRN-2026Q1" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label htmlFor="vp-file" className="mb-1 block text-xs font-medium">Receipt (PDF, PNG, JPEG, WebP)</label>
          <input id="vp-file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="w-full text-xs" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded border border-outline-variant px-3 py-1.5 text-sm">Cancel</button>
          <button type="submit" disabled={saving} className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60">Save payment</button>
        </div>
      </form>
    </Modal>
  );
}
