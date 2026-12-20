import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.ts';
import { getDb } from '../db.ts';
import {
  calculatePnl,
  calculateVatSummary,
  getVatBoxLines,
} from '../services/accounting.ts';
import { HttpError } from '../types.ts';

export const reportsRouter = Router();

const receiptsDir = path.join(config.uploadsDir, 'receipts');
fs.mkdirSync(receiptsDir, { recursive: true });

const ALLOWED_RECEIPT_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const receiptUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, receiptsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: config.maxUploadBytes },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_RECEIPT_MIMES.has(file.mimetype)) {
      cb(new HttpError(400, 'Only PDF, PNG, JPEG, or WebP receipts are allowed.'));
      return;
    }
    cb(null, true);
  },
});

const dateRangeSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

reportsRouter.get('/reports/pnl', (req, res, next) => {
  try {
    const { startDate, endDate } = dateRangeSchema.parse(req.query);
    res.json(calculatePnl(getDb(), startDate, endDate));
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/reports/vat', (req, res, next) => {
  try {
    const { startDate, endDate } = dateRangeSchema.parse(req.query);
    const db = getDb();
    const summary = calculateVatSummary(db, startDate, endDate);
    const payments = db
      .prepare('SELECT * FROM vat_payments WHERE period_start = ? AND period_end = ? ORDER BY payment_date DESC')
      .all(startDate, endDate);
    res.json({ ...summary, payments });
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/reports/vat-box-lines', (req, res, next) => {
  try {
    const { startDate, endDate } = dateRangeSchema.parse(req.query);
    const box = Number(req.query.box);
    if (!Number.isInteger(box) || box < 1 || box > 9) {
      throw new HttpError(400, 'Box must be an integer between 1 and 9.');
    }
    res.json(getVatBoxLines(getDb(), startDate, endDate, box));
  } catch (err) {
    next(err);
  }
});

// --- VAT Payments & Secure Receipts ---
reportsRouter.get('/vat-payments', (_req, res) => {
  res.json(
    getDb()
      .prepare('SELECT * FROM vat_payments ORDER BY period_end DESC, payment_date DESC')
      .all()
  );
});

const vatPaymentSchema = z.object({
  period_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  period_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount_pence: z.coerce.number().int(),
  payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reference: z.string().max(120).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

reportsRouter.post('/vat-payments', receiptUpload.single('receipt'), (req, res, next) => {
  try {
    const data = vatPaymentSchema.parse(req.body);
    const file = req.file;
    const info = getDb()
      .prepare(
        `INSERT INTO vat_payments
         (period_start, period_end, amount_pence, payment_date, reference, notes,
          receipt_filename, receipt_mime, receipt_size, receipt_path)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        data.period_start,
        data.period_end,
        data.amount_pence,
        data.payment_date,
        data.reference ?? null,
        data.notes ?? null,
        file ? path.basename(file.originalname) : null,
        file ? file.mimetype : null,
        file ? file.size : null,
        file ? file.filename : null
      );
    res.status(201).json(getDb().prepare('SELECT * FROM vat_payments WHERE id = ?').get(info.lastInsertRowid));
  } catch (err) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    next(err);
  }
});

reportsRouter.get('/vat-payments/:id/receipt', (req, res, next) => {
  try {
    const row = getDb()
      .prepare('SELECT receipt_filename, receipt_mime, receipt_path FROM vat_payments WHERE id = ?')
      .get(Number(req.params.id)) as
      | { receipt_filename: string | null; receipt_mime: string | null; receipt_path: string | null }
      | undefined;

    if (!row || !row.receipt_path) throw new HttpError(404, 'Receipt not found');

    // Prevent path traversal by resolving strictly inside receiptsDir
    const safeName = path.basename(row.receipt_path);
    const fullPath = path.join(receiptsDir, safeName);
    if (!fs.existsSync(fullPath)) throw new HttpError(404, 'Receipt file missing on disk');

    const safeMime =
      row.receipt_mime && ALLOWED_RECEIPT_MIMES.has(row.receipt_mime)
        ? row.receipt_mime
        : 'application/octet-stream';

    res.setHeader('Content-Type', safeMime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(row.receipt_filename || safeName)}"`
    );
    res.sendFile(fullPath);
  } catch (err) {
    next(err);
  }
});

reportsRouter.delete('/vat-payments/:id', (req, res, next) => {
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT receipt_path FROM vat_payments WHERE id = ?')
      .get(Number(req.params.id)) as { receipt_path: string | null } | undefined;
    if (!row) throw new HttpError(404, 'VAT payment not found');
    db.prepare('DELETE FROM vat_payments WHERE id = ?').run(Number(req.params.id));
    if (row.receipt_path) {
      fs.rmSync(path.join(receiptsDir, path.basename(row.receipt_path)), { force: true });
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
