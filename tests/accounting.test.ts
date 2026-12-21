import { describe, expect, it } from 'vitest';
import {
  splitGrossToNetAndVat,
  parseAmountToPence,
  computeVatFilingDueDate,
  calculateVatSummary,
  calculatePnl,
  getVatBoxLines,
} from '../server/services/accounting.ts';
import { initDatabase } from '../server/db.ts';
import { restoreBackupPayload } from '../server/routes/system.ts';
import { sanitizeCsvCell } from '../src/utils/format.ts';
import { normalizeDate, isBalanceSummaryLine } from '../server/services/importParser.ts';

describe('integer pence helpers', () => {
  it('splits gross to net + vat with exact integer sum', () => {
    const r1 = splitGrossToNetAndVat(12000, 20); // £120.00 -> £100 net + £20 VAT
    expect(r1).toEqual({ netPence: 10000, vatPence: 2000 });

    const r2 = splitGrossToNetAndVat(1000, 20); // £10.00 -> exact invariant
    expect(r2.netPence + r2.vatPence).toBe(1000);

    const rNeg = splitGrossToNetAndVat(-12000, 20); // negative expense
    expect(rNeg).toEqual({ netPence: -10000, vatPence: -2000 });
  });

  it('parses UK, accounting, DR/CR, and EU decimal formats to exact pence', () => {
    expect(parseAmountToPence('£1,234.56')).toBe(123456);
    expect(parseAmountToPence('(45.00)')).toBe(-4500);
    expect(parseAmountToPence('99.99 DR')).toBe(-9999);
    expect(parseAmountToPence('100.50 CR')).toBe(10050);
    expect(parseAmountToPence('1.234,56')).toBe(123456);
    expect(parseAmountToPence('12.50-')).toBe(-1250);
  });
});

describe('HMRC VAT filing deadline (m + 2, 7th)', () => {
  it('computes 1 calendar month + 7 days after quarter end', () => {
    expect(computeVatFilingDueDate('2026-03-31')).toBe('2026-05-07');
    expect(computeVatFilingDueDate('2026-06-30')).toBe('2026-08-07');
    expect(computeVatFilingDueDate('2026-09-30')).toBe('2026-11-07');
    expect(computeVatFilingDueDate('2026-12-31')).toBe('2027-02-07');
  });
});

describe('unified VAT Boxes 1-9 & P&L engine', () => {
  it('handles refunds, zero-rated Box 7, splits, and reverse charge accurately', () => {
    const db = initDatabase(':memory:');
    const catId = (code: string) =>
      (db.prepare('SELECT id FROM categories WHERE code = ?').get(code) as { id: number }).id;

    // 1. Standard sale: £1,200 gross (£1,000 net, £200 VAT)
    db.prepare(
      'INSERT INTO transactions (date, description, amount_pence, category_id) VALUES (?, ?, ?, ?)'
    ).run('2026-01-10', 'SALE', 120000, catId('4000'));

    // 2. Sales refund: -£120 gross (-£100 net, -£20 VAT) -> must REDUCE Box 1 & Box 6
    db.prepare(
      'INSERT INTO transactions (date, description, amount_pence, category_id) VALUES (?, ?, ?, ?)'
    ).run('2026-01-15', 'SALE REFUND', -12000, catId('4000'));

    // 3. Standard expense: -£240 gross (-£200 net, -£40 VAT)
    db.prepare(
      'INSERT INTO transactions (date, description, amount_pence, category_id) VALUES (?, ?, ?, ?)'
    ).run('2026-02-01', 'AWS', -24000, catId('7100'));

    // 4. Zero-rated expense: -£100 gross -> MUST be included in Box 7
    db.prepare(
      'INSERT INTO transactions (date, description, amount_pence, category_id) VALUES (?, ?, ?, ?)'
    ).run('2026-02-02', 'TRAINLINE', -10000, catId('7310'));

    // 5. Split transaction: -£170 gross split into £120 standard (7100) + £50 exempt (7500)
    const splitInfo = db
      .prepare(
        'INSERT INTO transactions (date, description, amount_pence, category_id) VALUES (?, ?, ?, ?)'
      )
      .run('2026-02-10', 'MIXED RECEIPT', -17000, catId('7100'));
    db.prepare(
      'INSERT INTO transaction_splits (transaction_id, category_id, amount_pence, vat_rate, vat_treatment) VALUES (?, ?, ?, ?, ?)'
    ).run(splitInfo.lastInsertRowid, catId('7100'), -12000, 20, 'STANDARD');
    db.prepare(
      'INSERT INTO transaction_splits (transaction_id, category_id, amount_pence, vat_rate, vat_treatment) VALUES (?, ?, ?, ?, ?)'
    ).run(splitInfo.lastInsertRowid, catId('7500'), -5000, 0, 'EXEMPT');

    // 6. Outside scope VAT payment (must be ignored by Boxes 1-9)
    db.prepare(
      'INSERT INTO transactions (date, description, amount_pence, category_id) VALUES (?, ?, ?, ?)'
    ).run('2026-02-15', 'HMRC VAT', -50000, catId('2200'));

    const vat = calculateVatSummary(db, '2026-01-01', '2026-03-31');
    // Sales net = 1000 - 100 = 900 (£), VAT = 200 - 20 = 180 (£)
    expect(vat.box6).toBe(90000);
    expect(vat.box1).toBe(18000);
    expect(vat.box2).toBe(0);
    expect(vat.box3).toBe(18000);
    // Purchases net = 200 (AWS) + 100 (Train) + 100 (split std) + 50 (split exempt) = 450 (£)
    expect(vat.box7).toBe(45000);
    // Input VAT = 40 (AWS) + 20 (split std) = 60 (£)
    expect(vat.box4).toBe(6000);
    // Net VAT due = 180 - 60 = 120 (£)
    expect(vat.box5).toBe(12000);
    expect(vat.filingDueDate).toBe('2026-05-07');

    // Drill-down lines must match summary count
    const box7Lines = getVatBoxLines(db, '2026-01-01', '2026-03-31', 7);
    expect(box7Lines).toHaveLength(4);

    // P&L uses same split-aware, refund-safe lines
    const pnl = calculatePnl(db, '2026-01-01', '2026-03-31');
    expect(pnl.totalIncomeNetPence).toBe(90000);
    expect(pnl.totalExpenseNetPence).toBe(45000);
    expect(pnl.netProfitPence).toBe(45000);

    db.close();
  });
});

