// Membaca kalimat pendek seperti "kopi 25rb gopay". Aturannya harus sama dengan
// core/.../QuickInputParser.kt. Tidak memakai lookbehind, karena iOS sebelum 16.4 belum mengenalnya:
// karakter pembatas di kiri ditangkap sebagai grup pertama lalu dibuang dari rentangnya.
import { MAX_AMOUNT } from './money.js';

const DAYS_AGO = /\b(\d{1,2}) hari (?:yang )?(?:lalu|lewat)\b/i;
const TWO_DAYS_AGO = /\b(?:kemarin lusa|kemaren lusa)\b/i;
const YESTERDAY = /\b(?:kemarin|kemaren|kmrn)\b/i;
const TRANSFER_WORDS = /\b(transfer|trf|tf|pindah|top ?up|isi saldo|tarik tunai)\b/i;
const TOP_UP_WORDS = /\b(top ?up|isi saldo)\b/i;
const INCOME_WORDS = /\b(terima|diterima|dapat|dapet|pemasukan|refund|cashback|dibayar)\b/i;
/** "1jt250rb" dipisah menjadi "1jt 250rb". */
const GLUED_UNITS = /(\d\s?(?:juta|jt|miliar|milyar|m))(?=\d)/gi;
const GROUPED = /^\d{1,3}(?:\.\d{3})+$/;
const WITH_UNIT = /(^|[^\p{L}\d.,])(?:rp\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d{1,3})?)\s*(ribu|rb|k|juta|jt|miliar|milyar|m)(?!\p{L})/giu;
const WITH_RP = /(^|[^\p{L}\d])rp\.?\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?(?![\p{L}\d])/giu;
const PLAIN = /(^|[^\p{L}\d.,])(\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{2})?(?![\p{L}\d])/giu;

const squeeze = (text) => text.replace(/\s+/g, ' ').trim();
const cleanNote = (text) => squeeze(text).replace(/^[ ,\-.]+|[ ,\-.]+$/g, '');
const cut = (text, start, end, filler = '') => text.slice(0, start) + filler + text.slice(end);

/** Semua kecocokan dengan rentang yang tidak memuat karakter pembatasnya. */
const findAll = (pattern, text) =>
  [...text.matchAll(pattern)].map((match) => ({ match, start: match.index + match[1].length, end: match.index + match[0].length }));

const MULTIPLIERS = { ribu: 1e3, rb: 1e3, k: 1e3, juta: 1e6, jt: 1e6 };
const multiplier = ({ match }) => MULTIPLIERS[match[3].toLowerCase()] ?? 1e9;

const unitValue = (found) => {
  const number = found.match[2];
  const unit = multiplier(found);
  // "1.500rb" bisa berarti 1.500 atau 1.500.000, jadi tidak ditebak.
  if (unit === 1e3 && GROUPED.test(number)) return Infinity;
  const [whole, decimals = '', extra] = number.split(/[.,]/);
  if (extra !== undefined) return Infinity;
  return Number(whole) * unit + (Number(decimals.padEnd(3, '0')) * unit) / 1000;
};
const plainValue = ({ match }) => Number(match[2].replaceAll('.', ''));
const money = (value, start, end) => (value >= 1 && value <= MAX_AMOUNT ? { value, start, end } : null);

export function findAmount(text) {
  const units = findAll(WITH_UNIT, text);
  if (units.length) {
    // "1jt 500rb" adalah satu nominal bila satuannya berurutan mengecil.
    let last = units[0];
    let total = unitValue(last);
    for (const next of units.slice(1)) {
      if (text.slice(last.end, next.start).trim() || multiplier(next) >= multiplier(last)) break;
      total += unitValue(next);
      last = next;
    }
    return money(total, units[0].start, last.end);
  }
  const [marked] = findAll(WITH_RP, text);
  if (marked) return money(plainValue(marked), marked.start, marked.end);
  // Angka kecil tanpa satuan biasanya jumlah barang ("2 kopi"), bukan harga.
  const best = findAll(PLAIN, text).filter((it) => plainValue(it) >= 100)
    .reduce((a, b) => (a && plainValue(a) >= plainValue(b) ? a : b), null);
  return best && money(plainValue(best), best.start, best.end);
}

