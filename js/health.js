// Uang yang disisihkan dan dana darurat, sama dengan Health.kt.

/** Persen penghasilan yang disisihkan: minimal, lalu ideal. */
export const SAVE_MIN = 10;
export const SAVE_IDEAL = 20;
/** Dana darurat, dalam bulan pengeluaran. */
export const FUND_MIN = 3;
export const FUND_IDEAL = 6;

const sum = (rows, key) => rows.reduce((total, it) => total + it[key], 0);

/**
 * [periods] {income, expense} dari periode yang sudah selesai; [savings] saldo dompet tabungan, null bila belum ada yang ditandai.
 * Persen dan bulan disimpan sebagai sepersepuluh, dibulatkan ke bawah, supaya angkanya tidak pernah terlihat lebih baik dari aslinya.
 */
export function health(periods, savings) {
  const earning = periods.filter((it) => it.income > 0);
  const spending = periods.filter((it) => it.expense > 0);
  const income = sum(earning, 'income');
  const saved = income - sum(earning, 'expense');
  const monthly = spending.length ? Math.floor(sum(spending, 'expense') / spending.length) : 0;
  const rate = income ? Math.floor((saved * 1000) / income) : null;
  const months = savings === null || !monthly ? null : Math.floor((Math.max(0, savings) * 10) / monthly);
  return {
    count: earning.length, rate, saved: earning.length ? Math.trunc(saved / earning.length) : 0,
    saveLevel: rate === null ? null : rate >= SAVE_IDEAL * 10 ? 'GOOD' : rate >= SAVE_MIN * 10 ? 'FAIR' : 'LOW',
    monthly, savings, months, fundLevel: months === null ? null : months >= FUND_IDEAL * 10 ? 'GOOD' : months >= FUND_MIN * 10 ? 'FAIR' : 'LOW',
    /** Yang masih perlu dikumpulkan sampai batas minimal. */
    missing: Math.max(0, monthly * FUND_MIN - (savings ?? 0)),
  };
}

/** 125 menjadi "12,5" */
export const tenths = (value) => `${value < 0 ? '-' : ''}${Math.floor(Math.abs(value) / 10)}${value % 10 ? `,${Math.abs(value % 10)}` : ''}`;
