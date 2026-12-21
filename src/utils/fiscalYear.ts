export interface FiscalPeriodOption {
  label: string;
  startDate: string;
  endDate: string;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isoDate(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month - 1, day));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function getFiscalYearBounds(startYear: number, startMonth: number, startDay: number): {
  startDate: string;
  endDate: string;
  label: string;
} {
  const m = Math.min(12, Math.max(1, Number(startMonth) || 4));
  const d = Math.min(28, Math.max(1, Number(startDay) || 1));
  const start = new Date(Date.UTC(startYear, m - 1, d));
  const end = new Date(Date.UTC(startYear + 1, m - 1, d - 1));
  const startDate = `${start.getUTCFullYear()}-${pad2(start.getUTCMonth() + 1)}-${pad2(start.getUTCDate())}`;
  const endDate = `${end.getUTCFullYear()}-${pad2(end.getUTCMonth() + 1)}-${pad2(end.getUTCDate())}`;
  const endYear = end.getUTCFullYear();
  const label =
    startYear === endYear
      ? `FY ${startYear}`
      : `FY ${startYear}/${String(endYear).slice(2)}`;
  return { startDate, endDate, label };
}

export function describeFiscalYear(startMonth: number, startDay: number): string {
  const m = Math.min(12, Math.max(1, Number(startMonth) || 4));
  const d = Math.min(28, Math.max(1, Number(startDay) || 1));
  const end = new Date(Date.UTC(2025, m - 1, d - 1));
  return `${d} ${MONTH_NAMES[m - 1]} – ${end.getUTCDate()} ${MONTH_NAMES[end.getUTCMonth()]}`;
}

export function getFiscalYearOptions(
  startMonth: number,
  startDay: number,
  referenceDate: Date = new Date()
): FiscalPeriodOption[] {
  const m = Math.min(12, Math.max(1, Number(startMonth) || 4));
  const d = Math.min(28, Math.max(1, Number(startDay) || 1));
  const refYear = referenceDate.getUTCFullYear();
  const currentStartCandidate = Date.UTC(refYear, m - 1, d);
  const currentFyStartYear = referenceDate.getTime() >= currentStartCandidate ? refYear : refYear - 1;

  const fyCurrent = getFiscalYearBounds(currentFyStartYear, m, d);
  const fyPrev = getFiscalYearBounds(currentFyStartYear - 1, m, d);
  const fyPrev2 = getFiscalYearBounds(currentFyStartYear - 2, m, d);

  return [
    fyCurrent,
    fyPrev,
    fyPrev2,
    { label: `Calendar ${refYear}`, startDate: isoDate(refYear, 1, 1), endDate: isoDate(refYear, 12, 31) },
    { label: `Calendar ${refYear - 1}`, startDate: isoDate(refYear - 1, 1, 1), endDate: isoDate(refYear - 1, 12, 31) },
  ];
}

export const FISCAL_MONTH_OPTIONS = MONTH_NAMES.map((label, i) => ({
  value: String(i + 1),
  label,
}));
