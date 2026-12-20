import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatGBP, formatDateUK } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import type { DuplicateRow } from '../types';

export function Duplicates() {
  const { notify } = useToast();
  const [rows, setRows] = useState<DuplicateRow[]>([]);

  const load = () =>
    apiRequest<DuplicateRow[]>('/api/duplicates')
      .then(setRows)
      .catch((err) => notify(err.message, 'error'));

  useEffect(() => {
    load();
  }, []);

  const act = async (id: number, action: 'dismiss' | 'import') => {
    try {
      await apiRequest(`/api/duplicates/${id}/${action}`, { method: 'POST' });
      notify(action === 'import' ? 'Imported into ledger' : 'Duplicate dismissed', 'success');
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-on-surface-variant">
        Transactions quarantined during import because an identical date, amount, and normalized description already existed.
      </p>

      <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
              <tr>
                <th className="px-3 py-2.5">Date</th>
                <th className="px-3 py-2.5">Quarantined Description</th>
                <th className="px-3 py-2.5">Matched Existing</th>
                <th className="px-3 py-2.5 text-right">Amount</th>
                <th className="px-3 py-2.5 text-right">Resolve</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-on-surface-variant">
                    No pending duplicates to review.
                  </td>
                </tr>
              ) : (
                rows.map((d) => (
                  <tr key={d.id} className="hover:bg-surface-low/50">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-on-surface-variant">
                      {formatDateUK(d.date)}
                    </td>
                    <td className="px-3 py-2 font-medium text-on-surface">{d.description}</td>
                    <td className="px-3 py-2 text-xs text-on-surface-variant">
                      {d.matched_description
                        ? `${formatDateUK(d.matched_date)} · ${d.matched_description}`
                        : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">
                      {formatGBP(d.amount_pence)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => act(d.id, 'import')}
                        className="inline-flex items-center gap-1 rounded bg-secondary-container px-2.5 py-1 text-xs font-medium text-on-secondary-container hover:opacity-90"
                      >
                        <Check className="h-3.5 w-3.5" /> Keep
                      </button>
                      <button
                        type="button"
                        onClick={() => act(d.id, 'dismiss')}
                        className="ml-1.5 inline-flex items-center gap-1 rounded bg-error-container px-2.5 py-1 text-xs font-medium text-on-error-container hover:opacity-90"
                      >
                        <X className="h-3.5 w-3.5" /> Dismiss
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
