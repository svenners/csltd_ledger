export class HttpError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export type VatTreatment =
  | 'STANDARD'
  | 'REDUCED'
  | 'ZERO'
  | 'EXEMPT'
  | 'REVERSE_CHARGE'
  | 'OUTSIDE_SCOPE';

export type CategoryType = 'Income' | 'Expense' | 'Asset' | 'Liability' | 'Equity';

export interface CategoryRow {
  id: number;
  code: string;
  name: string;
  type: CategoryType;
  default_vat: number;
  vat_treatment: VatTreatment;
  description: string | null;
}

export interface TransactionRow {
  id: number;
  date: string;
  description: string;
  amount_pence: number; // Positive = credit/inflow, Negative = debit/outflow
  category_id: number | null;
  vat_rate: number | null;
  vat_treatment: VatTreatment | null;
  is_reviewed: number;
  reference: string | null;
  bank_name: string | null;
  sort_code: string | null;
  account_number: string | null;
  statement_id: number | null;
  notes: string | null;
  created_at: string;
}

export interface TransactionSplitRow {
  id: number;
  transaction_id: number;
  category_id: number;
  amount_pence: number; // Signed integer pence matching parent direction
  vat_rate: number;
  vat_treatment: VatTreatment;
  description: string | null;
}

export interface EffectiveLedgerLine {
  transaction_id: number;
  split_id: number | null;
  date: string;
  description: string;
  gross_pence: number; // Signed: >0 inflow, <0 outflow
  net_pence: number;   // Signed
  vat_pence: number;   // Signed
  category_id: number | null;
  category_code: string;
  category_name: string;
  category_type: CategoryType | null;
  vat_rate: number;
  vat_treatment: VatTreatment;
  reference: string | null;
  bank_name: string | null;
  sort_code: string | null;
  account_number: string | null;
}

export interface VatBoxSummary {
  box1: number; // VAT due on sales & other outputs (pence)
  box2: number; // VAT due on acquisitions (NI goods / reverse charge) (pence)
  box3: number; // Total VAT due (box1 + box2) (pence)
  box4: number; // VAT reclaimed on purchases & inputs (pence)
  box5: number; // Net VAT to pay HMRC or reclaim (box3 - box4) (pence)
  box6: number; // Total value of sales & outputs ex VAT (pence, displayed whole £ on HMRC)
  box7: number; // Total value of purchases & inputs ex VAT (pence, incl. zero-rated/exempt)
  box8: number; // Total value of supplies of goods to NI/EU ex VAT (pence)
  box9: number; // Total value of acquisitions of goods from NI/EU ex VAT (pence)
  periodStart: string;
  periodEnd: string;
  filingDueDate: string; // HMRC statutory deadline: 1 calendar month + 7 days after period end
  accountingBasis: 'Cash Basis (Bank Transactions)';
  lineCount: number;
  uncategorizedCount: number;
}
