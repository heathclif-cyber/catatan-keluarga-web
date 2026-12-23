// Kartu kredit: dompet yang saldonya minus karena berisi tagihan. Sama dengan Card.kt.
import { dayFromMillis, dayInMonth, monthOf } from './dates.js';

/** Tagihan yang lewat jatuh tempo masih diingatkan selama ini. */
const LATE_DAYS = 14;
/** Mulai diingatkan di Beranda sekian hari sebelum jatuh tempo. */
const REMIND_DAYS = 10;
/** Lembar tagihan terbit paling cepat sekian hari sebelum jatuh tempo; pembayaran sesudahnya untuk tagihan itu. */
const BILLED_DAYS = 20;

export const isCard = (wallet) => wallet?.kind === 'CREDIT';
export const debtOf = (wallet) => Math.max(0, -wallet.balance);

/** [payments] tanggal pembayaran ke kartu ini. due null bila tanggalnya tidak diisi. */
export function cardStatus(wallet, payments, today) {
  const debt = debtOf(wallet);
  if (!wallet.due_day) return { wallet, debt, due: null, needsPayment: false };
  const current = monthOf(today);
  const since = Math.max(today - LATE_DAYS, dayFromMillis(wallet.created_at));
  const due = [-1, 0, 1, 2].map((it) => dayInMonth(current + it, wallet.due_day))
    .find((it) => it >= since && !payments.some((day) => day > it - BILLED_DAYS && day <= it + LATE_DAYS));
  return { wallet, debt, due, needsPayment: debt > 0 && due - today <= REMIND_DAYS };
}

const FEE = /\b(bunga|interest|denda|charge|charges|fee|biaya|materai|meterai|iuran tahunan|annual|admin|administrasi)\b/i;
const NOT_FEE = /\b(toko|beli|karangan|buket|florist)\b|\b0\s?%/i;
/** Uang yang tidak menjadi barang apa pun: bunga, denda, dan biaya kartu. */
export const isCardFee = (note) => FEE.test(note) && !NOT_FEE.test(note);

const PAYMENT = /\b(payment|pymt|pembayaran|bayar|pelunasan)\b/i;
const CARD = /\b(kartu kredit|credit card|cc)\b/i;
/** Nama aplikasi bank yang tertulis di lembar tagihan. */
const BANK_APPS = [[/\b(livin|mandiri)\b/i, 'mandiri'], [/\b(m-?bca|klikbca|mybca|bca)\b/i, 'bca'], [/\b(brimo|bri)\b/i, 'bri'], [/\b(wondr|bni)\b/i, 'bni'], [/\b(octo|cimb)\b/i, 'cimb']];

const words = (text) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const named = (place, wallets) => wallets.find((it) => words(place).includes(words(it.name)));

/**
 * Pembayaran tagihan kartu yang terbaca di mutasi, dari sisi kartu atau sisi bank: dompet lawannya, atau null.
 * [usual] dompet yang terakhir dipakai membayar kartu, kalau namanya tidak tertulis.
 */
export function cardPayment({ place, income }, own, wallets, usual = null) {
  const wallet = wallets.find((it) => it.id === own);
  if (!wallet || !PAYMENT.test(place)) return null;
  if (isCard(wallet)) {
    if (!income) return null;
    const sources = wallets.filter((it) => !isCard(it));
    const bank = BANK_APPS.find(([pattern]) => pattern.test(place))?.[1];
    return named(place, sources) ?? (bank && sources.find((it) => words(it.name).includes(` ${bank} `)))
      ?? sources.find((it) => it.id === usual) ?? sources.find((it) => it.kind === 'BANK') ?? sources[0] ?? null;
  }
  if (income) return null;
  const cards = wallets.filter(isCard);
  return named(place, cards) ?? (CARD.test(place) && cards.length === 1 ? cards[0] : null);
}
