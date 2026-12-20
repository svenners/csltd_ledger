import React, { useEffect, useState } from 'react';
import { Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { formatGBP, formatDateUK, poundsToPence, cn } from '../utils/format';
import { useToast } from '../components/ui/Toast';
import { Modal } from '../components/ui/Modal';
import { ConfirmDialog, StatusBadge } from '../components/ui/ConfirmDialog';
import type { Customer, Invoice, Item } from '../types';

export function Invoices() {
  const { notify } = useToast();
  const [tab, setTab] = useState<'invoices' | 'customers' | 'items'>('invoices');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [showNewInv, setShowNewInv] = useState(false);
  const [showNewCust, setShowNewCust] = useState(false);
  const [showNewItem, setShowNewItem] = useState(false);
  const [deleteInv, setDeleteInv] = useState<Invoice | null>(null);

  const load = async () => {
    try {
      const [inv, cust, it] = await Promise.all([
        apiRequest<Invoice[]>('/api/invoices'),
        apiRequest<Customer[]>('/api/customers'),
        apiRequest<Item[]>('/api/items'),
      ]);
      setInvoices(inv);
      setCustomers(cust);
      setItems(it);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load CRM data.', 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const markPaid = async (id: number) => {
    try {
      await apiRequest(`/api/invoices/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'paid' }),
      });
      notify('Invoice marked as paid', 'success');
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded border border-outline-variant bg-surface p-0.5">
          {(['invoices', 'customers', 'items'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                'rounded px-3 py-1 text-sm font-medium capitalize',
                tab === t ? 'bg-primary text-white' : 'text-on-surface-variant'
              )}
            >
              {t}
            </button>
          ))}
        </div>

        {tab === 'invoices' && (
          <button type="button" onClick={() => setShowNewInv(true)} className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-sm font-medium text-white">
            <Plus className="h-4 w-4" /> New invoice
          </button>
        )}
        {tab === 'customers' && (
          <button type="button" onClick={() => setShowNewCust(true)} className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-sm font-medium text-white">
            <Plus className="h-4 w-4" /> Add customer
          </button>
        )}
        {tab === 'items' && (
          <button type="button" onClick={() => setShowNewItem(true)} className="inline-flex items-center gap-1.5 rounded bg-primary px-3.5 py-1.5 text-sm font-medium text-white">
            <Plus className="h-4 w-4" /> Add item
          </button>
        )}
      </div>

      {tab === 'invoices' && (
        <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
                <tr>
                  <th className="px-3 py-2.5">Invoice #</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Issued</th>
                  <th className="px-3 py-2.5">Due</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-on-surface-variant">
                      No invoices yet. Add a customer and create your first invoice.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-surface-low/50">
                      <td className="px-3 py-2 font-mono text-xs font-semibold text-primary">{inv.invoice_number}</td>
                      <td className="px-3 py-2 font-medium">{inv.customer_name}</td>
                      <td className="px-3 py-2 text-xs tabular-nums text-on-surface-variant">{formatDateUK(inv.issue_date)}</td>
                      <td className="px-3 py-2 text-xs tabular-nums text-on-surface-variant">{formatDateUK(inv.due_date)}</td>
                      <td className="px-3 py-2">
                        <StatusBadge
                          label={inv.status}
                          variant={inv.status === 'paid' ? 'success' : inv.status === 'overdue' ? 'danger' : 'neutral'}
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatGBP(inv.total_pence)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {inv.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => markPaid(inv.id)}
                            aria-label={`Mark ${inv.invoice_number} as paid`}
                            title="Mark paid"
                            className="rounded p-1 text-secondary hover:bg-secondary-container"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteInv(inv)}
                          aria-label={`Delete ${inv.invoice_number}`}
                          className="ml-1 rounded p-1 text-on-surface-variant hover:text-error"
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
        </div>
      )}

      {tab === 'customers' && (
        <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold text-on-surface-variant uppercase">
                <tr>
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Email</th>
                  <th className="px-3 py-2.5">VAT Number</th>
                  <th className="px-3 py-2.5 text-right">Terms</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {customers.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-on-surface-variant">No customers yet.</td></tr>
                ) : (
                  customers.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2 font-medium">{c.name}</td>
                      <td className="px-3 py-2 text-on-surface-variant">{c.email || '—'}</td>
                      <td className="px-3 py-2 font-mono text-xs">{c.vat_number || '—'}</td>
                      <td className="px-3 py-2 text-right text-xs tabular-nums">{c.payment_terms_days} days</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'items' && (
        <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold text-on-surface-variant uppercase">
                <tr>
                  <th className="px-3 py-2.5">Item</th>
                  <th className="px-3 py-2.5">Description</th>
                  <th className="px-3 py-2.5 text-right">VAT</th>
                  <th className="px-3 py-2.5 text-right">Unit Price (ex VAT)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {items.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-on-surface-variant">No reusable items yet.</td></tr>
                ) : (
                  items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 font-medium">{it.name}</td>
                      <td className="px-3 py-2 text-on-surface-variant">{it.description || '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{it.vat_rate}%</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatGBP(it.unit_price_pence)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <NewCustomerModal
        open={showNewCust}
        onClose={() => setShowNewCust(false)}
        onCreated={() => { setShowNewCust(false); load(); }}
      />
      <NewItemModal
        open={showNewItem}
        onClose={() => setShowNewItem(false)}
        onCreated={() => { setShowNewItem(false); load(); }}
      />
      <NewInvoiceModal
        open={showNewInv}
        customers={customers}
        items={items}
        onClose={() => setShowNewInv(false)}
        onCreated={() => { setShowNewInv(false); load(); }}
      />

      <ConfirmDialog
        open={Boolean(deleteInv)}
        title="Delete invoice?"
        message={`Permanently delete invoice ${deleteInv?.invoice_number}?`}
        confirmLabel="Delete"
        danger
        onCancel={() => setDeleteInv(null)}
        onConfirm={async () => {
          if (!deleteInv) return;
          try {
            await apiRequest(`/api/invoices/${deleteInv.id}`, { method: 'DELETE' });
            notify('Invoice deleted', 'success');
            setDeleteInv(null);
            load();
          } catch (err) {
            notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
          }
        }}
      />
    </div>
  );
}

function NewCustomerModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const { notify } = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/customers', { method: 'POST', body: JSON.stringify({ name, email, vat_number: vatNumber }) });
      notify('Customer added', 'success');
      setName(''); setEmail(''); setVatNumber('');
      onCreated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save customer.', 'error');
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Add Customer" size="sm">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label htmlFor="cust-name" className="mb-1 block text-xs font-medium">Company / Name</label>
          <input id="cust-name" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label htmlFor="cust-email" className="mb-1 block text-xs font-medium">Email</label>
          <input id="cust-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div>
          <label htmlFor="cust-vat" className="mb-1 block text-xs font-medium">VAT Number</label>
          <input id="cust-vat" value={vatNumber} onChange={(e) => setVatNumber(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded border border-outline-variant px-3 py-1.5 text-sm">Cancel</button>
          <button type="submit" className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white">Save</button>
        </div>
      </form>
    </Modal>
  );
}

function NewItemModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const { notify } = useToast();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [vatRate, setVatRate] = useState('20');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/items', {
        method: 'POST',
        body: JSON.stringify({ name, unit_price_pence: poundsToPence(price), vat_rate: Number(vatRate) }),
      });
      notify('Item added', 'success');
      setName(''); setPrice('');
      onCreated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save item.', 'error');
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Add Product / Service" size="sm">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label htmlFor="it-name" className="mb-1 block text-xs font-medium">Name</label>
          <input id="it-name" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="it-price" className="mb-1 block text-xs font-medium">Unit Price (£)</label>
            <input id="it-price" type="number" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums" />
          </div>
          <div>
            <label htmlFor="it-vat" className="mb-1 block text-xs font-medium">VAT %</label>
            <input id="it-vat" type="number" min="0" max="100" value={vatRate} onChange={(e) => setVatRate(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded border border-outline-variant px-3 py-1.5 text-sm">Cancel</button>
          <button type="submit" className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white">Save</button>
        </div>
      </form>
    </Modal>
  );
}

function NewInvoiceModal({
  open,
  customers,
  items,
  onClose,
  onCreated,
}: {
  open: boolean;
  customers: Customer[];
  items: Item[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const { notify } = useToast();
  const [invNum, setInvNum] = useState('INV-1001');
  const [customerId, setCustomerId] = useState('');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [description, setDescription] = useState('');
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [vatRate, setVatRate] = useState('20');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    apiRequest<{ invoice_number: string }>('/api/invoices/next-number')
      .then((r) => setInvNum(r.invoice_number))
      .catch(() => {});
    if (!customerId && customers[0]) setCustomerId(String(customers[0].id));
  }, [open, customers]);

  const netPence = Math.round((Number(qty) || 0) * poundsToPence(unitPrice));
  const vatPence = Math.round((netPence * (Number(vatRate) || 0)) / 100);
  const totalPence = netPence + vatPence;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      notify('Please add/select a customer first.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({
          invoice_number: invNum,
          customer_id: Number(customerId),
          issue_date: issueDate,
          due_date: dueDate,
          items: [
            {
              description,
              quantity: Number(qty) || 1,
              unit_price_pence: poundsToPence(unitPrice),
              vat_rate: Number(vatRate) || 0,
            },
          ],
        }),
      });
      notify(`Created invoice ${invNum}`, 'success');
      setDescription(''); setUnitPrice('');
      onCreated();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Invoice creation failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Create Invoice" size="md">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="inv-num" className="mb-1 block text-xs font-medium">Invoice Number</label>
            <input id="inv-num" required value={invNum} onChange={(e) => setInvNum(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="inv-cust" className="mb-1 block text-xs font-medium">Customer</label>
            <select id="inv-cust" required value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full rounded border border-outline-variant px-2 py-1.5 text-sm">
              <option value="">Select customer...</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="inv-issue" className="mb-1 block text-xs font-medium">Issue Date</label>
            <input id="inv-issue" type="date" required value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
          </div>
          <div>
            <label htmlFor="inv-due" className="mb-1 block text-xs font-medium">Due Date</label>
            <input id="inv-due" type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
          </div>
        </div>
        {items.length > 0 && (
          <div>
            <label htmlFor="inv-preset" className="mb-1 block text-xs font-medium">Quick-fill from saved item</label>
            <select
              id="inv-preset"
              defaultValue=""
              onChange={(e) => {
                const it = items.find((x) => x.id === Number(e.target.value));
                if (it) {
                  setDescription(it.description || it.name);
                  setUnitPrice((it.unit_price_pence / 100).toFixed(2));
                  setVatRate(String(it.vat_rate));
                }
              }}
              className="w-full rounded border border-outline-variant px-2 py-1.5 text-sm"
            >
              <option value="">— Optional —</option>
              {items.map((it) => <option key={it.id} value={it.id}>{it.name} ({formatGBP(it.unit_price_pence)})</option>)}
            </select>
          </div>
        )}
        <div>
          <label htmlFor="inv-desc" className="mb-1 block text-xs font-medium">Line Description</label>
          <input id="inv-desc" required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Consulting services" className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm" />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="inv-qty" className="mb-1 block text-xs font-medium">Qty</label>
            <input id="inv-qty" type="number" step="0.01" min="0.01" required value={qty} onChange={(e) => setQty(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums" />
          </div>
          <div>
            <label htmlFor="inv-price" className="mb-1 block text-xs font-medium">Unit Price (£)</label>
            <input id="inv-price" type="number" step="0.01" min="0" required value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums" />
          </div>
          <div>
            <label htmlFor="inv-vat" className="mb-1 block text-xs font-medium">VAT %</label>
            <input id="inv-vat" type="number" min="0" max="100" value={vatRate} onChange={(e) => setVatRate(e.target.value)} className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm tabular-nums" />
          </div>
        </div>
        <div className="rounded bg-surface-low px-3 py-2 text-right text-xs tabular-nums">
          Net: <strong>{formatGBP(netPence)}</strong> · VAT: <strong>{formatGBP(vatPence)}</strong> · Total:{' '}
          <strong className="text-primary">{formatGBP(totalPence)}</strong>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded border border-outline-variant px-3 py-1.5 text-sm">Cancel</button>
          <button type="submit" disabled={submitting} className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60">
            {submitting ? 'Creating...' : 'Create invoice'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
