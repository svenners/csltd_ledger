import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.ts';
import { HttpError } from '../types.ts';

export const invoicesRouter = Router();

// --- Customers ---
const customerSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().email().or(z.literal('')).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  company_number: z.string().max(20).optional().nullable(),
  vat_number: z.string().max(30).optional().nullable(),
  payment_terms_days: z.number().int().min(0).max(365).default(30),
});

invoicesRouter.get('/customers', (_req, res) => {
  res.json(getDb().prepare('SELECT * FROM customers ORDER BY name ASC').all());
});

invoicesRouter.post('/customers', (req, res, next) => {
  try {
    const data = customerSchema.parse(req.body);
    const info = getDb()
      .prepare(
        `INSERT INTO customers (name, email, phone, address, company_number, vat_number, payment_terms_days)
         VALUES (@name, @email, @phone, @address, @company_number, @vat_number, @payment_terms_days)`
      )
      .run({
        ...data,
        email: data.email || null,
        phone: data.phone || null,
        address: data.address || null,
        company_number: data.company_number || null,
        vat_number: data.vat_number || null,
      });
    res.status(201).json(getDb().prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    next(err);
  }
});

invoicesRouter.put('/customers/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const data = customerSchema.parse(req.body);
    const info = getDb()
      .prepare(
        `UPDATE customers
         SET name = @name, email = @email, phone = @phone, address = @address,
             company_number = @company_number, vat_number = @vat_number,
             payment_terms_days = @payment_terms_days
         WHERE id = @id`
      )
      .run({
        ...data,
        id,
        email: data.email || null,
        phone: data.phone || null,
        address: data.address || null,
        company_number: data.company_number || null,
        vat_number: data.vat_number || null,
      });
    if (info.changes === 0) throw new HttpError(404, 'Customer not found');
    res.json(getDb().prepare('SELECT * FROM customers WHERE id = ?').get(id));
  } catch (err) {
    next(err);
  }
});