describe('backup restore atomicity', () => {
  it('actually executes the transaction and restores rows including statement_id', () => {
    const db = initDatabase(':memory:');
    const stmt = db
      .prepare("INSERT INTO uploaded_statements (filename, file_format) VALUES ('test.csv', 'CSV')")
      .run();
    const cat = db.prepare("SELECT id FROM categories WHERE code = '4000'").get() as { id: number };
    db.prepare(
      'INSERT INTO transactions (date, description, amount_pence, category_id, statement_id) VALUES (?, ?, ?, ?, ?)'
    ).run('2026-01-01', 'ORIG', 1000, cat.id, stmt.lastInsertRowid);

    const payload = {
      version: 2,
      tables: {
        uploaded_statements: db.prepare('SELECT * FROM uploaded_statements').all() as Array<Record<string, unknown>>,
        transactions: db.prepare('SELECT * FROM transactions').all() as Array<Record<string, unknown>>,
      },
    };

    // Delete transactions, then restore
    db.prepare('DELETE FROM transactions').run();
    expect((db.prepare('SELECT COUNT(*) AS c FROM transactions').get() as { c: number }).c).toBe(0);

    const counts = restoreBackupPayload(db, payload);
    expect(counts.transactions).toBe(1);
    const restored = db.prepare('SELECT description, statement_id FROM transactions').get() as {
      description: string;
      statement_id: number;
    };
    expect(restored.description).toBe('ORIG');
    expect(restored.statement_id).toBe(Number(stmt.lastInsertRowid));
    db.close();
  });
});

describe('CSV sanitization & date normalization', () => {
  it('neutralizes formula injection prefixes', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe(`"'=SUM(A1:A2)"`);
    expect(sanitizeCsvCell('+cmd|calc')).toBe(`"'+cmd|calc"`);
    expect(sanitizeCsvCell('-1+2')).toBe(`"'-1+2"`);
    expect(sanitizeCsvCell('@alert')).toBe(`"'@alert"`);
    expect(sanitizeCsvCell('Safe text')).toBe(`"Safe text"`);
  });

  it('normalizes UK and text dates to ISO YYYY-MM-DD', () => {
    expect(normalizeDate('14/03/2026')).toBe('2026-03-14');
    expect(normalizeDate('5-1-26')).toBe('2026-01-05');
    expect(normalizeDate('2026-03-14')).toBe('2026-03-14');
    expect(normalizeDate('14 Mar 2026')).toBe('2026-03-14');
  });

  it('identifies balance brought/carried forward summary lines', () => {
    expect(isBalanceSummaryLine('Balance brought forward from previous statement')).toBe(true);
    expect(isBalanceSummaryLine('Balance carried forward to next statement')).toBe(true);
    expect(isBalanceSummaryLine('BALANCE B/F')).toBe(true);
    expect(isBalanceSummaryLine('Opening balance')).toBe(true);
    expect(isBalanceSummaryLine('Closing balance')).toBe(true);
    expect(isBalanceSummaryLine('STANDING ORDER VIA FASTER PAYMENT REFERENCE S/O ALTON & CO.')).toBe(false);
    expect(isBalanceSummaryLine('CARD PAYMENT TO BALANCE FITNESS LTD')).toBe(false);
  });
});
