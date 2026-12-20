import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';
import { ConfirmDialog, StatusBadge } from '../components/ui/ConfirmDialog';
import type { Category, CategoryType, VatTreatment } from '../types';

export function Categories() {
  const { notify } = useToast();
  const [rows, setRows] = useState<Category[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [toDelete, setToDelete] = useState<Category | null>(null);

  const load = () =>
    apiRequest<Category[]>('/api/categories')
      .then(setRows)
      .catch((err) => notify(err.message, 'error'));

  useEffect(() => {
    load();
  }, []);

  const handleDelete = async () => {
    if (!toDelete) return;
    try {
      await apiRequest(`/api/categories/${toDelete.id}`, { method: 'DELETE' });
      notify('Nominal code deleted', 'success');
      setToDelete(null);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cannot delete category.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-on-surface-variant">
          HMRC-aligned UK nominal codes with explicit VAT treatment codes.
        </p>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-sm font-medium text-white"
        >
          <Plus className="h-4 w-4" />
          New code
        </button>
      </div>

      <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
              <tr>
                <th className="px-3 py-2.5">Code</th>
                <th className="px-3 py-2.5">Name</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">VAT Treatment</th>
                <th className="px-3 py-2.5 text-right">Default VAT</th>
                <th className="w-16 px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {rows.map((c) => (
                <tr key={c.id} className="hover:bg-surface-low/50">
                  <td className="px-3 py-2 font-mono text-xs font-semibold text-primary">{c.code}</td>
                  <td className="px-3 py-2">
                    <div className="font-medium text-on-surface">{c.name}</div>
                    {c.description && <div className="text-xs text-on-surface-variant">{c.description}</div>}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge
                      label={c.type}
                      variant={c.type === 'Income' ? 'success' : c.type === 'Expense' ? 'warning' : 'neutral'}
                    />
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-on-surface-variant">{c.vat_treatment}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.default_vat}%</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setToDelete(c)}
                      aria-label={`Delete category ${c.code}`}
                      className="rounded p-1 text-on-surface-variant hover:bg-error-container hover:text-error"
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

      <AddCategoryModal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        onCreated={() => {
          setShowAdd(false);
          load();
        }}
      />

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete nominal code?"
        message={`Delete ${toDelete?.code} · ${toDelete?.name}? Existing transactions referencing it will become uncategorized.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}

function AddCategoryModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { notify } = useToast();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<CategoryType>('Expense');
  const [vatTreatment, setVatTreatment] = useState<VatTreatment>('STANDARD');
  const [defaultVat, setDefaultVat] = useState('20');
  const [description, setDescription] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/categories', {
        method: 'POST',
        body: JSON.stringify({
          code,
          name,
          type,
          vat_treatment: vatTreatment,
          default_vat: Number(defaultVat),
          description,
        }),
      });
      notify('Nominal code created', 'success');
      setCode('');
      setName('');
      setDescription('');
      onCreated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create code.', 'error');
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New Nominal Code" size="sm">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="cat-code" className="mb-1 block text-xs font-medium">Code</label>
            <input id="cat-code" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="7850" className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="cat-type" className="mb-1 block text-xs font-medium">Type</label>
            <select id="cat-type" value={type} onChange={(e) => setType(e.target.value as CategoryType)} className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm">
              <option value="Income">Income</option>
              <option value="Expense">Expense</option>
              <option value="Asset">Asset</option>
              <option value="Liability">Liability</option>
              <option value="Equity">Equity</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="cat-name" className="mb-1 block text-xs font-medium">Name</label>
          <input id="cat-name" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="cat-treat" className="mb-1 block text-xs font-medium">VAT Treatment</label>
            <select
              id="cat-treat"
              value={vatTreatment}
              onChange={(e) => {
                const v = e.target.value as VatTreatment;
                setVatTreatment(v);
                if (v === 'STANDARD') setDefaultVat('20');
                else if (v === 'REDUCED') setDefaultVat('5');
                else if (v === 'REVERSE_CHARGE') setDefaultVat('20');
                else setDefaultVat('0');
              }}
              className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm"
            >
              <option value="STANDARD">STANDARD (20%)</option>
              <option value="REDUCED">REDUCED (5%)</option>
              <option value="ZERO">ZERO (0%)</option>
              <option value="EXEMPT">EXEMPT (0%)</option>
              <option value="REVERSE_CHARGE">REVERSE_CHARGE</option>
              <option value="OUTSIDE_SCOPE">OUTSIDE_SCOPE</option>
            </select>
          </div>
          <div>
            <label htmlFor="cat-vat" className="mb-1 block text-xs font-medium">VAT Rate (%)</label>
            <input id="cat-vat" type="number" min="0" max="100" value={defaultVat} onChange={(e) => setDefaultVat(e.target.value)} className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm tabular-nums" />
          </div>
        </div>
        <div>
          <label htmlFor="cat-desc" className="mb-1 block text-xs font-medium">Description</label>
          <input id="cat-desc" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded border border-outline-variant px-2.5 py-1.5 text-sm" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded border border-outline-variant px-3 py-1.5 text-sm">Cancel</button>
          <button type="submit" className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white">Create</button>
        </div>
      </form>
    </Modal>
  );
}
