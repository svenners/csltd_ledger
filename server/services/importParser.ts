import crypto from 'crypto';
import fs from 'fs';
import { parse } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import type Database from 'better-sqlite3';
import { parseAmountToPence } from './accounting.ts';

export interface ParsedTransactionCandidate {
  date: string; // YYYY-MM-DD
  description: string;
  amount_pence: number;
  reference: string | null;
  suggested_category_id: number | null;
  is_duplicate: boolean;
  matched_transaction_id: number | null;
}

export interface ColumnMapping {
  date: string;
  description: string;
  amount?: string;
  moneyIn?: string;
  moneyOut?: string;
  reference?: string;
}

export function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

/**
 * Normalizes common UK & ISO date formats into YYYY-MM-DD.
 * Handles DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, and DD MMM YYYY.
 */
export function normalizeDate(raw: string | Date | null | undefined): string | null {
  if (!raw) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(raw).trim();
  if (!s) return null;

  // Already ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    return s.slice(0, 10);
  }

  // UK DD/MM/YYYY or DD-MM-YYYY
  const ukMatch = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/.exec(s);
  if (ukMatch) {
    const day = Number(ukMatch[1]);
    const month = Number(ukMatch[2]);
    let year = Number(ukMatch[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD MMM YYYY (e.g., "14 Mar 2026")
  const months: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  };
  const textMatch = /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{2,4})$/.exec(s);
  if (textMatch) {
    const day = String(Number(textMatch[1])).padStart(2, '0');
    const mon = months[textMatch[2].slice(0, 3).toLowerCase()];
    let year = Number(textMatch[3]);
    if (year < 100) year += 2000;
    if (mon) return `${year}-${mon}-${day}`;
  }

  return null;
}

export async function readTabularFile(
  filePath: string,
  format: 'CSV' | 'XLSX'
): Promise<{ headers: string[]; rows: Array<Record<string, string>> }> {
  if (format === 'CSV') {
    const content = fs.readFileSync(filePath, 'utf8');
    const records = parse(content, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
      relax_column_count: true,
    }) as Array<Record<string, string>>;
    const headers = records.length > 0 ? Object.keys(records[0]) : [];
    return { headers, rows: records };
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { headers: [], rows: [] };

  const headers: string[] = [];
  const rows: Array<Record<string, string>> = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      row.eachCell((cell, colNumber) => {
        headers[colNumber - 1] = String(cell.text ?? cell.value ?? '').trim();
      });
      return;
    }
    const obj: Record<string, string> = {};
    let hasValue = false;
    headers.forEach((h, idx) => {
      if (!h) return;
      const cell = row.getCell(idx + 1);
      const val = cell.value;
      let str = '';
      if (val instanceof Date) {
        str = normalizeDate(val) ?? '';
      } else {
        str = String(cell.text ?? val ?? '').trim();
      }
      if (str) hasValue = true;
      obj[h] = str;
    });
    if (hasValue) rows.push(obj);
  });

  return { headers: headers.filter(Boolean), rows };
}

export function autoDetectMapping(headers: string[]): ColumnMapping {
  const find = (patterns: RegExp[]) =>
    headers.find((h) => patterns.some((re) => re.test(h)));

  return {
    date: find([/^date$/i, /transaction.?date/i, /posting.?date/i, /date/i]) || headers[0] || '',
    description:
      find([/description/i, /narrative/i, /memo/i, /details/i, /payee/i, /merchant/i]) ||
      headers[1] ||
      '',
    amount: find([/^amount$/i, /value/i, /gbp/i]),
    moneyIn: find([/money.?in/i, /paid.?in/i, /credit/i, /deposit/i]),
    moneyOut: find([/money.?out/i, /paid.?out/i, /debit/i, /withdrawal/i]),
    reference: find([/reference/i, /^ref$/i, /cheque/i]),
  };
}

