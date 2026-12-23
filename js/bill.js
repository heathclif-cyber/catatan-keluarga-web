// Tagihan rutin: listrik, WiFi, BPJS. Bukan utang, jadi tidak ikut rasio cicilan. Sama dengan Bill.kt.
import { dayFromMillis, dayInMonth, monthOf } from './dates.js';
import { nameId } from './ids.js';

/** Tagihan bulan lalu yang belum dibayar masih diingatkan selama ini. */
const LATE_DAYS = 14;
/** Mulai diingatkan di Beranda sekian hari sebelum jatuh tempo. */
const REMIND_DAYS = 10;

const LOOKS_LIKE_BILL = /\b(listrik|pln|pdam|air|wifi|indihome|internet|bpjs|pulsa|paket data|sampah|iuran|asuransi|langganan|netflix|spotify)\b/i;
const IS_DEBT = /\b(cicilan|kredit|angsuran)\b/i;
/** Tagihan yang dulu dimasukkan ke Cicilan karena belum ada tempatnya. */
export const looksLikeBill = (name) => LOOKS_LIKE_BILL.test(name) && !IS_DEBT.test(name);
/** Yang nominalnya biasanya berubah tiap bulan. */
export const usuallyVaries = (name) => /\b(listrik|pln|pdam|air|pulsa)\b/i.test(name);

export const billDue = (bill, month) => dayInMonth(month, bill.day_of_month);
/** Selalu sama untuk bulan yang sama, jadi satu bulan tidak mungkin tercatat dua kali. */
export const paymentId = (bill, month) => nameId(`${bill.id}:${month}`);

/** Yang jatuh temponya sudah lewat saat dibuat mulai dihitung bulan depan. */
export const firstBillMonth = (day, today) => monthOf(today) + (dayInMonth(monthOf(today), day) < today ? 1 : 0);

const words = (text) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** Pembayaran untuk [month]: dari tombol Bayar, atau yang dicatat sendiri dengan nama tagihannya. */
export function billPayment(bill, month, payments) {
  const id = paymentId(bill, month);
  return payments.find((it) => it.id === id)
    ?? payments.find((it) => !it.installment_id && it.category_id === bill.category_id
      && monthOf(dayFromMillis(it.occurred_at)) === month && words(it.note).includes(words(bill.name)))
    ?? null;
}

/** Keadaan satu tagihan hari ini. [payments] pengeluaran beberapa bulan terakhir, terbaru lebih dulu. */
export function billStatus(bill, payments, today) {
  const current = monthOf(today);
  const last = current - 1;
  const isLate = !bill.is_fixed && last >= bill.first_month && today - billDue(bill, last) <= LATE_DAYS && !billPayment(bill, last, payments);
  const month = isLate ? last : Math.max(current, bill.first_month);
  const due = billDue(bill, month);
  const payment = billPayment(bill, month, payments);
  const latest = payments.find((it) => it.installment_id === bill.id) ?? billPayment(bill, current, payments) ?? billPayment(bill, last, payments);
  return {
    bill, month, due, payment,
    /** Nominal tagihan berubah-ubah diperkirakan dari pembayaran terakhir. */
    estimate: bill.is_fixed ? bill.amount : latest?.amount ?? bill.amount,
    needsPayment: !bill.is_fixed && !payment && due - today <= REMIND_DAYS,
  };
}

/** Yang belum dibayar di [period], jadi belum mengurangi saldo. */
export function billsPendingIn(bills, payments, period, today) {
  let total = 0;
  for (const bill of bills) {
    const { estimate } = billStatus(bill, payments, today);
    for (let month = Math.max(bill.first_month, monthOf(period.start)); month <= monthOf(period.lastDay); month++) {
      const due = billDue(bill, month);
      if (due < period.start || due >= period.until || (bill.is_fixed && due <= today)) continue;
      if (!billPayment(bill, month, payments)) total += estimate;
    }
  }
  return total;
}
