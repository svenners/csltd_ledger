import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.ts';
import { HttpError } from '../types.ts';

export const systemRouter = Router();

const BACKUP_TABLES = [
  'categories',
  'uploaded_statements',
  'transactions',
  'transaction_splits',
  'mapping_rules',
  'imported_duplicates',
  'customers',
  'items',
  'invoices',
  'invoice_items',
  'vat_payments',
  'bank_accounts',
  'settings',
] as const;

// --- Settings ---
systemRouter.get('/settings', (_req, res) => {
  const rows = getDb().prepare('SELECT key, value FROM settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const settings: Record<string, string> = {};
  for (const r of rows) settings[r.key] = r.value;
  res.json(settings);
});

systemRouter.put('/settings', (req, res, next) => {
  try {
    const data = z.record(z.string(), z.string()).parse(req.body);
    const db = getDb();
    const upsert = db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    const save = db.transaction(() => {
      for (const [k, v] of Object.entries(data)) {
        upsert.run(k, v);
      }
    });
    save();
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// --- Full Atomic Backup & Restore ---
// NOTE: Intentionally excludes `users` so restoring a ledger backup never locks out the admin.
systemRouter.get('/backup', (_req, res) => {
  const db = getDb();
  const tables: Record<string, unknown[]> = {};
  for (const table of BACKUP_TABLES) {
    tables[table] = db.prepare(`SELECT * FROM ${table}`).all();
  }
  const payload = {
    version: 2,
    exportedAt: new Date().toISOString(),
    tables,
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="uk-ledger-backup-${new Date().toISOString().slice(0, 10)}.json"`
  );
  res.send(JSON.stringify(payload, null, 2));
});

export function restoreBackupPayload(
  db: ReturnType<typeof getDb>,
  payload: { version?: number; tables?: Record<string, Array<Record<string, unknown>>> }
): Record<string, number> {
  if (!payload || typeof payload !== 'object' || !payload.tables || typeof payload.tables !== 'object') {
    throw new HttpError(400, 'Invalid backup file format.');
  }

  const counts: Record<string, number> = {};
  const reverseTables = [...BACKUP_TABLES].reverse();

  // Disable FK checks during atomic full-table replace, ALWAYS restoring in finally
  db.pragma('foreign_keys = OFF');
  try {
    const runRestore = db.transaction(() => {
      for (const table of reverseTables) {
        if (Array.isArray(payload.tables![table])) {
          db.prepare(`DELETE FROM ${table}`).run();
        }
      }

      for (const table of BACKUP_TABLES) {
        const rows = payload.tables![table];
        if (!Array.isArray(rows)) continue;
        counts[table] = rows.length;
        if (rows.length === 0) continue;

        const tableInfo = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
        const validCols = new Set(tableInfo.map((c) => c.name));
        const cols = Object.keys(rows[0]).filter((c) => validCols.has(c));
        if (cols.length === 0) continue;

        const placeholders = cols.map((c) => `@${c}`).join(', ');
        const stmt = db.prepare(
          `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`
        );
        for (const row of rows) {
          const filtered: Record<string, unknown> = {};
          for (const c of cols) filtered[c] = row[c] ?? null;
          stmt.run(filtered);
        }
      }
    });

    // IMPORTANT: Actually INVOKE the transaction function!
    runRestore();
  } finally {
    db.pragma('foreign_keys = ON');
  }

  return counts;
}

systemRouter.post('/restore', (req, res, next) => {
  try {
    const counts = restoreBackupPayload(getDb(), req.body);
    res.json({ success: true, restored: counts });
  } catch (err) {
    next(err);
  }
});
