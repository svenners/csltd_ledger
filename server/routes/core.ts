import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.ts';
import { calculatePnl, calculateVatSummary, normalizeSortCode } from '../services/accounting.ts';
import { HttpError } from '../types.ts';

export const coreRouter = Router();

const vatTreatmentEnum = z.enum([
  'STANDARD',
  'REDUCED',
  'ZERO',
  'EXEMPT',
  'REVERSE_CHARGE',
  'OUTSIDE_SCOPE',
]);

// --- Categories ---
const categorySchema = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(120),
  type: z.enum(['Income', 'Expense', 'Asset', 'Liability', 'Equity']),
  default_vat: z.number().min(0).max(100),
  vat_treatment: vatTreatmentEnum,
  description: z.string().max(400).optional().nullable(),
});

coreRouter.get('/categories', (_req, res) => {
  const rows = getDb().prepare('SELECT * FROM categories ORDER BY code ASC').all();
  res.json(rows);
});

coreRouter.post('/categories', (req, res, next) => {
  try {
    const data = categorySchema.parse(req.body);
    const info = getDb()
      .prepare(
        `INSERT INTO categories (code, name, type, default_vat, vat_treatment, description)
         VALUES (@code, @name, @type, @default_vat, @vat_treatment, @description)`
      )
      .run({ ...data, description: data.description ?? null });
    const row = getDb().prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(row);
  } catch (err) {
    next(err);
  }
});

coreRouter.put('/categories/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const data = categorySchema.parse(req.body);
    const info = getDb()
      .prepare(
        `UPDATE categories
         SET code = @code, name = @name, type = @type, default_vat = @default_vat,
             vat_treatment = @vat_treatment, description = @description
         WHERE id = @id`
      )
      .run({ ...data, description: data.description ?? null, id });
    if (info.changes === 0) throw new HttpError(404, 'Category not found');
    res.json(getDb().prepare('SELECT * FROM categories WHERE id = ?').get(id));
  } catch (err) {
    next(err);
  }
});

