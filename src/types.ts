export type VatTreatment =
  | 'STANDARD'
  | 'REDUCED'
  | 'ZERO'
  | 'EXEMPT'
  | 'REVERSE_CHARGE'
  | 'OUTSIDE_SCOPE';

export type CategoryType = 'Income' | 'Expense' | 'Asset' | 'Liability' | 'Equity';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: string;
}

export interface Category {
  id: number;
  code: string;
  name: string;
  type: CategoryType;
  default_vat: number;
  vat_treatment: VatTreatment;
  description: string | null;
}

export interface TransactionSplit {
  id?: number;
  category_id: number;
  category_code?: string;
  category_name?: string;
  amount_pence: number;
  vat_rate: number;
  vat_treatment: VatTreatment;
  description?: string | null;
}

export interface Transaction {
  id: number;
  date: string;
  description: string;
  amount_pence: number;
  category_id: number | null;
  category_code: string | null;
  category_name: string | null;
  category_type: CategoryType | null;
  vat_rate: number | null;
  vat_treatment: VatTreatment | null;
  effective_vat_rate: number;
  effective_vat_treatment: VatTreatment;
  is_reviewed: number;
  reference: string | null;
  bank_name: string | null;
  sort_code: string | null;
  account_number: string | null;
  statement_id: number | null;
  statement_filename?: string | null;
  statement_drive_file_url?: string | null;
  notes: string | null;
  splits: TransactionSplit[];
}

export interface MappingRule {
  id: number;
  pattern: string;
  category_id: number;
  category_code?: string;
  category_name?: string;
  match_type: 'contains' | 'exact' | 'starts_with';
  description: string | null;
  priority: number;
}

export interface Customer {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  company_number: string | null;
  vat_number: string | null;
  payment_terms_days: number;
}

export interface Item {
  id: number;
  name: string;
  description: string | null;
  unit_price_pence: number;
  vat_rate: number;
  category_id: number | null;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  customer_id: number;
  customer_name?: string;
  customer_email?: string;
  customer_address?: string;
  customer_vat_number?: string;
  issue_date: string;
  due_date: string;
  status: 'draft' | 'sent' | 'paid' | 'overdue' | 'void';
  subtotal_pence: number;
  vat_pence: number;
  total_pence: number;
  notes: string | null;
  items?: Array<{
    id: number;
    description: string;
    quantity: number;
    unit_price_pence: number;
    vat_rate: number;
    line_net_pence: number;
    line_vat_pence: number;
    line_total_pence: number;
  }>;
}

export interface UploadedStatement {
  id: number;
  filename: string;
  file_format: 'CSV' | 'XLSX' | 'PDF';
  source: 'upload' | 'google_drive';
  bank_name: string | null;
  sort_code: string | null;
  account_number: string | null;
  period_start: string | null;
  period_end: string | null;
  opening_balance_pence: number | null;
  closing_balance_pence: number | null;
  row_count: number;
  imported_count: number;
  duplicate_count: number;
  reconciliation_status: 'unchecked' | 'balanced' | 'mismatch';
  drive_file_id?: string | null;
  drive_file_url?: string | null;
  linked_tx_count?: number;
  uploaded_at: string;
}

export interface DuplicateRow {
  id: number;
  date: string;
  description: string;
  amount_pence: number;
  bank_name: string | null;
  matched_transaction_id: number | null;
  matched_description: string | null;
  matched_date: string | null;
  detected_at: string;
}

export interface VatPayment {
  id: number;
  period_start: string;
  period_end: string;
  amount_pence: number;
  payment_date: string;
  reference: string | null;
  notes: string | null;
  receipt_filename: string | null;
  receipt_mime: string | null;
  receipt_size: number | null;
}

export interface VatReport {
  box1: number;
  box2: number;
  box3: number;
  box4: number;
  box5: number;
  box6: number;
  box7: number;
  box8: number;
  box9: number;
  periodStart: string;
  periodEnd: string;
  filingDueDate: string;
  accountingBasis: string;
  lineCount: number;
  uncategorizedCount: number;
  payments: VatPayment[];
}

export interface BankBalance {
  id: number;
  name: string;
  sort_code: string;
  account_number: string;
  opening_balance_pence: number;
  as_of_date: string;
  movement_since_opening_pence: number;
  current_balance_pence: number;
}
