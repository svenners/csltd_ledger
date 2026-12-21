import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.ts';
import { getDb } from '../db.ts';
import {
  autoDetectMapping,
  buildCandidates,
  matchCategoryRule,
  readTabularFile,
  sha256File,
  type ColumnMapping,
} from '../services/importParser.ts';
import { parseBankPdfWithGemini } from '../services/bankPdfParser.ts';
import { normalizeSortCode } from '../services/accounting.ts';
import { HttpError } from '../types.ts';

export const importsRouter = Router();

const stagingDir = path.join(config.uploadsDir, 'staging');
fs.mkdirSync(stagingDir, { recursive: true });

const ALLOWED_EXTS = new Set(['.csv', '.xlsx', '.pdf']);

const statementUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, stagingDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: config.maxUploadBytes },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      cb(new HttpError(400, 'Only CSV, XLSX, or PDF bank statements are supported.'));
      return;
    }
    cb(null, true);
  },
});

function detectFormat(originalname: string): 'CSV' | 'XLSX' | 'PDF' {
  const ext = path.extname(originalname).toLowerCase();
  if (ext === '.pdf') return 'PDF';
  if (ext === '.xlsx') return 'XLSX';
  return 'CSV';
}

export async function previewStatementFile(params: {
  filePath: string;
  originalname: string;
  mappingJson?: string;
  sortCode?: string | null;
  accountNumber?: string | null;
}) {
  const db = getDb();
  const format = detectFormat(params.originalname);
  const fileHash = sha256File(params.filePath);
  const existingStatement = db
    .prepare('SELECT id, filename, uploaded_at FROM uploaded_statements WHERE file_hash = ?')
    .get(fileHash) as { id: number; filename: string; uploaded_at: string } | undefined;

  if (format === 'PDF') {
    const extracted = await parseBankPdfWithGemini(params.filePath);
    const candidates = extracted.transactions.map((t) => {
      const matched = db
        .prepare(
          'SELECT id FROM transactions WHERE date = ? AND amount_pence = ? AND UPPER(TRIM(description)) = UPPER(TRIM(?))'
        )
        .get(t.date, t.amount_pence, t.description) as { id: number } | undefined;
      return {
        ...t,
        suggested_category_id: matchCategoryRule(db, t.description),
        is_duplicate: Boolean(matched),
        matched_transaction_id: matched?.id ?? null,
      };
    });
    return {
      format,
      filename: path.basename(params.originalname),
      fileHash,
      duplicateStatement: existingStatement ?? null,
      bankName: extracted.bankName,
      sortCode: extracted.sortCode,
      accountNumber: extracted.accountNumber,
      openingBalancePence: extracted.openingBalancePence,
      closingBalancePence: extracted.closingBalancePence,
      reconciliationStatus: extracted.reconciliationStatus,
      candidates,
    };
  }

  const { headers, rows } = await readTabularFile(params.filePath, format);
  let mapping: ColumnMapping = autoDetectMapping(headers);
  if (params.mappingJson && params.mappingJson.trim()) {
    try {
      mapping = JSON.parse(params.mappingJson) as ColumnMapping;
    } catch {
      throw new HttpError(400, 'Invalid column mapping JSON.');
    }
  }

  const candidates = buildCandidates(
    db,
    rows,
    mapping,
    params.sortCode ?? null,
    params.accountNumber ?? null
  );

  return {
    format,
    filename: path.basename(params.originalname),
    fileHash,
    duplicateStatement: existingStatement ?? null,
    headers,
    mapping,
    reconciliationStatus: 'unchecked' as const,
    candidates,
  };
}

importsRouter.post('/imports/preview', statementUpload.single('file'), async (req, res, next) => {
  const file = req.file;
  if (!file) {
    return next(new HttpError(400, 'No file uploaded.'));
  }
  try {
    const sortCode = typeof req.body.sort_code === 'string' ? req.body.sort_code.trim() || null : null;
    const accountNumber =
      typeof req.body.account_number === 'string' ? req.body.account_number.trim() || null : null;
    const preview = await previewStatementFile({
      filePath: file.path,
      originalname: file.originalname,
      mappingJson: typeof req.body.mapping === 'string' ? req.body.mapping : undefined,
      sortCode,
      accountNumber,
    });
    res.json({ ...preview, source: 'upload' });
  } catch (err) {
    next(err);
  } finally {
    fs.rmSync(file.path, { force: true });
  }
});

