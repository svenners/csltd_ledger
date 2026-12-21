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
  // Assets
  { code: '1100', name: 'Accounts Receivable (Trade Debtors)', type: 'Asset', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Outstanding invoices owed by your clients.' },
  { code: '1200', name: 'GBP Main Bank Account', type: 'Asset', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'The primary operating account.' },
  { code: '1205', name: 'GBP Savings Account', type: 'Asset', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: '' },
  { code: '1210', name: 'EUR Wallet/Account', type: 'Asset', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Multi-currency wallet (e.g., Wise) to hold EUR.' },
  { code: '1220', name: 'USD Wallet/Account', type: 'Asset', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Multi-currency wallet to hold USD for international invoices.' },
  { code: '1500', name: 'Computer & Office Equipment', type: 'Asset', default_vat: 20, vat_treatment: 'STANDARD', description: 'Capitalized assets (e.g., laptops >£500) kept long-term.' },
  { code: '1501', name: 'Accumulated Depreciation', type: 'Asset', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Reduction in the value of capitalized fixed assets over time.' },
  { code: '1700', name: 'Prepayments', type: 'Asset', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Services paid for in advance (e.g., annual insurance paid upfront).' },

  // Liabilities
  { code: '2100', name: 'Accounts Payable (Trade Creditors)', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Bills you owe to suppliers, freelancers, or associates.' },
  { code: '2110', name: 'Accruals', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Estimated costs incurred but not yet invoiced by the supplier.' },
  { code: '2200', name: 'VAT Control Account', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Net VAT owed to (or reclaimable from) HMRC.' },
  { code: '2210', name: 'PAYE & National Insurance Payable', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Taxes owed to HMRC from payroll runs.' },
  { code: '2220', name: 'Pension Payable', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Pension contributions withheld/owed to the pension provider.' },
  { code: '2300', name: 'Corporation Tax Provision', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Estimated tax set aside throughout the year on company profits.' },
  { code: '2400', name: "Director's Loan Account", type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Money borrowed from or loaned to the company by the business owner.' },
  { code: '2500', name: 'Long Term Bank Loans', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Multi-year business loans (e.g., Bounce Back or standard bank loan).' },
  { code: '2510', name: 'Short Term Loans & Overdrafts', type: 'Liability', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Credit cards, overdrafts, or loans due within 12 months.' },

  // Equity
  { code: '3000', name: 'Ordinary Share Capital', type: 'Equity', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'The initial share value issued upon company incorporation.' },
  { code: '3100', name: 'Retained Earnings', type: 'Equity', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Cumulative profits kept in the company from previous financial years.' },
  { code: '3200', name: 'Dividends Paid', type: 'Equity', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Profits distributed to shareholders (critical for director-owners).' },

  // Income (Revenue)
  { code: '4000', name: 'UK Consulting Revenue', type: 'Income', default_vat: 20, vat_treatment: 'STANDARD', description: 'Fees invoiced to UK-based businesses or individuals.' },
  { code: '4010', name: 'EU Consulting Revenue (B2B)', type: 'Income', default_vat: 0, vat_treatment: 'ZERO', description: 'B2B services subject to EU Reverse Charge.' },
  { code: '4020', name: 'Rest of World Revenue', type: 'Income', default_vat: 0, vat_treatment: 'ZERO', description: 'Services provided to clients outside the UK and EU (e.g., US, Asia).' },
  { code: '4090', name: 'Reimbursed Client Expenses', type: 'Income', default_vat: 20, vat_treatment: 'STANDARD', description: 'Income received from recharging project expenses back to clients.' },
  { code: '4960', name: 'Interest Received', type: 'Income', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Bank and deposit interest received.' },

  // Direct Costs
  { code: '5000', name: 'Subcontractors & Associates', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Fees paid to external consultants brought in to deliver client projects.' },
  { code: '5010', name: 'Direct Project Software & Licenses', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Software or APIs purchased exclusively for a specific client delivery.' },
  { code: '5020', name: 'Reimbursable Client Travel', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Project travel costs incurred for a client delivery, to be billed onward.' },

  // Overheads & Expenses
  { code: '7000', name: 'Accounting & Bookkeeping Fees', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Fees for annual accounts, corporation tax filings, and software management.' },
  { code: '7010', name: 'Professional Indemnity Insurance', type: 'Expense', default_vat: 0, vat_treatment: 'EXEMPT', description: 'Insurance required to protect against client advice-related claims.' },
  { code: '7020', name: 'Public & Employers Liability', type: 'Expense', default_vat: 0, vat_treatment: 'EXEMPT', description: 'General operational and public liability business insurance.' },
  { code: '7030', name: 'Legal & Regulatory Fees', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Contract drafting, GDPR compliance, or trade association memberships.' },
  { code: '7050', name: "Director's Salaries", type: 'Expense', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Gross salary paid to the company director through PAYE.' },
  { code: '7051', name: 'Employee Wages & Salaries', type: 'Expense', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Gross wages paid to any non-director staff.' },
  { code: '7052', name: "Employer's National Insurance (ER NI)", type: 'Expense', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: "Company's portion of National Insurance contributions." },
  { code: '7053', name: 'Staff Pension Contributions', type: 'Expense', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: "Company's mandatory contribution to workplace pensions." },
  { code: '7100', name: 'Software & SaaS Subscriptions', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Internal operational software (Microsoft 365, Slack, AI Studio).' },
  { code: '7110', name: 'Website, Domain & Hosting', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Costs for maintaining the company website and digital portfolio.' },
  { code: '7120', name: 'Minor Hardware & IT Support', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Low-cost IT peripherals (keyboards, cables) not capitalized as assets.' },
  { code: '7200', name: 'Advertising & Marketing', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'LinkedIn Ads, paid search, SEO consulting, or marketing materials.' },
  { code: '7210', name: 'Entertainment (Client)', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Client hospitality (non-deductible for Corp Tax).' },
  { code: '7220', name: 'Subscriptions & Tenders', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Fees for bidding platforms or professional procurement networks.' },
  { code: '7300', name: 'Telephone, Mobile & Internet', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'Business phone lines, mobile contracts, and office broadband.' },
  { code: '7310', name: 'Internal Travel & Subsistence', type: 'Expense', default_vat: 0, vat_treatment: 'ZERO', description: 'Travel to networking events, internal team meetings, or general pitches.' },
  { code: '7320', name: 'Professional Development & Training', type: 'Expense', default_vat: 0, vat_treatment: 'ZERO', description: 'Courses, educational books, certifications, and conferences.' },
  { code: '7400', name: 'Use of Home as Office / Rent', type: 'Expense', default_vat: 0, vat_treatment: 'EXEMPT', description: 'Workspace costs or HMRC flat-rate working-from-home allowances.' },
  { code: '7405', name: 'RENT - OTHER', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: '' },
  { code: '7410', name: 'Printing, Postage & Stationery', type: 'Expense', default_vat: 20, vat_treatment: 'STANDARD', description: 'General office administrative and postal supplies.' },
  { code: '7500', name: 'Bank Fees & Transaction Charges', type: 'Expense', default_vat: 0, vat_treatment: 'EXEMPT', description: 'Monthly business bank account fees and gateway fees (Stripe, Wise).' },
  { code: '7510', name: 'FX Gains & Losses', type: 'Expense', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'Tracks currency variance when converting foreign invoices back to GBP.' },
  { code: '7900', name: 'Bank & Loan Interest Paid', type: 'Expense', default_vat: 0, vat_treatment: 'EXEMPT', description: 'Interest charges on business credit cards, loans, or overdrafts.' },
  { code: '8000', name: 'Depreciation Expense', type: 'Expense', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: 'The P&L expense reflecting the wear and tear of capitalized fixed assets.' },
  { code: '8200', name: 'Corporation Tax Expense', type: 'Expense', default_vat: 0, vat_treatment: 'OUTSIDE_SCOPE', description: "The actual tax charge applied to the company's annual P&L." },
];

const SEED_RULES: Array<{
  pattern: string;
  category_code: string;
  description: string;
  priority?: number;
}> = [
  { pattern: 'CHARGES', category_code: '7500', description: 'Bank fees & transaction charges' },
  { pattern: 'ALTON', category_code: '7000', description: 'Accounting & bookkeeping fees' },
  { pattern: 'barclay', category_code: '3200', description: 'Dividends paid' },
  { pattern: 'BANK GIRO CREDIT REF HMRC VAT, 872201644', category_code: '2200', description: 'VAT control account' },
  { pattern: 'WISE', category_code: '3200', description: 'Dividends paid' },
  { pattern: 'ECONOMIST', category_code: '7220', description: 'Subscriptions & tenders' },
  { pattern: 'YELLOW', category_code: '7405', description: 'Rent - other' },
  { pattern: 'H3G', category_code: '7300', description: 'Telephone, mobile & internet' },
  { pattern: 'INTEREST RECEIVED', category_code: '4960', description: 'Interest received' },
  { pattern: 'STANDING ORDER VIA FASTER PAYMENT TO INTERACTIVE BROK', category_code: '3200', description: 'Dividends paid' },
  { pattern: 'CSLTD', category_code: '3200', description: 'Dividends paid' },
  { pattern: 'NUKA', category_code: '4020', description: 'Rest of World revenue' },
  // Additional rules from live v1 backup (2026-12-20)
  { pattern: 'FASTHOSTS', category_code: '7110', description: 'Website, domain & hosting' },
  { pattern: 'GOOGLE', category_code: '7100', description: 'Software & SaaS subscriptions' },
  { pattern: 'INVIDEO INNOVATION', category_code: '7100', description: 'Software & SaaS subscriptions (generalized)' },
  { pattern: 'TRANSFER TO CHARLTON SHAW LTD', category_code: '1205', description: 'Transfer to GBP savings account', priority: 50 },
  { pattern: 'CHARLTON SHAW', category_code: '3200', description: 'Dividends paid', priority: 100 },
  { pattern: 'SHAUN HENRY', category_code: '3200', description: 'Dividends paid' },
  { pattern: 'REGULAR TRANSFER PAYMENT TO ACCOUNT 090666 41877835, MANDATE NO 79', category_code: '1205', description: 'Regular transfer to GBP savings account' },
  { pattern: 'TRANSFER TO BUSINESS SAVINGS ACCOUNT', category_code: '1205', description: 'Transfer to GBP savings account' },
  { pattern: 'MICROSOFT', category_code: '7100', description: 'Software & SaaS subscriptions (generalized)' },
  { pattern: 'FOREIGN CURRENCY CONVERSION FEE', category_code: '7500', description: 'Bank fees & transaction charges' },
  { pattern: 'SHAUN FITZGERALD', category_code: '3200', description: 'Dividends paid' },
  { pattern: 'CARRD', category_code: '7100', description: 'Software & SaaS subscriptions (generalized)' },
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

  const migrations: Array<{
    version: number;
    name: string;
    sql?: string;
    run?: (d: Database.Database) => void;
  }> = [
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
    {
      version: 3,
      name: 'sync_v1_chart_of_accounts_and_rules',
      run: (targetDb: Database.Database) => {
        const upsertCat = targetDb.prepare(`
          INSERT INTO categories (code, name, type, default_vat, vat_treatment, description)
          VALUES (@code, @name, @type, @default_vat, @vat_treatment, @description)
          ON CONFLICT(code) DO UPDATE SET
            name = excluded.name,
            type = excluded.type,
            default_vat = excluded.default_vat,
            vat_treatment = excluded.vat_treatment,
            description = excluded.description
        `);
        const getCatId = targetDb.prepare('SELECT id FROM categories WHERE code = ?');
        const findRule = targetDb.prepare(
          'SELECT id FROM mapping_rules WHERE UPPER(TRIM(pattern)) = UPPER(TRIM(?))'
        );
        const insRule = targetDb.prepare(`
          INSERT INTO mapping_rules (pattern, category_id, match_type, description, priority)
          VALUES (?, ?, 'contains', ?, 100)
        `);
        const updRule = targetDb.prepare(
          'UPDATE mapping_rules SET category_id = ?, description = ? WHERE id = ?'
        );

        for (const cat of SEED_CATEGORIES) {
          upsertCat.run(cat);
        }
        for (const rule of SEED_RULES) {
          const cat = getCatId.get(rule.category_code) as { id: number } | undefined;
          if (!cat) continue;
          const existing = findRule.get(rule.pattern) as { id: number } | undefined;
          if (existing) {
            updRule.run(cat.id, rule.description, existing.id);
          } else {
            insRule.run(rule.pattern, cat.id, rule.description);
          }
        }
      },
    },
    {
      version: 4,
      name: 'import_remaining_v1_mapping_rules',
      run: (targetDb: Database.Database) => {
        const getCatId = targetDb.prepare('SELECT id FROM categories WHERE code = ?');
        const findRule = targetDb.prepare(
          'SELECT id FROM mapping_rules WHERE UPPER(TRIM(pattern)) = UPPER(TRIM(?))'
        );
        const insRule = targetDb.prepare(`
          INSERT INTO mapping_rules (pattern, category_id, match_type, description, priority)
          VALUES (?, ?, 'contains', ?, ?)
        `);
        const updRule = targetDb.prepare(
          'UPDATE mapping_rules SET category_id = ?, description = ?, priority = ? WHERE id = ?'
        );

        for (const rule of SEED_RULES) {
          const cat = getCatId.get(rule.category_code) as { id: number } | undefined;
          if (!cat) continue;
          const priority = rule.priority ?? 100;
          const existing = findRule.get(rule.pattern) as { id: number } | undefined;
          if (existing) {
            updRule.run(cat.id, rule.description, priority, existing.id);
          } else {
            insRule.run(rule.pattern, cat.id, rule.description, priority);
          }
        }
      },
    },
    {
      version: 5,
      name: 'statement_source_links',
      sql: `
        ALTER TABLE uploaded_statements ADD COLUMN drive_file_id TEXT;
        ALTER TABLE uploaded_statements ADD COLUMN drive_file_url TEXT;
      `,
    },
    {
      version: 6,
      name: 'normalize_sort_codes',
      run: (targetDb: Database.Database) => {
        const format = (raw: string | null): string | null => {
          if (!raw) return null;
          const digits = raw.replace(/\D/g, '');
          if (digits.length === 6) {
            return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4, 6)}`;
          }
          return raw.trim() || null;
        };

        for (const table of ['transactions', 'uploaded_statements', 'imported_duplicates', 'bank_accounts']) {
          const rows = targetDb
            .prepare(`SELECT id, sort_code FROM ${table} WHERE sort_code IS NOT NULL`)
            .all() as Array<{ id: number; sort_code: string }>;
          const upd = targetDb.prepare(`UPDATE ${table} SET sort_code = ? WHERE id = ?`);
          for (const row of rows) {
            const norm = format(row.sort_code);
            if (norm && norm !== row.sort_code) {
              try {
                upd.run(norm, row.id);
              } catch {
                // Skip if a UNIQUE constraint already has the normalized row in bank_accounts
              }
            }
          }
        }
      },
    },
  ];

  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    const apply = db.transaction(() => {
      if (m.sql) db.exec(m.sql);
      if (m.run) m.run(db);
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
      INSERT INTO mapping_rules (pattern, category_id, match_type, description, priority)
      VALUES (?, ?, 'contains', ?, ?)
    `);
    const tx = db.transaction(() => {
      const codeToId = new Map<string, number>();
      for (const cat of SEED_CATEGORIES) {
        const res = insertCat.run(cat);
        codeToId.set(cat.code, Number(res.lastInsertRowid));
      }
      for (const rule of SEED_RULES) {
        const catId = codeToId.get(rule.category_code);
        if (catId) insertRule.run(rule.pattern, catId, rule.description, rule.priority ?? 100);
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
    ['2026-01-15', 'AMAZON WEB SERVICES', -24000, '7100'],
    ['2026-01-22', 'CLIENT RETAINER CONSULTING', 360000, '4000'],
    ['2026-02-01', 'OFFICE RENT FEBRUARY', -120000, '7400'],
    ['2026-02-05', 'TRAINLINE LONDON EUSTON', -14550, '7310'],
    ['2026-02-10', 'VODAFONE BUSINESS', -6000, '7300'],
    ['2026-02-18', 'AWS CREDIT NOTE REFUND', 6000, '7100'], // refund example!
    ['2026-03-04', 'STRIPE PAYOUT INV-1002', 600000, '4000'],
    ['2026-03-14', 'SMITH & CO ACCOUNTANTS', -90000, '7000'],
    ['2026-03-20', 'BUSINESS INSURANCE', -45000, '7010'],
  ];

  const tx = db.transaction(() => {
    for (const [date, desc, pence, code] of rows) {
      insertTx.run(date, desc, pence, getCatId(code));
    }
  });
  tx();
}
