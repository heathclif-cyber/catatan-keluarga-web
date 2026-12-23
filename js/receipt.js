// Foto struk, sama dengan Receipt.kt.
import { dayFromMillis, fromIso, today } from './dates.js';

const LONGEST_SIDE = 2000;
/** Foto diperkecil dulu, supaya hemat kuota dan biaya. Hasilnya JPEG dalam base64. */
export async function shrinkPhoto(file) {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
}

/**
 * Membandingkan struk dengan yang sudah tercatat. same: transaksi yang sama, jadi dilewati.
 * similar: hanya mirip, jadi ditanyakan. Isinya nama dompet, nominal, dan harinya.
 */
export function compareReceipt({ amount, date, wallet }, ledger) {
  const day = date ? fromIso(date) : today();
  const near = ledger.between(day - 3, day + 4).filter((it) => it.type === 'EXPENSE' && it.amount === amount);
  const isSame = (it) => dayFromMillis(it.occurred_at) === day && (!wallet || ledger.walletName(it.wallet_id) === wallet);
  const same = near.find(isSame) ?? null;
  return { day, same, similar: same ? null : near[0] ?? null };
}
