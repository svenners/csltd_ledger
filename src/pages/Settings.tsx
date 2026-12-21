import React, { useEffect, useState } from 'react';
import { Download, Upload, Save, Trash2, Pencil } from 'lucide-react';
import { apiRequest, withBase } from '../utils/api';
import { formatGBP, penceToPoundsInput, poundsToPence } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';
import { describeFiscalYear, FISCAL_MONTH_OPTIONS } from '../utils/fiscalYear';
import type { BankBalance } from '../types';

export function SettingsPage({ onCompanyNameChange }: { onCompanyNameChange: (name: string) => void }) {
  const { notify } = useToast();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [accounts, setAccounts] = useState<BankBalance[]>([]);
  const [editingAccount, setEditingAccount] = useState<BankBalance | null>(null);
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
          <div>
            <label htmlFor="set-fy-month" className="mb-1 block text-xs font-medium">Fiscal Year Start Month</label>
            <select
              id="set-fy-month"
              value={settings.financial_year_start_month ?? '4'}
              onChange={(e) => updateField('financial_year_start_month', e.target.value)}
              className="w-full rounded border border-outline-variant bg-surface px-3 py-1.5 text-sm"
            >
              {FISCAL_MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="set-fy-day" className="mb-1 block text-xs font-medium">Fiscal Year Start Day</label>
            <div className="flex items-center gap-3">
              <input
                id="set-fy-day"
                type="number"
                min={1}
                max={28}
                value={settings.financial_year_start_day ?? '6'}
                onChange={(e) => updateField('financial_year_start_day', e.target.value)}
                className="w-24 rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums"
              />
              <span className="text-xs text-on-surface-variant">
                Statutory year:{' '}
                <strong className="text-on-surface">
                  {describeFiscalYear(
                    Number(settings.financial_year_start_month) || 4,
                    Number(settings.financial_year_start_day) || 6
                  )}
                </strong>
              </span>
            </div>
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
            <button type="submit" className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-white">Add</button>
          </div>
        </form>

        {accounts.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-outline-variant text-on-surface-variant uppercase">
                <tr>
                  <th className="py-2">Name</th>
                  <th className="py-2">Sort / Account</th>
                  <th className="py-2">As Of</th>
                  <th className="py-2 text-right">Opening</th>
                  <th className="py-2 text-right">Current</th>
                  <th className="w-20 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 font-medium">{a.name}</td>
                    <td className="py-2 font-mono">{a.sort_code} / {a.account_number}</td>
                    <td className="py-2 tabular-nums text-on-surface-variant">{a.as_of_date}</td>
                    <td className="py-2 text-right tabular-nums">{formatGBP(a.opening_balance_pence)}</td>
                    <td className="py-2 text-right font-semibold tabular-nums">{formatGBP(a.current_balance_pence)}</td>
                    <td className="whitespace-nowrap py-2 text-right">
                      <button
                        type="button"
                        aria-label={`Edit ${a.name}`}
                        title="Edit bank account"
                        onClick={() => setEditingAccount(a)}
                        className="rounded p-1 text-on-surface-variant hover:bg-surface-low hover:text-primary"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${a.name}`}
                        title="Delete bank account"
                        onClick={async () => {
                          await apiRequest(`/api/bank-accounts/${a.id}`, { method: 'DELETE' });
                          setAccounts(await apiRequest<BankBalance[]>('/api/bank-balances'));
                          notify('Bank account deleted', 'success');
                        }}
                        className="ml-1 rounded p-1 text-on-surface-variant hover:text-error"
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
            href={withBase('/api/backup')}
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

      {editingAccount && (
        <EditBankAccountModal
          account={editingAccount}
          onClose={() => setEditingAccount(null)}
          onSaved={async () => {
            setEditingAccount(null);
            setAccounts(await apiRequest<BankBalance[]>('/api/bank-balances'));
          }}
        />
      )}
    </div>
  );
}

function EditBankAccountModal({
  account,
  onClose,
  onSaved,
}: {
  account: BankBalance;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { notify } = useToast();
  const [name, setName] = useState(account.name);
  const [sortCode, setSortCode] = useState(account.sort_code);
  const [accountNumber, setAccountNumber] = useState(account.account_number);
  const [openingBalance, setOpeningBalance] = useState(penceToPoundsInput(account.opening_balance_pence));
  const [asOfDate, setAsOfDate] = useState(account.as_of_date);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest(`/api/bank-accounts/${account.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name,
          sort_code: sortCode,
          account_number: accountNumber,
          opening_balance_pence: poundsToPence(openingBalance),
          as_of_date: asOfDate,
        }),
      });
      notify('Bank account updated', 'success');
      onSaved();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update bank account.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Edit Bank Account" size="sm">
      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="edit-acc-name" className="mb-1 block text-xs font-medium">Account Name</label>
          <input id="edit-acc-name" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="edit-acc-sort" className="mb-1 block text-xs font-medium">Sort Code</label>
            <input id="edit-acc-sort" required value={sortCode} onChange={(e) => setSortCode(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="edit-acc-num" className="mb-1 block text-xs font-medium">Account Number</label>
            <input id="edit-acc-num" required value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="edit-acc-bal" className="mb-1 block text-xs font-medium">Opening Balance (£)</label>
            <input id="edit-acc-bal" type="number" step="0.01" required value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums" />
          </div>
          <div>
            <label htmlFor="edit-acc-date" className="mb-1 block text-xs font-medium">As Of Date</label>
            <input id="edit-acc-date" type="date" required value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded border border-outline-variant px-3 py-1.5 text-sm">Cancel</button>
          <button type="submit" disabled={saving} className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60">
            {saving ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