invoicesRouter.delete('/customers/:id', (req, res, next) => {
  try {
    const info = getDb().prepare('DELETE FROM customers WHERE id = ?').run(Number(req.params.id));
    if (info.changes === 0) throw new HttpError(404, 'Customer not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// --- Items ---
const itemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(400).optional().nullable(),
  unit_price_pence: z.number().int().min(0),
  vat_rate: z.number().min(0).max(100).default(20),
  category_id: z.number().int().nullable().optional(),
});

invoicesRouter.get('/items', (_req, res) => {
  res.json(getDb().prepare('SELECT * FROM items ORDER BY name ASC').all());
});

invoicesRouter.post('/items', (req, res, next) => {
  try {
    const data = itemSchema.parse(req.body);
    const info = getDb()
      .prepare(
        `INSERT INTO items (name, description, unit_price_pence, vat_rate, category_id)
         VALUES (@name, @description, @unit_price_pence, @vat_rate, @category_id)`
      )
      .run({ ...data, description: data.description ?? null, category_id: data.category_id ?? null });
    res.status(201).json(getDb().prepare('SELECT * FROM items WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    next(err);
  }
});

invoicesRouter.delete('/items/:id', (req, res, next) => {
  try {
    const info = getDb().prepare('DELETE FROM items WHERE id = ?').run(Number(req.params.id));
    if (info.changes === 0) throw new HttpError(404, 'Item not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// --- Invoices ---
// IMPORTANT: Register /invoices/next-number BEFORE /invoices/:id to prevent route shadowing!
invoicesRouter.get('/invoices/next-number', (_req, res) => {
  const db = getDb();
  const prefix =
    (db.prepare("SELECT value FROM settings WHERE key = 'invoice_prefix'").get() as { value: string } | undefined)
      ?.value || 'INV';
  const nextNum =
    (db.prepare("SELECT value FROM settings WHERE key = 'invoice_next_number'").get() as { value: string } | undefined)
      ?.value || '1001';
  res.json({ invoice_number: `${prefix}-${nextNum}` });
});

invoicesRouter.get('/invoices', (_req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT i.*, c.name AS customer_name
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       ORDER BY i.issue_date DESC, i.id DESC`
    )
    .all();
  res.json(rows);
});

invoicesRouter.get('/invoices/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new HttpError(400, 'Invalid invoice ID');
    const db = getDb();
    const invoice = db
      .prepare(
        `SELECT i.*, c.name AS customer_name, c.email AS customer_email, c.address AS customer_address,
                c.vat_number AS customer_vat_number
         FROM invoices i
         JOIN customers c ON c.id = i.customer_id
         WHERE i.id = ?`
      )
      .get(id);
    if (!invoice) throw new HttpError(404, 'Invoice not found');
    const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC').all(id);
    res.json({ ...(invoice as object), items });
  } catch (err) {
    next(err);
  }
});

const invoiceSchema = z.object({
  invoice_number: z.string().trim().min(1).max(60),
  customer_id: z.number().int(),
  issue_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().max(1000).optional().nullable(),
  items: z
    .array(
      z.object({
        item_id: z.number().int().nullable().optional(),
        description: z.string().trim().min(1).max(300),
        quantity: z.number().positive(),
        unit_price_pence: z.number().int().min(0),
        vat_rate: z.number().min(0).max(100),
      })
    )
    .min(1),
});

invoicesRouter.post('/invoices', (req, res, next) => {
  try {
    const data = invoiceSchema.parse(req.body);
    const db = getDb();

    let subtotalPence = 0;
    let vatPence = 0;

    const computedItems = data.items.map((line) => {
      const lineNetPence = Math.round(line.quantity * line.unit_price_pence);
      const lineVatPence = Math.round((lineNetPence * line.vat_rate) / 100);
      const lineTotalPence = lineNetPence + lineVatPence;
      subtotalPence += lineNetPence;
      vatPence += lineVatPence;
      return { ...line, lineNetPence, lineVatPence, lineTotalPence };
    });

    const totalPence = subtotalPence + vatPence;

    const create = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO invoices (invoice_number, customer_id, issue_date, due_date, status, subtotal_pence, vat_pence, total_pence, notes)
           VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?)`
        )
        .run(
          data.invoice_number,
          data.customer_id,
          data.issue_date,
          data.due_date,
          subtotalPence,
          vatPence,
          totalPence,
          data.notes ?? null
        );
      const invoiceId = Number(info.lastInsertRowid);
      const insLine = db.prepare(
        `INSERT INTO invoice_items
         (invoice_id, item_id, description, quantity, unit_price_pence, vat_rate, line_net_pence, line_vat_pence, line_total_pence)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const l of computedItems) {
        insLine.run(
          invoiceId,
          l.item_id ?? null,
          l.description,
          l.quantity,
          l.unit_price_pence,
          l.vat_rate,
          l.lineNetPence,
          l.lineVatPence,
          l.lineTotalPence
        );
      }

      // Bump next invoice number
      const numMatch = /(\d+)$/.exec(data.invoice_number);
      if (numMatch) {
        const nextVal = String(Number(numMatch[1]) + 1);
        db.prepare(
          "INSERT INTO settings (key, value) VALUES ('invoice_next_number', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
        ).run(nextVal);
      }
      return invoiceId;
    });

    const id = create();
    res.status(201).json(db.prepare('SELECT * FROM invoices WHERE id = ?').get(id));
  } catch (err) {
    next(err);
  }
});

invoicesRouter.patch('/invoices/:id/status', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { status } = z
      .object({ status: z.enum(['draft', 'sent', 'paid', 'overdue', 'void']) })
      .parse(req.body);
    const info = getDb().prepare('UPDATE invoices SET status = ? WHERE id = ?').run(status, id);
    if (info.changes === 0) throw new HttpError(404, 'Invoice not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

invoicesRouter.delete('/invoices/:id', (req, res, next) => {
  try {
    const info = getDb().prepare('DELETE FROM invoices WHERE id = ?').run(Number(req.params.id));
    if (info.changes === 0) throw new HttpError(404, 'Invoice not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
