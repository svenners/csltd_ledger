import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Sparkles } from 'lucide-react';
import { apiRequest } from '../utils/api';
import { useToast } from '../components/ui/Toast';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import type { Category, MappingRule } from '../types';

export function Rules() {
  const { notify } = useToast();
  const [rules, setRules] = useState<MappingRule[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [pattern, setPattern] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [matchType, setMatchType] = useState<'contains' | 'exact' | 'starts_with'>('contains');
  const [toDelete, setToDelete] = useState<MappingRule | null>(null);
  const [applying, setApplying] = useState(false);

  const load = async () => {
    try {
      const [r, c] = await Promise.all([
        apiRequest<MappingRule[]>('/api/rules'),
        apiRequest<Category[]>('/api/categories'),
      ]);
      setRules(r);
      setCategories(c);
      if (!categoryId && c[0]) setCategoryId(String(c[0].id));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load rules.', 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/rules', {
        method: 'POST',
        body: JSON.stringify({
          pattern,
          category_id: Number(categoryId),
          match_type: matchType,
        }),
      });
      notify('Rule created', 'success');
      setPattern('');
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create rule.', 'error');
    }
  };

  const handleApplyAll = async () => {
    setApplying(true);
    try {
      const res = await apiRequest<{ updated: number }>('/api/rules/apply', {
        method: 'POST',
        body: JSON.stringify({ onlyUncategorized: true }),
      });
      notify(`Auto-categorized ${res.updated} uncategorized transaction(s).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Apply failed.', 'error');
    } finally {
      setApplying(false);
    }
  };

  const handleDelete = async () => {
    if (!toDelete) return;
    try {
      await apiRequest(`/api/rules/${toDelete.id}`, { method: 'DELETE' });
      notify('Rule deleted', 'success');
      setToDelete(null);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-on-surface-variant">
          Automatically categorize imported bank transactions matching these text patterns.
        </p>
        <button
          type="button"
          disabled={applying}
          onClick={handleApplyAll}
          className="inline-flex items-center gap-1.5 rounded bg-secondary px-3.5 py-1.5 text-sm font-medium text-white hover:bg-secondary/90 disabled:opacity-60"
        >
          <Sparkles className="h-4 w-4" />
          Apply rules to uncategorized
        </button>
      </div>

      <form
        onSubmit={handleAdd}
        className="grid grid-cols-1 gap-3 rounded-lg border border-outline-variant bg-surface p-4 md:grid-cols-12"
      >
        <div className="md:col-span-4">
          <label htmlFor="rule-pattern" className="mb-1 block text-xs font-medium">Pattern</label>
          <input
            id="rule-pattern"
            required
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="e.g. STRIPE"
            className="w-full rounded border border-outline-variant px-3 py-1.5 text-sm"
          />
        </div>
        <div className="md:col-span-2">
          <label htmlFor="rule-match" className="mb-1 block text-xs font-medium">Match</label>
          <select
            id="rule-match"
            value={matchType}
            onChange={(e) => setMatchType(e.target.value as typeof matchType)}
            className="w-full rounded border border-outline-variant px-2 py-1.5 text-sm"
          >
            <option value="contains">Contains</option>
            <option value="starts_with">Starts with</option>
            <option value="exact">Exact</option>
          </select>
        </div>
        <div className="md:col-span-4">
          <label htmlFor="rule-cat" className="mb-1 block text-xs font-medium">Assign Category</label>
          <select
            id="rule-cat"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full rounded border border-outline-variant px-2 py-1.5 text-sm"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
            ))}
          </select>
        </div>
        <div className="flex items-end md:col-span-2">
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" /> Add rule
          </button>
        </div>
      </form>

      <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-outline-variant bg-surface-low text-[11px] font-semibold tracking-wider text-on-surface-variant uppercase">
              <tr>
                <th className="px-3 py-2.5">Pattern</th>
                <th className="px-3 py-2.5">Match</th>
                <th className="px-3 py-2.5">Target Category</th>
                <th className="w-16 px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {rules.map((r) => (
                <tr key={r.id} className="hover:bg-surface-low/50">
                  <td className="px-3 py-2 font-mono text-xs font-medium text-primary">{r.pattern}</td>
                  <td className="px-3 py-2 text-xs text-on-surface-variant">{r.match_type}</td>
                  <td className="px-3 py-2">{r.category_code} · {r.category_name}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setToDelete(r)}
                      aria-label={`Delete rule ${r.pattern}`}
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

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="Delete auto-rule?"
        message={`Remove rule matching "${toDelete?.pattern}"? Existing categorized transactions are not changed.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
