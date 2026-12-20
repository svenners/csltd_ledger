import React, { useEffect, useState } from 'react';
import { Download, Upload, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatGBP, poundsToPence } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import type { BankBalance } from '../types';

export function SettingsPage({ onCompanyNameChange }: { onCompanyNameChange: (name: string) => void }) {
  const { notify } = useToast();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [accounts, setAccounts] = useState<BankBalance[]>([]);
  const [accName, setAccName] = useState('');
  const [accSort, setAccSort] = useState('');
  const [accNum, setAccNum] = useState('');
  const [accBal, setAccBal] = useState('0.00');
  const [accDate, setAccDate] = useState(new Date().toISOString().slice(0, 10));

  useEffect(() => {
    Promise.all([
      apiRequest<Record<string, string>>('/api/settings'),
      apiRequest<BankBalance[]>('/api/bank-balances'),
    ])
      .then(([s, b]) => {
        setSettings(s);
        setAccounts(b);
        setLoaded(true);
      })
      .catch((err) => notify(err.message, 'error'));
  }, []);

  // Warn before closing tab with unsaved edits
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const updateField = (key: string, value: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loaded) return;
    setSaving(true);
    try {
      await apiRequest('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setDirty(false);
      if (settings.company_name) onCompanyNameChange(settings.company_name);
      notify('Settings saved', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/bank-accounts', {
        method: 'POST',
        body: JSON.stringify({
          name: accName,
          sort_code: accSort,
          account_number: accNum,
          opening_balance_pence: poundsToPence(accBal),
          as_of_date: accDate,
        }),
      });
      setAccName(''); setAccSort(''); setAccNum(''); setAccBal('0.00');
      setAccounts(await apiRequest<BankBalance[]>('/api/bank-balances'));
      notify('Bank account saved', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save account.', 'error');
    }
  };

  const handleRestoreFile = async (file: File) => {
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const res = await apiRequest<{ success: boolean; restored: Record<string, number> }>(
        '/api/restore',
        { method: 'POST', body: JSON.stringify(payload) }
      );
      notify(`Backup restored (${res.restored.transactions ?? 0} transactions).`, 'success');
      const [s, b] = await Promise.all([
        apiRequest<Record<string, string>>('/api/settings'),
        apiRequest<BankBalance[]>('/api/bank-balances'),
      ]);
      setSettings(s);
      setAccounts(b);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Restore failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSaveSettings} className="rounded-lg border border-outline-variant bg-surface p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-on-surface">Company &amp; Tax Settings</h2>
            <p className="text-xs text-on-surface-variant">
              {!loaded ? 'Loading settings...' : dirty ? 'You have unsaved changes.' : 'All changes saved.'}
            </p>
          </div>
          <button
            type="submit"
            disabled={!loaded || saving || !dirty}
            className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-sm font-medium text-white disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="set-name" className="mb-1 block text-xs font-medium">Company Name</label>
            <input id="set-name" value={settings.company_name ?? ''} onChange={(e) => updateField('company_name', e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="set-crn" className="mb-1 block text-xs font-medium">Companies House Number</label>
            <input id="set-crn" value={settings.company_number ?? ''} onChange={(e) => updateField('company_number', e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="set-vrn" className="mb-1 block text-xs font-medium">VAT Registration Number</label>
            <input id="set-vrn" value={settings.vat_number ?? ''} onChange={(e) => updateField('vat_number', e.target.value)} placeholder="GB123456789" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="set-prefix" className="mb-1 block text-xs font-medium">Invoice Prefix</label>
            <input id="set-prefix" value={settings.invoice_prefix ?? 'INV'} onChange={(e) => updateField('invoice_prefix', e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
        </div>
      </form>

      {/* Bank Opening Balances */}
      <div className="rounded-lg border border-outline-variant bg-surface p-5">
        <h2 className="mb-1 text-sm font-semibold text-on-surface">Bank Accounts &amp; Opening Balances</h2>
        <p className="mb-4 text-xs text-on-surface-variant">
          Current balance sums transactions strictly <strong>after</strong> the opening balance date to avoid double-counting.
        </p>

        <form onSubmit={handleAddAccount} className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-6">
          <input required value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="Account name" aria-label="Account name" className="rounded border border-outline-variant px-2.5 py-1.5 text-xs sm:col-span-2" />
          <input required value={accSort} onChange={(e) => setAccSort(e.target.value)} placeholder="20-00-00" aria-label="Sort code" className="rounded border border-outline-variant px-2.5 py-1.5 text-xs font-mono" />
          <input required value={accNum} onChange={(e) => setAccNum(e.target.value)} placeholder="12345678" aria-label="Account number" className="rounded border border-outline-variant px-2.5 py-1.5 text-xs font-mono" />
          <input type="number" step="0.01" required value={accBal} onChange={(e) => setAccBal(e.target.value)} aria-label="Opening balance" className="rounded border border-outline-variant px-2.5 py-1.5 text-xs tabular-nums" />
          <div className="flex gap-1">
            <input type="date" required value={accDate} onChange={(e) => setAccDate(e.target.value)} aria-label="As of date" className="min-w-0 flex-1 rounded border border-outline-variant px-2 py-1.5 text-xs" />
            <button type="submit" className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-white">Save</button>
          </div>
        </form>

        {accounts.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-outline-variant text-on-surface-variant uppercase">
                <tr>
                  <th className="py-2">Name</th>
                  <th className="py-2">Sort / Account</th>
                  <th className="py-2 text-right">Opening</th>
                  <th className="py-2 text-right">Current</th>
                  <th className="w-10 py-2 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 font-medium">{a.name}</td>
                    <td className="py-2 font-mono">{a.sort_code} / {a.account_number}</td>
                    <td className="py-2 text-right tabular-nums">{formatGBP(a.opening_balance_pence)}</td>
                    <td className="py-2 text-right font-semibold tabular-nums">{formatGBP(a.current_balance_pence)}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        aria-label={`Delete ${a.name}`}
                        onClick={async () => {
                          await apiRequest(`/api/bank-accounts/${a.id}`, { method: 'DELETE' });
                          setAccounts(await apiRequest<BankBalance[]>('/api/bank-balances'));
                        }}
                        className="rounded p-1 text-on-surface-variant hover:text-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Atomic Full Backup & Restore */}
      <div className="rounded-lg border border-outline-variant bg-surface p-5">
        <h2 className="mb-1 text-sm font-semibold text-on-surface">Backup &amp; Restore</h2>
        <p className="mb-4 text-xs text-on-surface-variant">
          Exports all 13 ledger tables (excluding admin user credentials). Restore runs inside an atomic SQLite transaction.
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href="/api/backup"
            className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-container"
          >
            <Download className="h-4 w-4" /> Download JSON backup
          </a>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-outline-variant bg-surface px-3.5 py-2 text-sm font-medium text-on-surface hover:bg-surface-low">
            <Upload className="h-4 w-4" /> Restore from backup
            <input
              type="file"
              accept=".json"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleRestoreFile(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