function findDate(text) {
  const ago = DAYS_AGO.exec(text);
  if (ago && +ago[1] >= 1 && +ago[1] <= 60) return { days: +ago[1], match: ago };
  const two = TWO_DAYS_AGO.exec(text);
  if (two) return { days: 2, match: two };
  const one = YESTERDAY.exec(text);
  return one && { days: 1, match: one };
}

function findWallets(text, wallets) {
  const found = [];
  // Nama terpanjang dulu, supaya "BCA Bersama" tidak terbaca sebagai "BCA".
  for (const wallet of wallets.filter((it) => it.name.trim()).sort((a, b) => b.name.length - a.name.length)) {
    const name = wallet.name.trim().replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    const pattern = new RegExp(`(^|[^\\p{L}\\d])(?:(dari|dr|pakai|pake|via|ke)\\s+)?${name}(?![\\p{L}\\d])`, 'giu');
    const [hit] = findAll(pattern, text);
    if (!hit || found.some((it) => it.start < hit.end && hit.start < it.end)) continue;
    const word = hit.match[2]?.toLowerCase();
    found.push({ id: wallet.id, start: hit.start, end: hit.end, role: !word ? null : word === 'ke' ? 'to' : 'from' });
  }
  return found.sort((a, b) => a.start - b.start);
}

function findCategory(note, categories) {
  const isWordChar = (char) => char !== undefined && /[\p{L}\p{N}]/u.test(char);
  const lower = note.toLowerCase();
  const contains = (word) => {
    for (let at = lower.indexOf(word); at >= 0; at = lower.indexOf(word, at + 1)) {
      if (!isWordChar(lower[at - 1]) && !isWordChar(lower[at + word.length])) return true;
    }
    return false;
  };
  return categories
    .flatMap((category) => [...category.keywords, category.name.toLowerCase()].map((word) => ({ word, category })))
    .filter(({ word }) => word.trim())
    .sort((a, b) => b.word.length - a.word.length)
    .find(({ word }) => contains(word))?.category;
}

/**
 * [wallets]: {id, name}; [categories]: {id, name, type, keywords: string[]}.
 * Yang tidak dikenali dibiarkan null supaya pengguna yang melengkapi.
 */
export function parse(input, wallets, categories) {
  const clean = squeeze(input);
  // Tanggal dibaca dulu, supaya angka di "2 hari lalu" tidak dianggap nominal.
  const date = findDate(clean);
  const undated = date ? cut(clean, date.match.index, date.match.index + date.match[0].length) : clean;
  return { ...parseUndated(undated, wallets, categories), daysAgo: date?.days ?? 0 };
}

function parseUndated(input, wallets, categories) {
  const text = squeeze(input).replace(GLUED_UNITS, '$1 ');
  const amount = findAmount(text);
  const rest = squeeze(amount ? cut(text, amount.start, amount.end) : text);
  const found = findWallets(rest, wallets);
  const transfer = (walletId, toWalletId) => {
    const others = [...found].reverse().reduce((left, it) => cut(left, it.start, it.end, ' '), rest);
    const note = cleanNote(others.replace(new RegExp(TRANSFER_WORDS, 'gi'), ' '));
    return { type: 'TRANSFER', amount: amount?.value ?? null, walletId, toWalletId, categoryId: null, note };
  };

  if (TRANSFER_WORDS.test(rest) && found.length) {
    const source = found.find((it) => it.role === 'from');
    const destination = found.find((it) => it.role === 'to');
    if (found.length >= 2) {
      const from = source ?? found.find((it) => it !== destination);
      const to = destination ?? found.find((it) => it !== from);
      return transfer(from.id, to.id);
    }
    // "topup gopay 100rb": tujuan jelas, asalnya harus dipilih pengguna.
    const [only] = found;
    if (only.role === 'to' || (TOP_UP_WORDS.test(rest) && !only.role)) return transfer(null, only.id);
  }

  const [wallet] = found;
  const note = cleanNote(wallet ? cut(rest, wallet.start, wallet.end) : rest);
  const category = findCategory(note, categories);
  return {
    type: category?.type ?? (INCOME_WORDS.test(note) ? 'INCOME' : 'EXPENSE'),
    amount: amount?.value ?? null, walletId: wallet?.id ?? null, toWalletId: null, categoryId: category?.id ?? null, note,
  };
}
