// Angka dan kalimat di Beranda dan Laporan, sama dengan HomeViewModel.kt, HomeScreen.kt, dan ReportScreen.kt.
import { billsPendingIn } from './bill.js';
import { PayPeriod, dayMonth } from './dates.js';
import { pendingIn } from './ledger.js';
import { rupiah } from './money.js';

const sum = (rows, type) => rows.reduce((total, row) => (row.type === type ? total + row.total : total), 0);

export function monthPace(ledger, today) {
  const period = PayPeriod.of(today, ledger.preferences.payday);
  const totals = ledger.categoryTotals(period);
  const spending = ledger.dailySpending(period);
  const previous = ledger.dailySpending(period.plus(-1));
  const income = sum(totals, 'INCOME');
  const expense = sum(totals, 'EXPENSE');
  const reached = period.numberOf(today);
  const debts = ledger.installments().reduce((total, it) => total + pendingIn(it, period, today), 0);
  const bills = billsPendingIn(ledger.bills(), ledger.billPayments(today), period, today);
  return {
    today, period, spending, income, expense, left: income - expense,
    /** Bagian pemasukan yang belum terpakai; tinggi permukaan air. */
    leftShare: income > 0 ? Math.min(1, Math.max(0, (income - expense) / income)) : expense > 0 ? 0 : 1,
    previousToDate: previous.size ? [...previous].reduce((total, [day, amount]) => (day <= reached ? total + amount : total), 0) : null,
    topCategories: totals.filter((it) => it.type === 'EXPENSE').slice(0, 3),
    /** Cicilan dan tagihan periode ini yang belum dibayar; belum mengurangi saldo, tetapi perlu disisihkan. */
    reserved: debts + bills,
    reservedFor: debts && bills ? 'cicilan dan tagihan' : bills ? 'tagihan' : 'cicilan',
    /** Hari ini ikut dihitung. */
    daysLeft: period.days - reached + 1,
  };
}

export function headline({ income, left, period }) {
  if (income === 0) return `Keluar ${period.unit} ini`;
  if (left < 0) return 'Lebih dari pemasukan';
  return period.isCalendarMonth ? 'Sisa bulan ini' : 'Sisa sampai gajian';
}

export function advice({ income, left, period, daysLeft, reserved, reservedFor }, hidden) {
  const calendar = period.isCalendarMonth;
  if (income === 0) return 'Catat pemasukan supaya sisa uangnya terlihat.';
  if (left <= 0) return 'Pengeluaran sudah melewati pemasukan yang tercatat.';
  if (hidden) return `${daysLeft} hari lagi sampai ${calendar ? 'akhir bulan' : 'gajian'}`;
  if (daysLeft === 1 && reserved === 0) return calendar ? 'Hari terakhir bulan ini' : 'Besok gajian';
  if (left <= reserved) return `Semuanya perlu disisihkan untuk ${reservedFor} ${rupiah(reserved)} ${period.unit} ini.`;
  // Dibulatkan ke bawah ke ribuan: angka perkiraan tidak perlu serinci rupiah.
  const daily = Math.floor((left - reserved) / daysLeft / 1000) * 1000;
  return `Sekitar ${rupiah(daily)} per hari sampai tanggal ${calendar ? period.days : dayMonth(period.lastDay)}`
    + (reserved > 0 ? `, setelah menyisihkan ${reservedFor} ${rupiah(reserved)}` : '');
}

/** Kalimat pembanding yang netral: menyebut selisih, tidak menghakimi. */
export function comparison({ previousToDate, expense, period }) {
  if (previousToDate === null) return null;
  const before = period.isCalendarMonth ? 'bulan lalu di tanggal yang sama' : 'periode lalu di hari yang sama';
  if (previousToDate === expense) return `Pengeluaran sama dengan ${before}.`;
  return expense < previousToDate
    ? `${rupiah(previousToDate - expense)} lebih hemat dari ${before}.`
    : `${rupiah(expense - previousToDate)} lebih banyak dari ${before}.`;
}

/** [offset] 0 berarti periode berjalan, -1 sebelumnya. */
export function report(ledger, today, offset) {
  const period = PayPeriod.of(today, ledger.preferences.payday).plus(offset);
  const totals = ledger.categoryTotals(period);
  const previous = ledger.categoryTotals(period.plus(-1));
  const lines = (type) => {
    const rows = totals.filter((it) => it.type === type);
    const total = sum(rows, type);
    // Periode berjalan belum selesai, jadi tidak adil dibandingkan dengan periode penuh.
    const comparable = offset < 0 && previous.some((it) => it.type === type);
    return rows.map((row) => ({
      ...row, share: row.total / total,
      previous: comparable ? previous.find((it) => it.type === type && it.categoryId === row.categoryId)?.total ?? 0 : null,
    }));
  };
  const expenses = lines('EXPENSE');
  const incomes = lines('INCOME');
  return {
    period, expenses, incomes, expenseTotal: sum(expenses, 'EXPENSE'), incomeTotal: sum(incomes, 'INCOME'),
    history: ledger.spendingHistory(period, 6), hasNext: offset < 0,
  };
}

export function syncText({ account, status, pending }, clock) {
  const waiting = pending > 0 ? ` ${pending} perubahan belum terkirim.` : '';
  if (!account) return `Anda perlu masuk lagi supaya catatan keluarga tetap sama.${waiting}`;
  if (status.running) return 'Sedang menyamakan catatan...';
  if (status.problem === 'OFFLINE') return `Belum tersambung ke server. Dicoba lagi otomatis.${waiting}`;
  if (status.problem === 'REJECTED') return `Server menolak perubahan. Coba perbarui aplikasinya.${waiting}`;
  if (status.lastSuccess && pending === 0) return `Semua catatan sudah sama, dicek ${clock(status.lastSuccess).replace(/^(Hari ini|Kemarin)/, (it) => it.toLowerCase())}.`;
  return `Menunggu giliran sinkronisasi.${waiting}`;
}