coreRouter.delete('/categories/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const info = getDb().prepare('DELETE FROM categories WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 'Category not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// --- Dashboard Stats & Bank Balances ---
coreRouter.get('/stats', (req, res) => {
  const db = getDb();
  const now = new Date();
  const startDate =
    typeof req.query.startDate === 'string' && req.query.startDate
      ? req.query.startDate
      : `${now.getFullYear()}-01-01`;
  const endDate =
    typeof req.query.endDate === 'string' && req.query.endDate
      ? req.query.endDate
      : `${now.getFullYear()}-12-31`;

  const pnl = calculatePnl(db, startDate, endDate);
  const vat = calculateVatSummary(db, startDate, endDate);

  const txStats = db
    .prepare(
      `SELECT
         COUNT(*) AS totalCount,
         SUM(CASE WHEN category_id IS NULL THEN 1 ELSE 0 END) AS uncategorizedCount,
         SUM(CASE WHEN is_reviewed = 0 THEN 1 ELSE 0 END) AS unreviewedCount
       FROM transactions
       WHERE date >= ? AND date <= ?`
    )
    .get(startDate, endDate) as {
    totalCount: number;
    uncategorizedCount: number | null;
    unreviewedCount: number | null;
  };

  const pendingDuplicates = (
    db.prepare("SELECT COUNT(*) AS c FROM imported_duplicates WHERE status = 'pending'").get() as {
      c: number;
    }
  ).c;

  const invoiceStats = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status IN ('sent', 'overdue') THEN total_pence ELSE 0 END), 0) AS unpaidInvoicesPence,
         SUM(CASE WHEN status = 'overdue' THEN 1 ELSE 0 END) AS overdueCount
       FROM invoices`
    )
    .get() as { unpaidInvoicesPence: number; overdueCount: number | null };

  // Monthly cashflow series using signed amounts (refund-safe)
  const monthly = db
    .prepare(
      `SELECT
         substr(date, 1, 7) AS month,
         COALESCE(SUM(CASE WHEN amount_pence > 0 THEN amount_pence ELSE 0 END), 0) AS inflow_pence,
         COALESCE(SUM(CASE WHEN amount_pence < 0 THEN -amount_pence ELSE 0 END), 0) AS outflow_pence
       FROM transactions
       WHERE date >= ? AND date <= ?
       GROUP BY substr(date, 1, 7)
       ORDER BY month ASC`
    )
    .all(startDate, endDate);

  res.json({
    period: { startDate, endDate },
    totalIncomeNetPence: pnl.totalIncomeNetPence,
    totalExpenseNetPence: pnl.totalExpenseNetPence,
    netProfitPence: pnl.netProfitPence,
    netVatDuePence: vat.box5,
    totalTransactions: txStats.totalCount,
    uncategorizedCount: txStats.uncategorizedCount ?? 0,
    unreviewedCount: txStats.unreviewedCount ?? 0,
    pendingDuplicates,
    unpaidInvoicesPence: invoiceStats.unpaidInvoicesPence,
    overdueInvoicesCount: invoiceStats.overdueCount ?? 0,
    monthlyCashflow: monthly,
  });
});

coreRouter.get('/bank-balances', (_req, res) => {
  const db = getDb();
  const accounts = db.prepare('SELECT * FROM bank_accounts ORDER BY name ASC').all() as Array<{
    id: number;
    name: string;
    sort_code: string;
    account_number: string;
    opening_balance_pence: number;
    as_of_date: string;
  }>;

  // Strictly AFTER as_of_date (`date > ?`) to avoid double-counting opening-day transactions!
  const sumAfter = db.prepare(
    `SELECT COALESCE(SUM(amount_pence), 0) AS total
     FROM transactions
     WHERE sort_code = ? AND account_number = ? AND date > ?`
  );

  const balances = accounts.map((acc) => {
    const delta = (sumAfter.get(acc.sort_code, acc.account_number, acc.as_of_date) as {
      total: number;
    }).total;
    return {
      ...acc,
      movement_since_opening_pence: delta,
      current_balance_pence: acc.opening_balance_pence + delta,
    };
  });

  res.json(balances);
});

const bankAccountSchema = z.object({
  name: z.string().trim().min(1).max(120),
  sort_code: z.string().trim().min(6).max(12),
  account_number: z.string().trim().min(6).max(16),
  opening_balance_pence: z.number().int(),
  as_of_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

coreRouter.post('/bank-accounts', (req, res, next) => {
  try {
    const data = bankAccountSchema.parse(req.body);
    const normalizedSort = data.sort_code.replace(/[\s-]/g, '');
    const formattedSort =
      normalizedSort.length === 6
        ? `${normalizedSort.slice(0, 2)}-${normalizedSort.slice(2, 4)}-${normalizedSort.slice(4, 6)}`
        : data.sort_code;
    const db = getDb();
    db.prepare(
      `INSERT INTO bank_accounts (name, sort_code, account_number, opening_balance_pence, as_of_date)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(sort_code, account_number) DO UPDATE SET
         name = excluded.name,
         opening_balance_pence = excluded.opening_balance_pence,
         as_of_date = excluded.as_of_date`
    ).run(data.name, formattedSort, data.account_number, data.opening_balance_pence, data.as_of_date);
    res.status(201).json({ success: true });
  } catch (err) {
    next(err);
  }
});

coreRouter.put('/bank-accounts/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const data = bankAccountSchema.parse(req.body);
    const normalizedSort = data.sort_code.replace(/[\s-]/g, '');
    const formattedSort =
      normalizedSort.length === 6
        ? `${normalizedSort.slice(0, 2)}-${normalizedSort.slice(2, 4)}-${normalizedSort.slice(4, 6)}`
        : data.sort_code;
    const info = getDb()
      .prepare(
        `UPDATE bank_accounts
         SET name = ?, sort_code = ?, account_number = ?, opening_balance_pence = ?, as_of_date = ?
         WHERE id = ?`
      )
      .run(data.name, formattedSort, data.account_number, data.opening_balance_pence, data.as_of_date, id);
    if (info.changes === 0) throw new HttpError(404, 'Bank account not found');
    res.json(getDb().prepare('SELECT * FROM bank_accounts WHERE id = ?').get(id));
  } catch (err) {
    next(err);
  }
});

coreRouter.delete('/bank-accounts/:id', (req, res, next) => {
  try {
    const info = getDb().prepare('DELETE FROM bank_accounts WHERE id = ?').run(Number(req.params.id));
    if (info.changes === 0) throw new HttpError(404, 'Bank account not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// --- Transactions ---
function buildTransactionWhere(query: Record<string, unknown>): {
  whereSql: string;
  params: unknown[];
} {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (typeof query.search === 'string' && query.search.trim()) {
    clauses.push('(t.description LIKE ? OR COALESCE(t.reference, \'\') LIKE ? OR COALESCE(t.notes, \'\') LIKE ?)');
    const like = `%${query.search.trim()}%`;
    params.push(like, like, like);
  }
  if (typeof query.bankSearch === 'string' && query.bankSearch.trim()) {
    clauses.push(
      '(COALESCE(t.bank_name, \'\') LIKE ? OR COALESCE(t.sort_code, \'\') LIKE ? OR COALESCE(t.account_number, \'\') LIKE ?)'
    );
    const like = `%${query.bankSearch.trim()}%`;
    params.push(like, like, like);
  }
  if (query.status === 'uncategorized') {
    clauses.push('t.category_id IS NULL');
  } else if (query.status === 'categorized') {
    clauses.push('t.category_id IS NOT NULL');
  } else if (query.status === 'unreviewed' || query.status === 'pending') {
    clauses.push('t.is_reviewed = 0');
  } else if (query.status === 'reviewed') {
    clauses.push('t.is_reviewed = 1');
  }
  if (typeof query.account === 'string' && query.account.trim() && query.account !== 'all') {
    const acc = query.account.trim();
    if (acc === 'none') {
      clauses.push('(COALESCE(t.sort_code, \'\') = \'\' AND COALESCE(t.account_number, \'\') = \'\' AND COALESCE(t.bank_name, \'\') = \'\')');
    } else if (acc.includes('|')) {
      const [sortCode, accountNumber] = acc.split('|');
      clauses.push('(COALESCE(t.sort_code, \'\') = ? AND COALESCE(t.account_number, \'\') = ?)');
      params.push(sortCode, accountNumber);
    } else {
      clauses.push('t.bank_name = ?');
      params.push(acc);
    }
  }
  if (typeof query.year === 'string' && /^\d{4}$/.test(query.year.trim())) {
    clauses.push("strftime('%Y', t.date) = ?");
    params.push(query.year.trim());
  }
  if (typeof query.month === 'string' && /^(0?[1-9]|1[0-2])$/.test(query.month.trim())) {
    clauses.push("strftime('%m', t.date) = ?");
    params.push(query.month.trim().padStart(2, '0'));
  }
  if (typeof query.statementId === 'string' && query.statementId.trim() && query.statementId !== 'all') {
    if (query.statementId === 'none') {
      clauses.push('t.statement_id IS NULL');
    } else {
      const sid = Number(query.statementId);
      if (Number.isInteger(sid)) {
        clauses.push('t.statement_id = ?');
        params.push(sid);
      }
    }
  }
  if (typeof query.categoryId === 'string' && query.categoryId && query.categoryId !== 'all') {
    if (query.categoryId === 'none') {
      clauses.push('t.category_id IS NULL');
    } else {
      clauses.push('t.category_id = ?');
      params.push(Number(query.categoryId));
    }
  }
  if (typeof query.startDate === 'string' && query.startDate) {
    clauses.push('t.date >= ?');
    params.push(query.startDate);
  }
  if (typeof query.endDate === 'string' && query.endDate) {
    clauses.push('t.date <= ?');
    params.push(query.endDate);
  }
  if (query.direction === 'in') {
    clauses.push('t.amount_pence > 0');
  } else if (query.direction === 'out') {
    clauses.push('t.amount_pence < 0');
  }

  return {
    whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

const SORT_ALLOWLIST: Record<string, string> = {
  date: 't.date',
  description: 't.description',
  amount_pence: 't.amount_pence',
  category: 'c.code',
  bank_name: 't.bank_name',
};

coreRouter.get('/transactions/filter-options', (_req, res) => {
  const db = getDb();
  const accounts = db
    .prepare(
      `SELECT DISTINCT
         COALESCE(ba.name, t.bank_name, '') AS bank_name,
         COALESCE(t.sort_code, '') AS sort_code,
         COALESCE(t.account_number, '') AS account_number
       FROM transactions t
       LEFT JOIN bank_accounts ba
         ON ba.sort_code = t.sort_code AND ba.account_number = t.account_number
       WHERE COALESCE(t.bank_name, '') != '' OR COALESCE(t.sort_code, '') != '' OR COALESCE(t.account_number, '') != ''
       ORDER BY bank_name ASC, sort_code ASC, account_number ASC`
    )
    .all() as Array<{ bank_name: string; sort_code: string; account_number: string }>;

  const years = (
    db
      .prepare("SELECT DISTINCT strftime('%Y', date) AS year FROM transactions WHERE date IS NOT NULL ORDER BY year DESC")
      .all() as Array<{ year: string }>
  )
    .map((r) => r.year)
    .filter(Boolean);

  const statements = db
    .prepare('SELECT id, filename, period_start, period_end FROM uploaded_statements ORDER BY uploaded_at DESC')
    .all();

  res.json({
    accounts: accounts.map((a) => ({
      value: a.sort_code || a.account_number ? `${a.sort_code}|${a.account_number}` : a.bank_name,
      label: [
        a.bank_name || 'Bank Account',
        a.sort_code && a.account_number ? `${a.sort_code} / ${a.account_number}` : a.sort_code || a.account_number,
      ]
        .filter(Boolean)
        .join(' · '),
      ...a,
    })),
    years,
    statements,
  });
});

coreRouter.get('/transactions', (req, res) => {
  const db = getDb();
  const { whereSql, params } = buildTransactionWhere(req.query as Record<string, unknown>);
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(10, Number(req.query.pageSize) || 50));
  const offset = (page - 1) * pageSize;

  const sortBy = SORT_ALLOWLIST[String(req.query.sortBy || 'date')] ?? 't.date';
  const sortOrder = String(req.query.sortOrder || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM transactions t ${whereSql}`)
    .get(...params) as { total: number };

  const rows = db
    .prepare(
      `SELECT t.*,
              COALESCE(ba.name, t.bank_name) AS bank_name,
              c.code AS category_code, c.name AS category_name, c.type AS category_type,
              COALESCE(t.vat_rate, c.default_vat, 0) AS effective_vat_rate,
              COALESCE(t.vat_treatment, c.vat_treatment, 'OUTSIDE_SCOPE') AS effective_vat_treatment,
              s.filename AS statement_filename,
              s.drive_file_url AS statement_drive_file_url
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN bank_accounts ba
         ON ba.sort_code = t.sort_code AND ba.account_number = t.account_number
       LEFT JOIN uploaded_statements s ON s.id = t.statement_id
       ${whereSql}
       ORDER BY ${sortBy} ${sortOrder}, t.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, offset) as Array<{ id: number } & Record<string, unknown>>;

  // Attach splits in one query
  const txIds = rows.map((r) => r.id);
  const splitsByTx = new Map<number, unknown[]>();
  if (txIds.length > 0) {
    const placeholders = txIds.map(() => '?').join(',');
    const splits = db
      .prepare(
        `SELECT s.*, c.code AS category_code, c.name AS category_name
         FROM transaction_splits s
         JOIN categories c ON c.id = s.category_id
         WHERE s.transaction_id IN (${placeholders})
         ORDER BY s.id ASC`
      )
      .all(...txIds) as Array<{ transaction_id: number }>;
    for (const s of splits) {
      const list = splitsByTx.get(s.transaction_id) ?? [];
      list.push(s);
      splitsByTx.set(s.transaction_id, list);
    }
  }

  res.json({
    data: rows.map((r) => ({ ...r, splits: splitsByTx.get(r.id) ?? [] })),
    pagination: {
      page,
      pageSize,
      total: totalRow.total,
      totalPages: Math.max(1, Math.ceil(totalRow.total / pageSize)),
    },
  });
});

const createTxSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(1).max(300),
  amount_pence: z.number().int().refine((v) => v !== 0, 'Amount cannot be zero'),
  category_id: z.number().int().nullable().optional(),
  vat_rate: z.number().min(0).max(100).nullable().optional(),
  vat_treatment: vatTreatmentEnum.nullable().optional(),
  reference: z.string().max(120).nullable().optional(),
  bank_name: z.string().max(120).nullable().optional(),
  sort_code: z.string().max(20).nullable().optional(),
  account_number: z.string().max(20).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

coreRouter.post('/transactions', (req, res, next) => {
  try {
    const data = createTxSchema.parse(req.body);
    const info = getDb()
      .prepare(
        `INSERT INTO transactions
         (date, description, amount_pence, category_id, vat_rate, vat_treatment, is_reviewed, reference, bank_name, sort_code, account_number, notes)
         VALUES (@date, @description, @amount_pence, @category_id, @vat_rate, @vat_treatment, @is_reviewed, @reference, @bank_name, @sort_code, @account_number, @notes)`
      )
      .run({
        date: data.date,
        description: data.description,
        amount_pence: data.amount_pence,
        category_id: data.category_id ?? null,
        vat_rate: data.vat_rate ?? null,
        vat_treatment: data.vat_treatment ?? null,
        is_reviewed: data.category_id ? 1 : 0,
        reference: data.reference ?? null,
        bank_name: data.bank_name ?? null,
        sort_code: normalizeSortCode(data.sort_code),
        account_number: data.account_number?.trim() || null,
        notes: data.notes ?? null,
      });
    res.status(201).json(getDb().prepare('SELECT * FROM transactions WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    next(err);
  }
});

const categorizeSchema = z.object({
  category_id: z.number().int().nullable(),
  vat_rate: z.number().min(0).max(100).nullable().optional(),
  vat_treatment: vatTreatmentEnum.nullable().optional(),
  is_reviewed: z.boolean().optional(),
  notes: z.string().max(500).nullable().optional(),
  splits: z
    .array(
      z.object({
        category_id: z.number().int(),
        amount_pence: z.number().int().refine((v) => v !== 0),
        vat_rate: z.number().min(0).max(100),
        vat_treatment: vatTreatmentEnum,
        description: z.string().max(300).optional().nullable(),
      })
    )
    .optional(),
});

coreRouter.post('/transactions/:id/categorize', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const data = categorizeSchema.parse(req.body);
    const db = getDb();
    const existing = db.prepare('SELECT id, amount_pence FROM transactions WHERE id = ?').get(id) as
      | { id: number; amount_pence: number }
      | undefined;
    if (!existing) throw new HttpError(404, 'Transaction not found');

    if (data.splits && data.splits.length > 0) {
      const splitSum = data.splits.reduce((s, x) => s + x.amount_pence, 0);
      if (splitSum !== existing.amount_pence) {
        throw new HttpError(
          400,
          `Split amounts must sum exactly to ${existing.amount_pence}p (got ${splitSum}p).`
        );
      }
    }

    const update = db.transaction(() => {
      db.prepare(
        `UPDATE transactions
         SET category_id = ?, vat_rate = ?, vat_treatment = ?, is_reviewed = ?, notes = COALESCE(?, notes)
         WHERE id = ?`
      ).run(
        data.category_id,
        data.vat_rate ?? null,
        data.vat_treatment ?? null,
        data.is_reviewed === undefined ? 1 : data.is_reviewed ? 1 : 0,
        data.notes ?? null,
        id
      );

      db.prepare('DELETE FROM transaction_splits WHERE transaction_id = ?').run(id);
      if (data.splits && data.splits.length > 0) {
        const ins = db.prepare(
          `INSERT INTO transaction_splits (transaction_id, category_id, amount_pence, vat_rate, vat_treatment, description)
           VALUES (?, ?, ?, ?, ?, ?)`
        );
        for (const s of data.splits) {
          ins.run(id, s.category_id, s.amount_pence, s.vat_rate, s.vat_treatment, s.description ?? null);
        }
      }
    });
    update();

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

coreRouter.delete('/transactions/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    // transaction_splits cascade via ON DELETE CASCADE
    const info = getDb().prepare('DELETE FROM transactions WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 'Transaction not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

coreRouter.post('/transactions/bulk-delete', (req, res, next) => {
  try {
    const { ids } = z.object({ ids: z.array(z.number().int()).min(1) }).parse(req.body);
    const placeholders = ids.map(() => '?').join(',');
    const info = getDb()
      .prepare(`DELETE FROM transactions WHERE id IN (${placeholders})`)
      .run(...ids);
    res.json({ deleted: info.changes });
  } catch (err) {
    next(err);
  }
});

coreRouter.post('/transactions/filter-delete', (req, res, next) => {
  try {
    const filters = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const { whereSql, params } = buildTransactionWhere(filters);
    const info = getDb().prepare(`DELETE FROM transactions AS t ${whereSql}`).run(...params);
    res.json({ deleted: info.changes });
  } catch (err) {
    next(err);
  }
});

const patchTxSchema = z.object({
  notes: z.string().max(1000).nullable().optional(),
  description: z.string().trim().min(1).max(300).optional(),
  reference: z.string().max(120).nullable().optional(),
  bank_name: z.string().max(120).nullable().optional(),
  sort_code: z.string().max(20).nullable().optional(),
  account_number: z.string().max(20).nullable().optional(),
  is_reviewed: z.boolean().optional(),
});

coreRouter.patch('/transactions/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const data = patchTxSchema.parse(req.body);
    const db = getDb();
    const existing = db.prepare('SELECT id FROM transactions WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Transaction not found');

    const sets: string[] = [];
    const params: unknown[] = [];
    if (data.notes !== undefined) { sets.push('notes = ?'); params.push(data.notes?.trim() || null); }
    if (data.description !== undefined) { sets.push('description = ?'); params.push(data.description); }
    if (data.reference !== undefined) { sets.push('reference = ?'); params.push(data.reference?.trim() || null); }
    if (data.bank_name !== undefined) { sets.push('bank_name = ?'); params.push(data.bank_name?.trim() || null); }
    if (data.sort_code !== undefined) { sets.push('sort_code = ?'); params.push(normalizeSortCode(data.sort_code)); }
    if (data.account_number !== undefined) { sets.push('account_number = ?'); params.push(data.account_number?.trim() || null); }
    if (data.is_reviewed !== undefined) { sets.push('is_reviewed = ?'); params.push(data.is_reviewed ? 1 : 0); }

    if (sets.length > 0) {
      params.push(id);
      db.prepare(`UPDATE transactions SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    }

    res.json(db.prepare('SELECT * FROM transactions WHERE id = ?').get(id));
  } catch (err) {
    next(err);
  }
});