export function matchCategoryRule(
  db: Database.Database,
  description: string
): number | null {
  const rules = db
    .prepare('SELECT pattern, category_id, match_type FROM mapping_rules ORDER BY priority ASC, id ASC')
    .all() as Array<{ pattern: string; category_id: number; match_type: string }>;

  const upper = description.toUpperCase();
  for (const r of rules) {
    const pat = r.pattern.toUpperCase().trim();
    if (!pat) continue;
    if (r.match_type === 'exact' && upper === pat) return r.category_id;
    if (r.match_type === 'starts_with' && upper.startsWith(pat)) return r.category_id;
    if (upper.includes(pat)) return r.category_id;
  }
  return null;
}

const BALANCE_SUMMARY_PATTERNS = [
  /\bbalance\s+(brought|carried)\s+forward\b/i,
  /\bbalance\s+(b\/?f|c\/?f|fwd)\b/i,
  /^(opening|closing|previous|brought\s+forward|carried\s+forward)\s+balance\b/i,
  /^balance\s+from\s+previous\s+statement\b/i,
  /^balance\s+to\s+next\s+statement\b/i,
];

export function isBalanceSummaryLine(description: string): boolean {
  const normalized = description.replace(/\s+/g, ' ').trim();
  if (!normalized) return false;
  return BALANCE_SUMMARY_PATTERNS.some((re) => re.test(normalized));
}

export function buildCandidates(
  db: Database.Database,
  rows: Array<Record<string, string>>,
  mapping: ColumnMapping,
  sortCode?: string | null,
  accountNumber?: string | null
): ParsedTransactionCandidate[] {
  const normalizedDesc = (s: string) => s.toUpperCase().replace(/\s+/g, ' ').trim();

  const findExisting = db.prepare(`
    SELECT id, description
    FROM transactions
    WHERE date = ?
      AND amount_pence = ?
      AND (sort_code IS ? OR sort_code = ?)
      AND (account_number IS ? OR account_number = ?)
  `);

  const candidates: ParsedTransactionCandidate[] = [];

  for (const row of rows) {
    const date = normalizeDate(row[mapping.date]);
    const rawDescription = (row[mapping.description] || '').replace(/\s+/g, ' ').trim();
    const reference = mapping.reference ? (row[mapping.reference] || '').replace(/\s+/g, ' ').trim() || null : null;
    if (!date || !rawDescription) continue;

    const description =
      reference && !rawDescription.toLowerCase().includes(reference.toLowerCase())
        ? `${rawDescription} ${reference}`
        : rawDescription;

    if (isBalanceSummaryLine(description)) continue;

    let amountPence: number | null = null;
    if (mapping.amount && row[mapping.amount] !== undefined && row[mapping.amount] !== '') {
      amountPence = parseAmountToPence(row[mapping.amount]);
    } else {
      const inPence = mapping.moneyIn ? parseAmountToPence(row[mapping.moneyIn] || '') : null;
      const outPence = mapping.moneyOut ? parseAmountToPence(row[mapping.moneyOut] || '') : null;
      if (inPence !== null && inPence !== 0) {
        amountPence = Math.abs(inPence);
      } else if (outPence !== null && outPence !== 0) {
        amountPence = -Math.abs(outPence);
      }
    }

    if (amountPence === null || amountPence === 0) continue;

    const existingRows = findExisting.all(
      date,
      amountPence,
      sortCode ?? null,
      sortCode ?? null,
      accountNumber ?? null,
      accountNumber ?? null
    ) as Array<{ id: number; description: string }>;

    const targetNorm = normalizedDesc(description);
    const matched = existingRows.find((e) => normalizedDesc(e.description) === targetNorm);

    candidates.push({
      date,
      description,
      amount_pence: amountPence,
      reference,
      suggested_category_id: matchCategoryRule(db, description),
      is_duplicate: Boolean(matched),
      matched_transaction_id: matched?.id ?? null,
    });
  }

  return candidates;
}
