// Anggaran belanja per minggu, Senin sampai Minggu. Sama dengan Budget.kt.
import { dayFromMillis } from './dates.js';

export const BUDGET_CATEGORIES = ['Makan & minum', 'Belanja harian', 'Hiburan'];
/** Sudah punya pengingat dan jadwalnya sendiri. */
export const NOT_BUDGETED = ['Tagihan', 'Cicilan'];
export const NO_BUDGET = { amount: 0, categories: [], at: 0 };
/** Sarannya dihitung dari paling banyak sekian minggu terakhir. */
export const WEEKS = 8;

/** Hari Senin di minggu yang sama; hari 0 adalah Kamis. */
export const mondayOf = (day) => day - ((((day + 3) % 7) + 7) % 7);

const totalIn = (spending, from, until) => spending.reduce((sum, it) => (it.day >= from && it.day < until ? sum + it.amount : sum), 0);

/** [spending] {day, amount} dari kategori yang dianggarkan. null bila tidak dianggarkan. */
export function budgetStatus({ amount, at }, spending, today) {
  if (!amount) return null;
  const monday = mondayOf(today);
  const since = dayFromMillis(at);
  const spent = totalIn(spending, monday, monday + 7);
  // Hanya minggu yang dianggarkan penuh yang bisa mengurangi jatah minggu sesudahnya.
  const excess = (from, total) => (since <= from ? Math.min(amount, Math.max(0, total - amount)) : 0);
  const carried = excess(monday - 7, totalIn(spending, monday - 7, monday));
  const allowance = amount - carried;
  const left = allowance - spent;
  const daysLeft = monday + 7 - today;
  return {
    spent, carried, allowance, left,
    /** Hari ini ikut dihitung. */
    daysLeft,
    perDay: Math.max(0, Math.floor(left / daysLeft / 1000) * 1000),
    /** Pengurang jatah minggu depan. */
    next: excess(monday, spent),
    level: left < 0 ? 'OVER' : spent * 100 >= allowance * 80 ? 'NEAR' : 'OK',
  };
}

/** Rata-rata minggu penuh terakhir dikurangi 10%. [first] hari pertama ada pengeluaran. null bila belum dua minggu. */
export function suggestBudget(spending, first, today) {
  if (first === null) return null;
  const monday = mondayOf(today);
  const weeks = Math.min(WEEKS, (monday - mondayOf(first + 6)) / 7);
  if (weeks < 2) return null;
  const average = Math.floor(totalIn(spending, monday - weeks * 7, monday) / weeks);
  const amount = Math.floor((average * 9) / 10 / 10_000) * 10_000;
  return amount ? { weeks, average, amount } : null;
}

/** Kalimat di bawah sisanya. */
export function budgetAdvice(it, show) {
  if (it.left < 0) return it.next ? `Jatah minggu depan berkurang ${show(it.next)}.` : 'Tahan dulu yang bisa ditunda sampai Senin.';
  if (it.left === 0) return 'Jatah minggu ini sudah habis.';
  if (it.daysLeft === 1) return 'Hari ini hari terakhir minggu ini.';
  if (!it.perDay) return 'Tinggal sedikit, usahakan cukup sampai hari Minggu.';
  return `Aman ${show(it.perDay)} per hari sampai hari Minggu.`;
}

export const budgetUsed = (it, show) => `Terpakai ${show(it.spent)} dari ${show(it.allowance)}.${
  it.carried ? ` Jatahnya berkurang ${show(it.carried)} karena minggu lalu lewat.` : ''}`;