// --- Mapping Rules ---
const ruleSchema = z.object({
  pattern: z.string().trim().min(1).max(120),
  category_id: z.number().int(),
  match_type: z.enum(['contains', 'exact', 'starts_with']).default('contains'),
  description: z.string().max(300).optional().nullable(),
  priority: z.number().int().min(1).max(999).default(100),
});

coreRouter.get('/rules', (_req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT r.*, c.code AS category_code, c.name AS category_name
       FROM mapping_rules r
       JOIN categories c ON c.id = r.category_id
       ORDER BY r.priority ASC, r.pattern ASC`
    )
    .all();
  res.json(rows);
});

coreRouter.post('/rules', (req, res, next) => {
  try {
    const data = ruleSchema.parse(req.body);
    const info = getDb()
      .prepare(
        `INSERT INTO mapping_rules (pattern, category_id, match_type, description, priority)
         VALUES (@pattern, @category_id, @match_type, @description, @priority)`
      )
      .run({ ...data, description: data.description ?? null });
    res.status(201).json(getDb().prepare('SELECT * FROM mapping_rules WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    next(err);
  }
});

coreRouter.put('/rules/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const data = ruleSchema.parse(req.body);
    const info = getDb()
      .prepare(
        `UPDATE mapping_rules
         SET pattern = @pattern, category_id = @category_id, match_type = @match_type,
             description = @description, priority = @priority
         WHERE id = @id`
      )
      .run({ ...data, description: data.description ?? null, id });
    if (info.changes === 0) throw new HttpError(404, 'Rule not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

coreRouter.delete('/rules/:id', (req, res, next) => {
  try {
    const info = getDb().prepare('DELETE FROM mapping_rules WHERE id = ?').run(Number(req.params.id));
    if (info.changes === 0) throw new HttpError(404, 'Rule not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

coreRouter.post('/rules/apply', (req, res, next) => {
  try {
    const { onlyUncategorized = true } = z
      .object({ onlyUncategorized: z.boolean().optional() })
      .parse(req.body ?? {});
    const db = getDb();
    const rules = db
      .prepare('SELECT pattern, category_id, match_type FROM mapping_rules ORDER BY priority ASC, id ASC')
      .all() as Array<{ pattern: string; category_id: number; match_type: string }>;
    const txs = db
      .prepare(
        onlyUncategorized
          ? 'SELECT id, description FROM transactions WHERE category_id IS NULL'
          : 'SELECT id, description FROM transactions'
      )
      .all() as Array<{ id: number; description: string }>;

    const upd = db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?');
    let updated = 0;
    const applyAll = db.transaction(() => {
      for (const tx of txs) {
        const upper = tx.description.toUpperCase();
        for (const r of rules) {
          const pat = r.pattern.toUpperCase().trim();
          const hit =
            (r.match_type === 'exact' && upper === pat) ||
            (r.match_type === 'starts_with' && upper.startsWith(pat)) ||
            (r.match_type === 'contains' && upper.includes(pat));
          if (hit) {
            upd.run(r.category_id, tx.id);
            updated += 1;
            break;
          }
        }
      }
    });
    applyAll();
    res.json({ updated });
  } catch (err) {
    next(err);
  }
});
