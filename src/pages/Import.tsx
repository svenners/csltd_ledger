import React, { useState } from 'react';
import { UploadCloud, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatGBP, formatDateUK, cn } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import { StatusBadge } from '../components/ui/ConfirmDialog';

interface PreviewCandidate {
  date: string;
  description: string;
  amount_pence: number;
  reference: string | null;
  suggested_category_id: number | null;
  is_duplicate: boolean;
  matched_transaction_id: number | null;
}

interface PreviewResponse {
  format: 'CSV' | 'XLSX' | 'PDF';
  filename: string;
  fileHash: string;
  duplicateStatement: { id: number; filename: string; uploaded_at: string } | null;
  bankName?: string | null;
  sortCode?: string | null;
  accountNumber?: string | null;
  openingBalancePence?: number | null;
  closingBalancePence?: number | null;
  reconciliationStatus: 'unchecked' | 'balanced' | 'mismatch';
  candidates: PreviewCandidate[];
}

export function ImportPage({ pdfAiEnabled }: { pdfAiEnabled: boolean }) {
  const { notify } = useToast();
  const [bankName, setBankName] = useState('');
  const [sortCode, setSortCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);

  const handleFile = async (file: File) => {
    setLoading(true);
    setPreview(null);
    try {
      const form = new FormData();
      form.append('file', file);
      if (sortCode.trim()) form.append('sort_code', sortCode.trim());
      if (accountNumber.trim()) form.append('account_number', accountNumber.trim());

      const res = await apiRequest<PreviewResponse>('/api/imports/preview', {
        method: 'POST',
        body: form,
      });
      setPreview(res);
      if (res.bankName && !bankName) setBankName(res.bankName);
      if (res.sortCode && !sortCode) setSortCode(res.sortCode);
      if (res.accountNumber && !accountNumber) setAccountNumber(res.accountNumber);
      notify(`Parsed ${res.candidates.length} rows from ${res.filename}`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Import preview failed.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleCommit = async () => {
    if (!preview || preview.candidates.length === 0) return;
    setCommitting(true);
    try {
      const res = await apiRequest<{ importedCount: number; duplicateCount: number }>(
        '/api/imports/commit',
        {
          method: 'POST',
          body: JSON.stringify({
            filename: preview.filename,
            fileFormat: preview.format,
            fileHash: preview.fileHash,
            bankName: bankName.trim() || null,
            sortCode: sortCode.trim() || null,
            accountNumber: accountNumber.trim() || null,
            openingBalancePence: preview.openingBalancePence ?? null,
            closingBalancePence: preview.closingBalancePence ?? null,
            reconciliationStatus: preview.reconciliationStatus,
            skipDuplicates,
            transactions: preview.candidates,
          }),
        }
      );
      notify(
        `Imported ${res.importedCount} transaction(s) (${res.duplicateCount} routed to Duplicates).`,
        'success'
      );
      setPreview(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Commit failed.', 'error');
    } finally {
      setCommitting(false);
    }
  };

  const dupCount = preview?.candidates.filter((c) => c.is_duplicate).length ?? 0;

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-outline-variant bg-surface p-5">
        <h2 className="text-sm font-semibold text-on-surface">Upload Bank Statement</h2>
        <p className="mt-1 text-xs text-on-surface-variant">
          Supports CSV and Excel (.xlsx) statements natively.
          {pdfAiEnabled
            ? ' PDF extraction via server-side Gemini AI is enabled.'
            : ' PDF extraction requires GEMINI_API_KEY on the server.'}
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="imp-bank" className="mb-1 block text-xs font-medium">Bank Name (optional)</label>
            <input id="imp-bank" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="Barclays Business" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="imp-sort" className="mb-1 block text-xs font-medium">Sort Code (optional)</label>
            <input id="imp-sort" value={sortCode} onChange={(e) => setSortCode(e.target.value)} placeholder="20-00-00" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="imp-acc" className="mb-1 block text-xs font-medium">Account Number (optional)</label>
            <input id="imp-acc" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} placeholder="12345678" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
        </div>

        <label
          htmlFor="statement-file-input"
          className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-outline-variant bg-surface-low/40 px-6 py-10 text-center transition-colors hover:border-primary hover:bg-surface-low"
        >
          <UploadCloud className="mb-2 h-8 w-8 text-primary" />
          <span className="text-sm font-medium text-on-surface">
            {loading ? 'Parsing statement...' : 'Click to choose a CSV, XLSX, or PDF statement'}
          </span>
          <span className="mt-1 text-xs text-on-surface-variant">Maximum file size: 10 MB</span>
          <input
            id="statement-file-input"
            type="file"
            accept=".csv,.xlsx,.pdf"
            disabled={loading}
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {preview && (
        <div className="space-y-4 rounded-lg border border-outline-variant bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-on-surface">{preview.filename}</h3>
                <StatusBadge label={preview.format} />
                {preview.reconciliationStatus === 'balanced' && (
                  <StatusBadge label="Balances Reconciled" variant="success" />
                )}
                {preview.reconciliationStatus === 'mismatch' && (
                  <StatusBadge label="Balance Mismatch" variant="danger" />
                )}
              </div>
              <p className="mt-1 text-xs text-on-surface-variant">
                {preview.candidates.length} rows detected · {dupCount} potential duplicate(s)
              </p>
            </div>

            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-on-surface">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                />
                Quarantine duplicates
              </label>
              <button
                type="button"
                disabled={committing}
                onClick={handleCommit}
                className="inline-flex items-center gap-1.5 rounded bg-secondary px-4 py-1.5 text-sm font-medium text-white hover:bg-secondary/90 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {committing ? 'Importing...' : 'Commit Import'}
              </button>
            </div>
          </div>

          {preview.duplicateStatement && (
            <div role="alert" className="flex items-center gap-2 rounded border border-warning/30 bg-warning-container px-3 py-2 text-xs text-warning">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              This exact file (matching SHA-256 hash) was previously uploaded as "{preview.duplicateStatement.filename}".
            </div>
          )}

          <div className="max-h-96 overflow-auto rounded border border-outline-variant">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-outline-variant bg-surface-low font-semibold tracking-wider text-on-surface-variant uppercase">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Description</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {preview.candidates.map((c, idx) => (
                  <tr key={idx} className={cn(c.is_duplicate && 'bg-warning-container/30')}>
                    <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{formatDateUK(c.date)}</td>
                    <td className="px-3 py-1.5">{c.description}</td>
                    <td className="px-3 py-1.5">
                      {c.is_duplicate ? (
                        <StatusBadge label="Duplicate" variant="warning" />
                      ) : c.suggested_category_id ? (
                        <StatusBadge label="Auto-Matched" variant="success" />
                      ) : (
                        <StatusBadge label="New" />
                      )}
                    </td>
                    <td className={cn('whitespace-nowrap px-3 py-1.5 text-right font-medium tabular-nums', c.amount_pence >= 0 ? 'text-secondary' : 'text-on-surface')}>
                      {formatGBP(c.amount_pence)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
