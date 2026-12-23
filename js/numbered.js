// Nomor cicilan di catatan, sama dengan InstallmentNumber.kt.
const NUMBERED = /(?<![\d/.])(\d{1,3})\s?\/\s?(\d{1,3})(?![\d/.])/;
const SPOKEN = /\bke[\s-]*(\d{1,3})\s*(?:dari|\/)\s*(\d{1,3})\b/i;
const DEBT_WORD = /cicil|angsur|installment/i;

/**
 * Nomor cicilan di catatan: "IBOX Makassar 005/024" adalah cicilan ke-5 dari 24. null bila tidak ada.
 * "12/12" bisa juga tanggal atau nama promo, jadi hanya diterima bila ditulis tiga angka atau ada kata cicilan.
 */
export function installmentNumber(note) {
  const spoken = note.match(SPOKEN);
  const found = spoken ?? note.match(NUMBERED);
  if (!found) return null;
  const [text, first, second] = found;
  const [number, total] = [Number(first), Number(second)];
  if (number < 1 || total < 2 || number > total || total > 360) return null;
  if (!spoken && !(first.length === 3 && second.length === 3) && total <= 31 && !DEBT_WORD.test(note)) return null;
  const name = note.replace(text, ' ').replace(/\s+/g, ' ').replace(/^[\s,.:()-]+|[\s,.:()-]+$/g, '');
  return { name: name || 'Cicilan', number, total };
}
