import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { config } from './config.ts';

let dbInstance: Database.Database | null = null;

const SEED_CATEGORIES: Array<{
  code: string;
  name: string;
  type: 'Income' | 'Expense' | 'Asset' | 'Liability' | 'Equity';
  default_vat: number;
  vat_treatment: string;
  description: string;
}> = [
  // Income
  { code: '4000', name: 'Sales - Domestic Standard', type: 'Income', default_vat: 20, vat_treatment: 'STANDARD', description: 'Standard-rated UK sales (20% VAT)' },
  { code: '4001', name: 'Sales - Zero Rated', type: 'Income', default_vat: 0, vat_treatment: 'ZERO', description: 'Zero-rated goods or services (0% VAT)' },
  { code: '4002', name: 'Sales - Exempt', type: 'Income', default_vat: 0, vat_treatment: 'EXEMPT', description: 'VAT-exempt income' },
  { code: '4010', name: 'Consulting & Services', type: 'Income', default_vat: 20, vat_treatment: 'STANDARD', description: 'Professional consulting fees' },
  { code: '4900', name: 'Other Income & Interest', type: 'Income', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Bank interest and miscellaneous income' },
  // Direct Costs / Expenses
  { code: '5000', name: 'Cost of Goods Sold', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Direct materials and stock' },
  { code: '5010', name: 'Project Software & Licenses', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Software directly tied to client delivery' },
  { code: '5020', name: 'Subcontractors', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Contractors and freelancers' },
  // Overheads
  { code: '7000', name: 'Salaries & Wages', type: 'Expense', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Gross payroll and director salaries' },
  { code: '7006', name: 'Employer NI & Pension', type: 'Expense', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'HMRC PAYE/NI and employer pension' },
  { code: '7100', name: 'Rent & Rates', type: 'Expense', default_vat: 0, vat_treatment: 'EXEMPT', description: 'Office rent and business rates' },
  { code: '7200', name: 'Electricity, Gas & Water', type: 'Expense', default_vat: 5, vat_treatment: 'REDUCED', description: 'Utilities (reduced 5% rate)' },
  { code: '7300', name: 'Motor & Fuel Expenses', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Business fuel, parking, and servicing' },
  { code: '7400', name: 'Travel & Subsistence', type: 'Expense', default_vat: 0, vat_treatment: 'ZERO', description: 'Rail, air travel, and accommodation' },
  { code: '7500', name: 'Printing, Postage & Stationery', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Office supplies and courier fees' },
  { code: '7550', name: 'Telephone & Internet', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Broadband and mobile plans' },
  { code: '7600', name: 'Legal & Accountancy Fees', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Accountant, solicitor, and audit fees' },
  { code: '7610', name: 'Insurance', type: 'Expense', default_vat: 0, vat_treatment: 'EXEMPT', description: 'Business and liability insurance (IPT exempt)' },
  { code: '7700', name: 'Software Subscriptions', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'SaaS tools and cloud hosting' },
  { code: '7800', name: 'Advertising & Marketing', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Digital ads and promotions' },
  { code: '7900', name: 'Bank Charges & Fees', type: 'Expense', default_vat: 0, vat_treatment: 'EXEMPT', description: 'Account fees and card processing charges' },
  { code: '8000', name: 'Training & Books', type: 'Expense', default_vat: 0, vat_treatment: 'ZERO', description: 'Professional development and publications' },
  // Balance Sheet / Outside Scope
  { code: '1200', name: 'Bank Transfer (Internal)', type: 'Asset', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Internal transfers between business accounts' },
  { code: '2202', name: 'HMRC VAT Payment / Refund', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Quarterly VAT settlement with HMRC' },
  { code: '2210', name: 'Corporation Tax Payment', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'HMRC Corporation Tax settlement' },
  { code: '2300', name: 'Director Loan Account', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Director loans and repayments' },
  { code: '3200', name: 'Dividends Paid', type: 'Equity', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Shareholder dividend distributions' },
];

const SEED_RULES: Array<{ pattern: string; category_code: string; description: string }> = [
  { pattern: 'HMRC VAT', category_code: '2202', description: 'Auto-match HMRC VAT payments' },
  { pattern: 'HMRC CUMB', category_code: '7006', description: 'Auto-match PAYE/NI payments' },
  { pattern: 'STRIPE', category_code: '4000', description: 'Auto-match Stripe payouts' },
  { pattern: 'AMAZON WEB SERVICES', category_code: '7700', description: 'Cloud hosting' },
  { pattern: 'AWS', category_code: '7700', description: 'Cloud hosting' },
  { pattern: 'GOOGLE WORKSPACE', category_code: '7700', description: 'Productivity suite' },
  { pattern: 'TFL', category_code: '7400', description: 'London transport' },
  { pattern: 'TRAINLINE', category_code: '7400', description: 'Rail travel' },
  { pattern: 'VODAFONE', category_code: '7550', description: 'Mobile & telecoms' },
];

export function initDatabase(dbPath: string = config.databasePath): Database.Database {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  // Enforce foreign keys & durability
  db.pragma('foreign_keys = ON');
  if (dbPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }
  db.pragma('busy_timeout = 5000');

  runMigrations(db);
  seedDefaults(db);

  dbInstance = db;
  return db;
}

export function getDb(): Database.Database {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set<number>(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (r) => r.version
    )
  );

  const migrations: Array<{ version: number; name: string; sql: string }> = [
    {
      version: 1,
      name: 'initial_schema_integer_pence',
      sql: `
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'admin',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('Income', 'Expense', 'Asset', 'Liability', 'Equity')),
          default_vat REAL NOT NULL DEFAULT 20,
          vat_treatment TEXT NOT NULL DEFAULT 'STANDARD'
            CHECK (vat_treatment IN ('STANDARD', 'REDUCED', 'ZERO', 'EXEMPT', 'REVERSE_CHARGE', 'OUTSIDE_SCOPE')),
          description TEXT
        );

        CREATE TABLE uploaded_statements (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          filename TEXT NOT NULL,
          file_format TEXT NOT NULL CHECK (file_format IN ('CSV', 'XLSX', 'PDF')),
          source TEXT NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'google_drive')),
          file_hash TEXT,
          bank_name TEXT,
          sort_code TEXT,
          account_number TEXT,
          period_start TEXT,
          period_end TEXT,
          opening_balance_pence INTEGER,
          closing_balance_pence INTEGER,
          row_count INTEGER NOT NULL DEFAULT 0,
          imported_count INTEGER NOT NULL DEFAULT 0,
          duplicate_count INTEGER NOT NULL DEFAULT 0,
          reconciliation_status TEXT NOT NULL DEFAULT 'unchecked'
            CHECK (reconciliation_status IN ('unchecked', 'balanced', 'mismatch')),
          uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          date TEXT NOT NULL,
          description TEXT NOT NULL,
          amount_pence INTEGER NOT NULL,
          category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
          vat_rate REAL,
          vat_treatment TEXT
            CHECK (vat_treatment IS NULL OR vat_treatment IN ('STANDARD', 'REDUCED', 'ZERO', 'EXEMPT', 'REVERSE_CHARGE', 'OUTSIDE_SCOPE')),
          is_reviewed INTEGER NOT NULL DEFAULT 0,
          reference TEXT,
          bank_name TEXT,
          sort_code TEXT,
          account_number TEXT,
          statement_id INTEGER REFERENCES uploaded_statements(id) ON DELETE SET NULL,
          notes TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE transaction_splits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
          category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
          amount_pence INTEGER NOT NULL,
          vat_rate REAL NOT NULL DEFAULT 20,
          vat_treatment TEXT NOT NULL DEFAULT 'STANDARD'
            CHECK (vat_treatment IN ('STANDARD', 'REDUCED', 'ZERO', 'EXEMPT', 'REVERSE_CHARGE', 'OUTSIDE_SCOPE')),
          description TEXT
        );

        CREATE TABLE mapping_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          pattern TEXT NOT NULL,
          category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
          match_type TEXT NOT NULL DEFAULT 'contains' CHECK (match_type IN ('contains', 'exact', 'starts_with')),
          description TEXT,
          priority INTEGER NOT NULL DEFAULT 100,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE imported_duplicates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          date TEXT NOT NULL,
          description TEXT NOT NULL,
          amount_pence INTEGER NOT NULL,
          bank_name TEXT,
          sort_code TEXT,
          account_number TEXT,
          statement_id INTEGER REFERENCES uploaded_statements(id) ON DELETE SET NULL,
          matched_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dismissed', 'imported')),
          detected_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE customers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          email TEXT,
          phone TEXT,
          address TEXT,
          company_number TEXT,
          vat_number TEXT,
          payment_terms_days INTEGER NOT NULL DEFAULT 30,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          description TEXT,
          unit_price_pence INTEGER NOT NULL,
          vat_rate REAL NOT NULL DEFAULT 20,
          category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE invoices (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_number TEXT NOT NULL UNIQUE,
          customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
          issue_date TEXT NOT NULL,
          due_date TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'paid', 'overdue', 'void')),
          subtotal_pence INTEGER NOT NULL DEFAULT 0,
          vat_pence INTEGER NOT NULL DEFAULT 0,
          total_pence INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE invoice_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
          item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
          description TEXT NOT NULL,
          quantity REAL NOT NULL DEFAULT 1,
          unit_price_pence INTEGER NOT NULL,
          vat_rate REAL NOT NULL DEFAULT 20,
          line_net_pence INTEGER NOT NULL,
          line_vat_pence INTEGER NOT NULL,
          line_total_pence INTEGER NOT NULL
        );

        CREATE TABLE vat_payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          period_start TEXT NOT NULL,
          period_end TEXT NOT NULL,
          amount_pence INTEGER NOT NULL,
          payment_date TEXT NOT NULL,
          reference TEXT,
          notes TEXT,
          receipt_filename TEXT,
          receipt_mime TEXT,
          receipt_size INTEGER,
          receipt_path TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE bank_accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          sort_code TEXT NOT NULL,
          account_number TEXT NOT NULL,
          opening_balance_pence INTEGER NOT NULL DEFAULT 0,
          as_of_date TEXT NOT NULL,
          UNIQUE(sort_code, account_number)
        );

        CREATE TABLE settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        -- High-frequency query indexes
        CREATE INDEX idx_transactions_date ON transactions(date);
        CREATE INDEX idx_transactions_category ON transactions(category_id);
        CREATE INDEX idx_transactions_statement ON transactions(statement_id);
        CREATE INDEX idx_transactions_dedup ON transactions(date, amount_pence, sort_code, account_number);
        CREATE INDEX idx_splits_tx ON transaction_splits(transaction_id);
        CREATE INDEX idx_duplicates_status ON imported_duplicates(status);
        CREATE INDEX idx_vat_payments_period ON vat_payments(period_start, period_end);
        CREATE INDEX idx_invoices_customer ON invoices(customer_id);
        CREATE INDEX idx_invoices_status ON invoices(status);
        CREATE INDEX idx_statements_hash ON uploaded_statements(file_hash);
      `,
    },
    {
      version: 2,
      name: 'google_drive_connections',
      sql: `
        CREATE TABLE drive_connections (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          google_email TEXT,
          access_token_enc TEXT NOT NULL,
          refresh_token_enc TEXT,
          expires_at INTEGER NOT NULL,
          last_folder_id TEXT NOT NULL DEFAULT 'root',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `,
    },
  ];

  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    const apply = db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
        m.version,
        m.name
      );
    });
    apply();
  }
}

function seedDefaults(db: Database.Database): void {
  const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
  if (catCount === 0) {
    const insertCat = db.prepare(`
      INSERT INTO categories (code, name, type, default_vat, vat_treatment, description)
      VALUES (@code, @name, @type, @default_vat, @vat_treatment, @description)
    `);
    const insertRule = db.prepare(`
      INSERT INTO mapping_rules (pattern, category_id, match_type, description)
      VALUES (?, ?, 'contains', ?)
    `);
    const tx = db.transaction(() => {
      const codeToId = new Map<string, number>();
      for (const cat of SEED_CATEGORIES) {
        const res = insertCat.run(cat);
        codeToId.set(cat.code, Number(res.lastInsertRowid));
      }
      for (const rule of SEED_RULES) {
        const catId = codeToId.get(rule.category_code);
        if (catId) insertRule.run(rule.pattern, catId, rule.description);
      }
    });
    tx();
  }

  const defaultSettings: Record<string, string> = {
    company_name: 'My UK Company Ltd',
    company_number: '',
    vat_number: '',
    vat_scheme: 'Standard (Cash Basis)',
    financial_year_start_month: '4', // April (UK tax year convention)
    financial_year_start_day: '6',
    vat_quarter_offset: '0', // 0 = Mar/Jun/Sep/Dec
    invoice_prefix: 'INV',
    invoice_next_number: '1001',
    default_currency: 'GBP',
  };

  const upsertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsertSetting.run(k, v);
  }

  if (config.seedDemoData) {
    seedDemoTransactions(db);
  }
}

function seedDemoTransactions(db: Database.Database): void {
  const txCount = (db.prepare('SELECT COUNT(*) as c FROM transactions').get() as { c: number }).c;
  if (txCount > 0) return;

  const getCatId = (code: string) =>
    (db.prepare('SELECT id FROM categories WHERE code = ?').get(code) as { id: number } | undefined)
      ?.id ?? null;

  const insertTx = db.prepare(`
    INSERT INTO transactions (date, description, amount_pence, category_id, is_reviewed, bank_name, sort_code, account_number)
    VALUES (?, ?, ?, ?, 1, 'Barclays Business', '20-00-00', '12345678')
  `);

  const rows: Array<[string, string, number, string]> = [
    ['2026-01-12', 'STRIPE PAYOUT INV-1001', 480000, '4000'],
    ['2026-01-15', 'AMAZON WEB SERVICES', -24000, '7700'],
    ['2026-01-22', 'CLIENT RETAINER CONSULTING', 360000, '4010'],
    ['2026-02-01', 'OFFICE RENT FEBRUARY', -120000, '7100'],
    ['2026-02-05', 'TRAINLINE LONDON EUSTON', -14550, '7400'],
    ['2026-02-10', 'VODAFONE BUSINESS', -6000, '7550'],
    ['2026-02-18', 'AWS CREDIT NOTE REFUND', 6000, '7700'], // refund example!
    ['2026-03-04', 'STRIPE PAYOUT INV-1002', 600000, '4000'],
    ['2026-03-14', 'SMITH & CO ACCOUNTANTS', -90000, '7600'],
    ['2026-03-20', 'BUSINESS INSURANCE', -45000, '7610'],
  ];

  const tx = db.transaction(() => {
    for (const [date, desc, pence, code] of rows) {
      insertTx.run(date, desc, pence, getCatId(code));
    }
  });
  tx();
}
