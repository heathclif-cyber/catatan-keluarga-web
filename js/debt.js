// Rasio cicilan terhadap penghasilan, sama dengan Debt.kt.
import { monthOf } from './dates.js';
import { nextDue, remaining } from './ledger.js';

export const DEBT_KINDS = { HOME: ['Rumah', 'home'], VEHICLE: ['Kendaraan', 'cat_transport'], BUSINESS: ['Usaha', 'cat_business'], CONSUMER: ['Konsumtif', 'cat_groceries'] };

/** Persen dari penghasilan: anjuran OJK untuk semua cicilan dan untuk utang konsumtif, lalu batas berat. */
export const SAFE = 30;
export const SAFE_CONSUMER = 10;
export const HEAVY = 35;

export const level = (perMonth, income) => (perMonth * 100 <= income * SAFE ? 'HEALTHY' : perMonth * 100 <= income * HEAVY ? 'CAREFUL' : 'HEAVY');
export const LEVELS = {
  HEALTHY: ['Sehat', 'Masih di dalam batas 30% yang dianjurkan OJK.'],
  CAREFUL: ['Hati-hati', 'Sudah lewat batas 30%. Sebaiknya jangan menambah utang dulu.'],
  HEAVY: ['Berat', 'Sudah lewat 35%. Utamakan melunasi yang ada sebelum menambah utang.'],
};

/** "8,5%" */
export const percent = (amount, income) => {
  const tenths = Math.floor((amount * 1000 + income / 2) / income);
  return `${Math.floor(tenths / 10)}${tenths % 10 ? `,${tenths % 10}` : ''}%`;
};

const sum = (items, value = (it) => it.amount) => items.reduce((total, it) => total + value(it), 0);

export function debtSummary(items, income, today) {
  const next = monthOf(today) + 1;
  const unfinished = items.filter((it) => remaining(it, today) > 0);
  // Yang baru mulai dua bulan lagi atau lebih belum menjadi beban sekarang.
  const running = unfinished.filter((it) => monthOf(nextDue(it, today)) <= next);
  const perMonth = sum(running);
  const consumer = sum(running.filter((it) => it.kind === 'CONSUMER'));
  const ends = [...new Set(unfinished.map((it) => it.last_month))].sort((a, b) => a - b);
  const room = Math.max(0, Math.floor((income * SAFE) / 100) - perMonth);
  return {
    income, perMonth, consumer, room,
    consumerRoom: Math.min(room, Math.max(0, Math.floor((income * SAFE_CONSUMER) / 100) - consumer)),
    outstanding: sum(unfinished, (it) => it.amount * remaining(it, today)),
    unsorted: unfinished.filter((it) => !it.kind).length,
    /** Beban per bulan setelah tiap cicilan lunas. */
    steps: ends.map((month) => ({
      month, names: unfinished.filter((it) => it.last_month === month).map((it) => it.name),
      after: sum(unfinished.filter((it) => it.first_month <= month + 1 && it.last_month > month)),
    })),
  };
}

const NOT_ROUTINE = /\b(thr|bonus)\b/i;

/**
 * Rata-rata gaji per periode dari yang tercatat, tanpa THR dan bonus. [salaries]: {offset, amount, note},
 * dengan offset 0 untuk periode berjalan. Periode yang belum selesai hanya dipakai bila belum ada yang selesai,
 * karena gaji anggota lain mungkin belum masuk.
 */
export function estimateIncome(salaries) {
  const totals = new Map();
  for (const { offset, amount, note } of salaries) if (!NOT_ROUTINE.test(note)) totals.set(offset, (totals.get(offset) ?? 0) + amount);
  const finished = [...totals].filter(([offset]) => offset < 0).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, total]) => total);
  if (finished.length) return Math.floor(finished.reduce((a, b) => a + b) / finished.length);
  return Math.max(0, ...totals.values()) || null;
}
