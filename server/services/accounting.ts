import type Database from 'better-sqlite3';
import type { EffectiveLedgerLine, VatBoxSummary, VatTreatment, CategoryType } from '../types.ts';

/**
 * Normalizes a UK sort code to XX-XX-XX format when 6 digits are present.
 * Returns null for empty/whitespace-only inputs.
 */
export function normalizeSortCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 6) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4, 6)}`;
  }
  return trimmed;
}

/**
 * Splits a gross amount in signed integer pence into { netPence, vatPence }.
 * Handles negative values (outflows/refunds) symmetrically with exact integer rounding.
 * Guarantees netPence + vatPence === grossPence.
 */
export function splitGrossToNetAndVat(
  grossPence: number,
  vatRate: number
): { netPence: number; vatPence: number } {
  const rate = Number.isFinite(vatRate) && vatRate > 0 ? vatRate : 0;
  if (rate === 0) {
    return { netPence: grossPence, vatPence: 0 };
  }
  const divisor = 1 + rate / 100;
  const netPence = Math.round(grossPence / divisor);
  const vatPence = grossPence - netPence;
  return { netPence, vatPence };
}

/**
 * Converts a pounds decimal string or number (e.g., "12.34", "£1,234.56", "(45.00)", "1.234,56")
 * into exact integer pence. Returns null if unparseable.
 */
export function parseAmountToPence(input: string | number): number | null {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  let raw = String(input).trim();
  if (!raw) return null;

  let negative = false;
  // Parentheses accounting notation: (123.45)
  if (raw.startsWith('(') && raw.endsWith(')')) {
    negative = true;
    raw = raw.slice(1, -1).trim();
  }
  // Trailing DR / CR notation
  if (/\bDR$/i.test(raw)) {
    negative = true;
    raw = raw.replace(/\bDR$/i, '').trim();
  } else if (/\bCR$/i.test(raw)) {
    raw = raw.replace(/\bCR$/i, '').trim();
  }
  // Trailing minus
  if (raw.endsWith('-')) {
    negative = true;
    raw = raw.slice(0, -1).trim();
  }

  // Strip currency symbols and whitespace
  raw = raw.replace(/[£$€\s]/g, '');
  if (raw.startsWith('-')) {
    negative = !negative;
    raw = raw.slice(1);
  } else if (raw.startsWith('+')) {
    raw = raw.slice(1);
  }

  // Handle EU comma decimal format (e.g., "1.234,56") vs UK format ("1,234.56")
  const lastComma = raw.lastIndexOf(',');
  const lastDot = raw.lastIndexOf('.');
  if (lastComma > lastDot && lastComma !== -1) {
    // Comma is the decimal separator
    raw = raw.replace(/\./g, '').replace(',', '.');
  } else {
    // Dot is the decimal separator; commas are thousands separators
    raw = raw.replace(/,/g, '');
  }

  if (!/^\d+(\.\d+)?$/.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const pence = Math.round(num * 100);
  return negative ? -pence : pence;
}

/**
 * Computes HMRC statutory VAT return deadline:
 * 1 calendar month and 7 days after the end of the VAT period.
 * Example: period ending 2026-03-31 -> due 2026-05-07.
 */
export function computeVatFilingDueDate(periodEnd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(periodEnd);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]); // 1-12
  // Due on the 7th of month m + 2 (e.g., March=3 -> May=5)
  const targetMonthIndex = month + 1; // 0-indexed offset: +2 months minus 1 for 0-indexing
  const due = new Date(Date.UTC(year, targetMonthIndex, 7));
  const y = due.getUTCFullYear();
  const m = String(due.getUTCMonth() + 1).padStart(2, '0');
  const d = String(due.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface RawExpandedRow {
  transaction_id: number;
  split_id: number | null;
  date: string;
  description: string;
  gross_pence: number;
  category_id: number | null;
  category_code: string | null;
  category_name: string | null;
  category_type: CategoryType | null;
  effective_vat_rate: number | null;
  effective_vat_treatment: VatTreatment | null;
  reference: string | null;
  bank_name: string | null;
  sort_code: string | null;
  account_number: string | null;
}

/**
 * Single source of truth for effective ledger lines in a date range.
 * Automatically expands transaction_splits (replacing the parent row when splits exist)
 * and preserves signed integer pence for accurate refund/credit-note handling.
 */
export function getEffectiveLedgerLines(
  db: Database.Database,
  startDate: string,
  endDate: string
): EffectiveLedgerLine[] {
  const rows = db
    .prepare(
      `
      SELECT
        t.id AS transaction_id,
        NULL AS split_id,
        t.date,
        t.description,
        t.amount_pence AS gross_pence,
        t.category_id,
        c.code AS category_code,
        c.name AS category_name,
        c.type AS category_type,
        COALESCE(t.vat_rate, c.default_vat, 0) AS effective_vat_rate,
        COALESCE(t.vat_treatment, c.vat_treatment, 'OUTSIDE_SCOPE') AS effective_vat_treatment,
        t.reference,
        t.bank_name,
        t.sort_code,
        t.account_number
      FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.date >= @startDate AND t.date <= @endDate
        AND NOT EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = t.id)

      UNION ALL

      SELECT
        t.id AS transaction_id,
        s.id AS split_id,
        t.date,
        COALESCE(NULLIF(TRIM(s.description), ''), t.description) AS description,
        s.amount_pence AS gross_pence,
        s.category_id,
        c.code AS category_code,
        c.name AS category_name,
        c.type AS category_type,
        s.vat_rate AS effective_vat_rate,
        s.vat_treatment AS effective_vat_treatment,
        t.reference,
        t.bank_name,
        t.sort_code,
        t.account_number
      FROM transaction_splits s
      INNER JOIN transactions t ON t.id = s.transaction_id
      LEFT JOIN categories c ON c.id = s.category_id
      WHERE t.date >= @startDate AND t.date <= @endDate

      ORDER BY date ASC, transaction_id ASC
      `
    )
    .all({ startDate, endDate }) as RawExpandedRow[];

  return rows.map((row) => {
    const treatment = row.effective_vat_treatment ?? 'OUTSIDE_SCOPE';
    const rate =
      treatment === 'ZERO' || treatment === 'EXEMPT' || treatment === 'OUTSIDE_SCOPE'
        ? 0
        : Number(row.effective_vat_rate ?? 0);

    const { netPence, vatPence } = splitGrossToNetAndVat(row.gross_pence, rate);

    return {
      transaction_id: row.transaction_id,
      split_id: row.split_id,
      date: row.date,
      description: row.description,
      gross_pence: row.gross_pence,
      net_pence: netPence,
      vat_pence: vatPence,
      category_id: row.category_id,
      category_code: row.category_code ?? 'UNC',
      category_name: row.category_name ?? 'Uncategorized',
      category_type: row.category_type,
      vat_rate: rate,
      vat_treatment: treatment,
      reference: row.reference,
      bank_name: row.bank_name,
      sort_code: row.sort_code,
      account_number: row.account_number,
    };
  });
}

/**
 * Unified HMRC VAT Box 1–9 calculation using signed integer pence.
 * - Income lines contribute signed net to Box 6 and signed VAT to Box 1 (refunds reduce Box 1 & 6).
 * - Expense lines contribute signed net (negated so positive = expense) to Box 7 (incl. zero-rated & exempt),
 *   and signed VAT to Box 4 (refunds reduce Box 4 & 7).
 * - REVERSE_CHARGE expense lines add notional VAT to BOTH Box 2 and Box 4, and net to Box 9 & Box 7.
 * - OUTSIDE_SCOPE lines are excluded from Boxes 1–9.
 */
export function calculateVatSummary(
  db: Database.Database,
  periodStart: string,
  periodEnd: string
): VatBoxSummary {
  const lines = getEffectiveLedgerLines(db, periodStart, periodEnd);

  let box1 = 0;
  let box2 = 0;
  let box4 = 0;
  let box6 = 0;
  let box7 = 0;
  let box8 = 0;
  let box9 = 0;
  let uncategorizedCount = 0;

  for (const line of lines) {
    if (!line.category_id) {
      uncategorizedCount += 1;
      continue;
    }
    if (line.vat_treatment === 'OUTSIDE_SCOPE') {
      continue;
    }

    if (line.category_type === 'Income') {
      // Positive gross = sale (+Box 1, +Box 6). Negative gross = sales refund (-Box 1, -Box 6).
      box1 += line.vat_pence;
      box6 += line.net_pence;
    } else if (line.category_type === 'Expense') {
      // Negative gross = purchase (+Box 4, +Box 7). Positive gross = expense refund (-Box 4, -Box 7).
      const expenseNet = -line.net_pence;
      const expenseVat = -line.vat_pence;

      if (line.vat_treatment === 'REVERSE_CHARGE') {
        // Reverse charge: notional VAT at 20% (or line rate if specified) on net value
        const rcRate = line.vat_rate > 0 ? line.vat_rate : 20;
        const notionalVat = Math.round((expenseNet * rcRate) / 100);
        box2 += notionalVat;
        box4 += notionalVat;
        box7 += expenseNet;
        box9 += expenseNet;
      } else {
        // Standard, Reduced, Zero-rated, and Exempt expenses all count in Box 7
        box4 += expenseVat;
        box7 += expenseNet;
      }
    }
  }

  const box3 = box1 + box2;
  const box5 = box3 - box4;

  return {
    box1,
    box2,
    box3,
    box4,
    box5,
    box6,
    box7,
    box8,
    box9,
    periodStart,
    periodEnd,
    filingDueDate: computeVatFilingDueDate(periodEnd),
    accountingBasis: 'Cash Basis (Bank Transactions)',
    lineCount: lines.length,
    uncategorizedCount,
  };
}

/**
 * Returns the effective ledger lines belonging to a specific HMRC VAT Box (1-9).
 * Guaranteed to match calculateVatSummary() exactly.
 */
export function getVatBoxLines(
  db: Database.Database,
  periodStart: string,
  periodEnd: string,
  box: number
): EffectiveLedgerLine[] {
  const lines = getEffectiveLedgerLines(db, periodStart, periodEnd);
  return lines.filter((line) => {
    if (!line.category_id || line.vat_treatment === 'OUTSIDE_SCOPE') return false;
    switch (box) {
      case 1:
        return line.category_type === 'Income' && line.vat_pence !== 0;
      case 2:
        return line.category_type === 'Expense' && line.vat_treatment === 'REVERSE_CHARGE';
      case 3:
        return (
          (line.category_type === 'Income' && line.vat_pence !== 0) ||
          (line.category_type === 'Expense' && line.vat_treatment === 'REVERSE_CHARGE')
        );
      case 4:
        return (
          line.category_type === 'Expense' &&
          (line.vat_pence !== 0 || line.vat_treatment === 'REVERSE_CHARGE')
        );
      case 5:
        return line.category_type === 'Income' || line.category_type === 'Expense';
      case 6:
        return line.category_type === 'Income';
      case 7:
        return line.category_type === 'Expense';
      case 8:
        return false;
      case 9:
        return line.category_type === 'Expense' && line.vat_treatment === 'REVERSE_CHARGE';
      default:
        return false;
    }
  });
}

export interface PnlRow {
  category_id: number;
  code: string;
  name: string;
  type: 'Income' | 'Expense';
  gross_pence: number;
  net_pence: number;
  vat_pence: number;
  tx_count: number;
}

export function calculatePnl(
  db: Database.Database,
  startDate: string,
  endDate: string
): {
  income: PnlRow[];
  expenses: PnlRow[];
  totalIncomeNetPence: number;
  totalExpenseNetPence: number;
  netProfitPence: number;
  uncategorizedNetPence: number;
  uncategorizedCount: number;
} {
  const lines = getEffectiveLedgerLines(db, startDate, endDate);
  const byCat = new Map<number, PnlRow>();
  let uncategorizedNetPence = 0;
  let uncategorizedCount = 0;

  for (const line of lines) {
    if (!line.category_id) {
      uncategorizedNetPence += line.net_pence;
      uncategorizedCount += 1;
      continue;
    }
    if (line.category_type !== 'Income' && line.category_type !== 'Expense') {
      continue;
    }
    let row = byCat.get(line.category_id);
    if (!row) {
      row = {
        category_id: line.category_id,
        code: line.category_code,
        name: line.category_name,
        type: line.category_type,
        gross_pence: 0,
        net_pence: 0,
        vat_pence: 0,
        tx_count: 0,
      };
      byCat.set(line.category_id, row);
    }
    // Preserve sign so refunds reduce the category total!
    if (line.category_type === 'Income') {
      row.gross_pence += line.gross_pence;
      row.net_pence += line.net_pence;
      row.vat_pence += line.vat_pence;
    } else {
      row.gross_pence += -line.gross_pence;
      row.net_pence += -line.net_pence;
      row.vat_pence += -line.vat_pence;
    }
    row.tx_count += 1;
  }

  const income = Array.from(byCat.values())
    .filter((r) => r.type === 'Income')
    .sort((a, b) => a.code.localeCompare(b.code));
  const expenses = Array.from(byCat.values())
    .filter((r) => r.type === 'Expense')
    .sort((a, b) => a.code.localeCompare(b.code));

  const totalIncomeNetPence = income.reduce((s, r) => s + r.net_pence, 0);
  const totalExpenseNetPence = expenses.reduce((s, r) => s + r.net_pence, 0);

  return {
    income,
    expenses,
    totalIncomeNetPence,
    totalExpenseNetPence,
    netProfitPence: totalIncomeNetPence - totalExpenseNetPence,
    uncategorizedNetPence,
    uncategorizedCount,
  };
}
