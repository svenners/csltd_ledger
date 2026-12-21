import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
  Trash2,
  Loader2,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatGBP, formatDateUK, cn } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import { StatusBadge } from '../components/ui/ConfirmDialog';
import { GoogleDriveBrowser } from '../components/GoogleDriveBrowser';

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
  source?: 'upload' | 'google_drive';
  driveFileId?: string | null;
  driveFileUrl?: string | null;
  filename: string;
  fileHash: string;
  duplicateStatement: { id: number; filename: string; uploaded_at: string } | null;
  bankName?: string | null;
  sortCode?: string | null;
  accountNumber?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  openingBalancePence?: number | null;
  closingBalancePence?: number | null;
  reconciliationStatus: 'unchecked' | 'balanced' | 'mismatch';
  candidates: PreviewCandidate[];
}

interface StagedStatement {
  id: string;
  filename: string;
  source: 'upload' | 'google_drive';
  status: 'parsing' | 'ready' | 'committing' | 'imported' | 'error';
  preview?: PreviewResponse;
  error?: string;
  importedCount?: number;
  duplicateCount?: number;
}

interface DriveStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
}

let nextStagedId = 1;

export function ImportPage({ pdfAiEnabled }: { pdfAiEnabled: boolean }) {
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [defaultBankName, setDefaultBankName] = useState('');
  const [defaultSortCode, setDefaultSortCode] = useState('');
  const [defaultAccountNumber, setDefaultAccountNumber] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [isDragging, setIsDragging] = useState(false);

  const [queue, setQueue] = useState<StagedStatement[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [committing, setCommitting] = useState(false);

  const [driveStatus, setDriveStatus] = useState<DriveStatus | null>(null);
  const [showDriveModal, setShowDriveModal] = useState(false);

  const loadDriveStatus = () => {
    apiRequest<DriveStatus>('/api/drive/status')
      .then(setDriveStatus)
      .catch(() => {});
  };

  useEffect(() => {
    loadDriveStatus();
  }, []);

  useEffect(() => {
    const driveParam = searchParams.get('drive');
    if (!driveParam) return;
    if (driveParam === 'connected') {
      notify('Google Drive connected!', 'success');
      loadDriveStatus();
      setShowDriveModal(true);
    } else if (driveParam === 'cancelled') {
      notify('Google Drive connection cancelled.', 'info');
    } else if (driveParam === 'error') {
      notify('Failed to connect Google Drive. Please try again.', 'error');
    }
    searchParams.delete('drive');
    setSearchParams(searchParams, { replace: true });
  }, [searchParams]);

  const updateItem = (id: string, patch: Partial<StagedStatement>) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const handleLocalFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const newItems: StagedStatement[] = files.map((f) => ({
      id: `local-${nextStagedId++}`,
      filename: f.name,
      source: 'upload',
      status: 'parsing',
    }));

    setQueue((prev) => [...prev, ...newItems]);
    setActiveId((prev) => prev ?? newItems[0].id);
    setIsProcessing(true);

    let readyCount = 0;
    let errorCount = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const itemId = newItems[i].id;
      try {
        const form = new FormData();
        form.append('file', file);
        if (defaultSortCode.trim()) form.append('sort_code', defaultSortCode.trim());
        if (defaultAccountNumber.trim()) form.append('account_number', defaultAccountNumber.trim());

        const res = await apiRequest<PreviewResponse>('/api/imports/preview', {
          method: 'POST',
          body: form,
        });
        updateItem(itemId, { status: 'ready', preview: res });
        readyCount += 1;
      } catch (err) {
        updateItem(itemId, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Import preview failed.',
        });
        errorCount += 1;
      }
    }

    setIsProcessing(false);
    if (readyCount > 0) {
      notify(
        `Parsed ${readyCount} statement(s)${errorCount > 0 ? `, ${errorCount} failed` : ''}.`,
        errorCount > 0 ? 'info' : 'success'
      );
    } else if (errorCount > 0) {
      notify(`Failed to parse ${errorCount} statement(s).`, 'error');
    }
  };

  const handleDriveButton = async () => {
    if (!driveStatus?.configured) {
      notify(
        'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env on your server to enable Google Drive.',
        'info'
      );
      return;
    }
    if (driveStatus.connected) {
      setShowDriveModal(true);
      return;
    }
    try {
      const { url } = await apiRequest<{ url: string }>('/api/drive/auth-url');
      window.location.href = url;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not start Google Drive sign-in.', 'error');
    }
  };

  const handleDriveFiles = async (files: Array<{ fileId: string; fileName: string }>) => {
    if (files.length === 0) return;

    const newItems: StagedStatement[] = files.map((f) => ({
      id: `drive-${nextStagedId++}`,
      filename: f.fileName,
      source: 'google_drive',
      status: 'parsing',
    }));

    setQueue((prev) => [...prev, ...newItems]);
    setActiveId((prev) => prev ?? newItems[0].id);
    setIsProcessing(true);

    let readyCount = 0;
    let errorCount = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const itemId = newItems[i].id;
      try {
        const res = await apiRequest<PreviewResponse>('/api/drive/preview', {
          method: 'POST',
          body: JSON.stringify({
            fileId: file.fileId,
            sort_code: defaultSortCode.trim() || null,
            account_number: defaultAccountNumber.trim() || null,
          }),
        });
        updateItem(itemId, { status: 'ready', preview: res });
        readyCount += 1;
      } catch (err) {
        updateItem(itemId, {
          status: 'error',
          error: err instanceof Error ? err.message : `Failed to load ${file.fileName} from Drive.`,
        });
        errorCount += 1;
      }
    }

    setIsProcessing(false);
    if (readyCount > 0) {
      notify(
        `Loaded ${readyCount} statement(s) from Google Drive${errorCount > 0 ? `, ${errorCount} failed` : ''}.`,
        errorCount > 0 ? 'info' : 'success'
      );
    } else if (errorCount > 0) {
      notify(`Failed to load ${errorCount} statement(s) from Drive.`, 'error');
    }
  };

  const commitOne = async (item: StagedStatement): Promise<boolean> => {
    const preview = item.preview;
    if (!preview) return false;
    updateItem(item.id, { status: 'committing' });
    try {
      const res = await apiRequest<{ importedCount: number; duplicateCount: number }>(
        '/api/imports/commit',
        {
          method: 'POST',
          body: JSON.stringify({
            filename: preview.filename,
            fileFormat: preview.format,
            source: preview.source ?? item.source,
            driveFileId: preview.driveFileId ?? null,
            driveFileUrl: preview.driveFileUrl ?? null,
            fileHash: preview.fileHash,
            bankName: preview.bankName?.trim() || defaultBankName.trim() || null,
            sortCode: preview.sortCode?.trim() || defaultSortCode.trim() || null,
            accountNumber: preview.accountNumber?.trim() || defaultAccountNumber.trim() || null,
            periodStart: preview.periodStart ?? null,
            periodEnd: preview.periodEnd ?? null,
            openingBalancePence: preview.openingBalancePence ?? null,
            closingBalancePence: preview.closingBalancePence ?? null,
            reconciliationStatus: preview.reconciliationStatus,
            skipDuplicates,
            transactions: preview.candidates,
          }),
        }
      );
      updateItem(item.id, {
        status: 'imported',
        importedCount: res.importedCount,
        duplicateCount: res.duplicateCount,
      });
      return true;
    } catch (err) {
      updateItem(item.id, {
        status: 'error',
        error: err instanceof Error ? err.message : 'Commit failed.',
      });
      return false;
    }
  };

  const handleCommitAll = async () => {
    const readyItems = queue.filter((i) => i.status === 'ready' && i.preview);
    if (readyItems.length === 0) return;

    setCommitting(true);
    let ok = 0;
    let fail = 0;
    for (const item of readyItems) {
      const success = await commitOne(item);
      if (success) ok += 1;
      else fail += 1;
    }
    setCommitting(false);
    notify(
      `Imported ${ok} statement(s)${fail > 0 ? `, ${fail} failed` : ''}.`,
      fail > 0 ? 'info' : 'success'
    );
  };

  const removeItem = (id: string) => {
    setQueue((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const readyItems = queue.filter((i) => i.status === 'ready' && Boolean(i.preview));
  const activeItem = queue.find((i) => i.id === activeId) ?? queue[0] ?? null;
  const activePreview = activeItem?.preview;
  const activeDupCount = activePreview?.candidates.filter((c) => c.is_duplicate).length ?? 0;

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-outline-variant bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-on-surface">Upload Bank Statements</h2>
            <p className="mt-1 text-xs text-on-surface-variant">
              Select or drag &amp; drop one or more CSV, Excel (.xlsx), or PDF statements.
              {pdfAiEnabled
                ? ' PDF extraction via server-side Gemini AI is enabled.'
                : ' PDF extraction requires GEMINI_API_KEY on the server.'}
            </p>
          </div>

          <button
            type="button"
            disabled={isProcessing || committing}
            onClick={handleDriveButton}
            className="inline-flex items-center gap-2 rounded border border-outline-variant bg-surface px-3.5 py-2 text-xs font-medium text-on-surface hover:bg-surface-low disabled:opacity-60"
          >
            <HardDrive className="h-4 w-4 text-primary" />
            {driveStatus?.connected
              ? 'Load from Google Drive'
              : driveStatus?.configured
                ? 'Connect Google Drive'
                : 'Google Drive (setup required)'}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="imp-bank" className="mb-1 block text-xs font-medium">Default Bank Name (optional)</label>
            <input id="imp-bank" value={defaultBankName} onChange={(e) => setDefaultBankName(e.target.value)} placeholder="Santander" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="imp-sort" className="mb-1 block text-xs font-medium">Default Sort Code (optional)</label>
            <input id="imp-sort" value={defaultSortCode} onChange={(e) => setDefaultSortCode(e.target.value)} placeholder="09-06-66" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="imp-acc" className="mb-1 block text-xs font-medium">Default Account Number (optional)</label>
            <input id="imp-acc" value={defaultAccountNumber} onChange={(e) => setDefaultAccountNumber(e.target.value)} placeholder="41877835" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
        </div>

        <label
          htmlFor="statement-file-input"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (!isProcessing && !committing && e.dataTransfer.files?.length) {
              handleLocalFiles(e.dataTransfer.files);
            }
          }}
          className={cn(
            'mt-4 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-9 text-center transition-colors',
            isDragging
              ? 'border-primary bg-surface-container'
              : 'border-outline-variant bg-surface-low/40 hover:border-primary hover:bg-surface-low'
          )}
        >
          <UploadCloud className="mb-2 h-8 w-8 text-primary" />
          <span className="text-sm font-medium text-on-surface">
            {isProcessing
              ? 'Parsing statements...'
              : 'Click or drag & drop CSV, XLSX, or PDF statements (multiple allowed)'}
          </span>
          <span className="mt-1 text-xs text-on-surface-variant">Maximum file size: 10 MB per file</span>
          <input
            id="statement-file-input"
            type="file"
            multiple
            accept=".csv,.xlsx,.pdf"
            disabled={isProcessing || committing}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) handleLocalFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {/* Batch Queue Summary */}
      {queue.length > 0 && (
        <div className="rounded-lg border border-outline-variant bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-on-surface">
                Import Queue ({queue.length} file{queue.length === 1 ? '' : 's'})
              </h3>
              <p className="text-xs text-on-surface-variant">
                {readyItems.length} ready to import · Click any file to inspect its transactions before committing.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-on-surface">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                />
                Quarantine duplicates
              </label>

              {queue.length > 0 && !isProcessing && !committing && (
                <button
                  type="button"
                  onClick={() => {
                    setQueue([]);
                    setActiveId(null);
                  }}
                  className="rounded border border-outline-variant bg-surface px-3 py-1.5 text-xs font-medium text-on-surface-variant hover:bg-surface-low"
                >
                  Clear queue
                </button>
              )}

              <button
                type="button"
                disabled={readyItems.length === 0 || isProcessing || committing}
                onClick={handleCommitAll}
                className="inline-flex items-center gap-1.5 rounded bg-secondary px-4 py-1.5 text-sm font-medium text-white hover:bg-secondary/90 disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {committing
                  ? 'Importing...'
                  : readyItems.length > 1
                    ? `Commit All (${readyItems.length})`
                    : 'Commit Import'}
              </button>
            </div>
          </div>

          <ul className="divide-y divide-outline-variant/60 rounded border border-outline-variant">
            {queue.map((item) => {
              const dupCount = item.preview?.candidates.filter((c) => c.is_duplicate).length ?? 0;
              return (
                <li
                  key={item.id}
                  onClick={() => setActiveId(item.id)}
                  className={cn(
                    'flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs transition-colors',
                    activeItem?.id === item.id ? 'bg-surface-low' : 'hover:bg-surface-low/50'
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {item.status === 'parsing' || item.status === 'committing' ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
                    ) : item.status === 'imported' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-secondary" />
                    ) : item.status === 'error' ? (
                      <XCircle className="h-4 w-4 shrink-0 text-error" />
                    ) : null}
                    <span className="truncate font-medium text-on-surface">{item.filename}</span>
                    {item.source === 'google_drive' && <StatusBadge label="Drive" />}
                    {item.preview?.reconciliationStatus === 'balanced' && (
                      <StatusBadge label="Balanced" variant="success" />
                    )}
                    {item.preview?.reconciliationStatus === 'mismatch' && (
                      <StatusBadge label="Mismatch" variant="danger" />
                    )}
                    {item.preview?.duplicateStatement && (
                      <StatusBadge label="Previously Uploaded" variant="warning" />
                    )}
                  </div>

                  <div className="flex items-center gap-2.5">
                    {item.status === 'parsing' && <span className="text-on-surface-variant">Parsing...</span>}
                    {item.status === 'committing' && <span className="text-on-surface-variant">Importing...</span>}
                    {item.status === 'ready' && item.preview && (
                      <span className="text-on-surface-variant tabular-nums">
                        {item.preview.candidates.length} rows · {dupCount} dup
                      </span>
                    )}
                    {item.status === 'imported' && (
                      <StatusBadge
                        label={`Imported ${item.importedCount ?? 0} (${item.duplicateCount ?? 0} dup)`}
                        variant="success"
                      />
                    )}
                    {item.status === 'error' && (
                      <span className="max-w-xs truncate text-error" title={item.error}>
                        {item.error}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={item.status === 'parsing' || item.status === 'committing'}
                      aria-label={`Remove ${item.filename} from queue`}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeItem(item.id);
                      }}
                      className="rounded p-1 text-on-surface-variant hover:bg-error-container hover:text-error disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Active Statement Preview */}
      {activeItem && activePreview && (
        <div className="space-y-4 rounded-lg border border-outline-variant bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-on-surface">{activePreview.filename}</h3>
                <StatusBadge label={activePreview.format} />
                {activePreview.source === 'google_drive' && (
                  <StatusBadge label="Google Drive" variant="success" />
                )}
                {activePreview.reconciliationStatus === 'balanced' && (
                  <StatusBadge label="Balances Reconciled" variant="success" />
                )}
                {activePreview.reconciliationStatus === 'mismatch' && (
                  <StatusBadge label="Balance Mismatch" variant="danger" />
                )}
              </div>
              <p className="mt-1 text-xs text-on-surface-variant">
                {activePreview.candidates.length} rows detected · {activeDupCount} potential duplicate(s)
                {activePreview.periodStart || activePreview.periodEnd
                  ? ` · ${activePreview.periodStart ? formatDateUK(activePreview.periodStart) : '?'} – ${activePreview.periodEnd ? formatDateUK(activePreview.periodEnd) : '?'}`
                  : ''}
                {activePreview.sortCode || activePreview.accountNumber
                  ? ` · ${[activePreview.bankName, activePreview.sortCode, activePreview.accountNumber].filter(Boolean).join(' · ')}`
                  : ''}
              </p>
            </div>

            {activeItem.status === 'ready' && queue.length > 1 && (
              <button
                type="button"
                disabled={committing || isProcessing}
                onClick={async () => {
                  const ok = await commitOne(activeItem);
                  if (ok) notify(`Imported ${activeItem.filename}`, 'success');
                }}
                className="rounded border border-secondary px-3 py-1.5 text-xs font-medium text-secondary hover:bg-secondary-container disabled:opacity-60"
              >
                Import this file only
              </button>
            )}
          </div>

          {activePreview.duplicateStatement && (
            <div role="alert" className="flex items-center gap-2 rounded border border-warning/30 bg-warning-container px-3 py-2 text-xs text-warning">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              This exact file (matching SHA-256 hash) was previously uploaded as "{activePreview.duplicateStatement.filename}".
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
                {activePreview.candidates.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-xs text-on-surface-variant">
                      No transactions found on this statement. You can still commit it to record it on the Statement Register.
                    </td>
                  </tr>
                ) : (
                  activePreview.candidates.map((c, idx) => (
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
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <GoogleDriveBrowser
        open={showDriveModal}
        onClose={() => setShowDriveModal(false)}
        connectedEmail={driveStatus?.email ?? null}
        onSelectFiles={handleDriveFiles}
        onDisconnected={loadDriveStatus}
      />
    </div>
  );
}