const commitImportSchema = z.object({
  filename: z.string().min(1).max(255),
  fileFormat: z.enum(['CSV', 'XLSX', 'PDF']),
  source: z.enum(['upload', 'google_drive']).default('upload'),
  driveFileId: z.string().max(120).optional().nullable(),
  driveFileUrl: z.string().url().max(500).optional().nullable(),
  fileHash: z.string().max(128).optional().nullable(),
  bankName: z.string().max(120).optional().nullable(),
  sortCode: z.string().max(20).optional().nullable(),
  accountNumber: z.string().max(20).optional().nullable(),
  openingBalancePence: z.number().int().optional().nullable(),
  closingBalancePence: z.number().int().optional().nullable(),
  reconciliationStatus: z.enum(['unchecked', 'balanced', 'mismatch']).default('unchecked'),
  skipDuplicates: z.boolean().default(true),
  transactions: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        description: z.string().min(1).max(300),
        amount_pence: z.number().int().refine((v) => v !== 0),
        reference: z.string().max(120).nullable().optional(),
        suggested_category_id: z.number().int().nullable().optional(),
        is_duplicate: z.boolean().optional(),
        matched_transaction_id: z.number().int().nullable().optional(),
      })
    )
    .min(1),
});

importsRouter.post('/imports/commit', (req, res, next) => {
  try {
    const data = commitImportSchema.parse(req.body);
    const db = getDb();

    const dates = data.transactions.map((t) => t.date).sort();
    const periodStart = dates[0] ?? null;
    const periodEnd = dates[dates.length - 1] ?? null;

    let importedCount = 0;
    let duplicateCount = 0;

    const normalizedSort = normalizeSortCode(data.sortCode);
    const trimmedAccount = data.accountNumber?.trim() || null;

    const commit = db.transaction(() => {
      const stmtInfo = db
        .prepare(
          `INSERT INTO uploaded_statements
           (filename, file_format, source, drive_file_id, drive_file_url, file_hash, bank_name, sort_code, account_number,
            period_start, period_end, opening_balance_pence, closing_balance_pence,
            row_count, imported_count, duplicate_count, reconciliation_status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
        )
        .run(
          data.filename,
          data.fileFormat,
          data.source,
          data.driveFileId ?? null,
          data.driveFileUrl ?? null,
          data.fileHash ?? null,
          data.bankName ?? null,
          normalizedSort,
          trimmedAccount,
          periodStart,
          periodEnd,
          data.openingBalancePence ?? null,
          data.closingBalancePence ?? null,
          data.transactions.length,
          data.reconciliationStatus
        );
      const statementId = Number(stmtInfo.lastInsertRowid);

      const insTx = db.prepare(
        `INSERT INTO transactions
         (date, description, amount_pence, category_id, is_reviewed, reference, bank_name, sort_code, account_number, statement_id)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
      );
      const insDup = db.prepare(
        `INSERT INTO imported_duplicates
         (date, description, amount_pence, bank_name, sort_code, account_number, statement_id, matched_transaction_id, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
      );

      for (const tx of data.transactions) {
        if (tx.is_duplicate && data.skipDuplicates) {
          insDup.run(
            tx.date,
            tx.description,
            tx.amount_pence,
            data.bankName ?? null,
            normalizedSort,
            trimmedAccount,
            statementId,
            tx.matched_transaction_id ?? null
          );
          duplicateCount += 1;
        } else {
          insTx.run(
            tx.date,
            tx.description,
            tx.amount_pence,
            tx.suggested_category_id ?? null,
            tx.reference ?? null,
            data.bankName ?? null,
            normalizedSort,
            trimmedAccount,
            statementId
          );
          importedCount += 1;
        }
      }

      db.prepare(
        'UPDATE uploaded_statements SET imported_count = ?, duplicate_count = ? WHERE id = ?'
      ).run(importedCount, duplicateCount, statementId);

      return statementId;
    });

    const statementId = commit();
    res.status(201).json({ statementId, importedCount, duplicateCount });
  } catch (err) {
    next(err);
  }
});

// --- Statement Register ---
importsRouter.get('/statements', (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const db = getDb();
  const baseSelect = `
    SELECT s.*,
           COALESCE(ba.name, s.bank_name) AS bank_name,
           (SELECT COUNT(*) FROM transactions t WHERE t.statement_id = s.id) AS linked_tx_count
    FROM uploaded_statements s
    LEFT JOIN bank_accounts ba
      ON ba.sort_code = s.sort_code AND ba.account_number = s.account_number
  `;
  const rows = search
    ? db
        .prepare(
          `${baseSelect}
           WHERE s.filename LIKE ?
              OR COALESCE(ba.name, s.bank_name, '') LIKE ?
              OR COALESCE(s.sort_code, '') LIKE ?
              OR COALESCE(s.account_number, '') LIKE ?
           ORDER BY s.uploaded_at DESC`
        )
        .all(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`)
    : db.prepare(`${baseSelect} ORDER BY s.uploaded_at DESC`).all();
  res.json(rows);
});

importsRouter.delete('/statements/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const deleteTransactions =
      req.query.deleteTransactions === 'true' || req.query.deleteTransactions === '1';
    const db = getDb();

    const remove = db.transaction(() => {
      const existing = db.prepare('SELECT id FROM uploaded_statements WHERE id = ?').get(id);
      if (!existing) throw new HttpError(404, 'Statement not found');

      let deletedTransactions = 0;
      if (deleteTransactions) {
        const txDel = db.prepare('DELETE FROM transactions WHERE statement_id = ?').run(id);
        deletedTransactions = txDel.changes;
        db.prepare('DELETE FROM imported_duplicates WHERE statement_id = ?').run(id);
      }

      db.prepare('DELETE FROM uploaded_statements WHERE id = ?').run(id);
      return deletedTransactions;
    });

    const deletedTransactions = remove();
    res.json({ success: true, deletedTransactions });
  } catch (err) {
    next(err);
  }
});

// --- Duplicates Manager ---
importsRouter.get('/duplicates', (_req, res) => {
  const rows = getDb()
    .prepare(
      `SELECT d.*, t.description AS matched_description, t.date AS matched_date
       FROM imported_duplicates d
       LEFT JOIN transactions t ON t.id = d.matched_transaction_id
       WHERE d.status = 'pending'
       ORDER BY d.detected_at DESC`
    )
    .all();
  res.json(rows);
});

importsRouter.post('/duplicates/:id/dismiss', (req, res, next) => {
  try {
    const info = getDb()
      .prepare("UPDATE imported_duplicates SET status = 'dismissed' WHERE id = ?")
      .run(Number(req.params.id));
    if (info.changes === 0) throw new HttpError(404, 'Duplicate record not found');
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

importsRouter.post('/duplicates/:id/import', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const db = getDb();
    const dup = db.prepare('SELECT * FROM imported_duplicates WHERE id = ?').get(id) as
      | {
          id: number;
          date: string;
          description: string;
          amount_pence: number;
          bank_name: string | null;
          sort_code: string | null;
          account_number: string | null;
          statement_id: number | null;
        }
      | undefined;
    if (!dup) throw new HttpError(404, 'Duplicate record not found');

    const move = db.transaction(() => {
      db.prepare(
        `INSERT INTO transactions (date, description, amount_pence, category_id, is_reviewed, bank_name, sort_code, account_number, statement_id)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`
      ).run(
        dup.date,
        dup.description,
        dup.amount_pence,
        matchCategoryRule(db, dup.description),
        dup.bank_name,
        dup.sort_code,
        dup.account_number,
        dup.statement_id
      );
      db.prepare("UPDATE imported_duplicates SET status = 'imported' WHERE id = ?").run(id);
    });
    move();

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
