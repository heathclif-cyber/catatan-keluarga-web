// Foto struk, tangkapan layar, dan PDF mutasi. Sama dengan Scan.kt dan ReceiptPhoto.kt.
import { FamilyError } from './client.js';
import { cardPayment } from './card.js';
import { dayFromMillis, fromIso, today } from './dates.js';
import { installmentNumber } from './numbered.js';
import { basketOf } from './prices.js';

const LONGEST_SIDE = 2000;
/** Tangkapan layar panjang dipotong, karena kalau diperkecil sekaligus tulisannya tidak terbaca. */
const SLICE = { width: 1080, height: 1800, overlap: 160, ratio: 2.5 };
const MAX_IMAGES = 12;
/** Panjang base64, sama dengan batas di server. */
const MAX_SIZE = 10_000_000;

/** Bagian gambar yang dikirim: {top, height} dalam piksel asli dan skalanya. */
export function slices(width, height) {
  if (height / width <= SLICE.ratio) return { scale: Math.min(1, LONGEST_SIDE / Math.max(width, height)), parts: [{ top: 0, height }] };
  const scale = Math.min(1, SLICE.width / width);
  const tall = Math.round(SLICE.height / scale);
  const step = tall - Math.round(SLICE.overlap / scale);
  const parts = [];
  for (let top = 0; ; top += step) {
    parts.push({ top, height: Math.min(tall, height - top) });
    if (top + tall >= height) return { scale, parts };
  }
}

async function shrinkPhoto(file) {
  const picture = await createImageBitmap(file);
  const { scale, parts } = slices(picture.width, picture.height);
  if (parts.length > MAX_IMAGES) throw new FamilyError('Gambarnya terlalu panjang. Potong menjadi beberapa bagian dulu.');
  const canvas = document.createElement('canvas');
  const images = parts.map(({ top, height }) => {
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext('2d').drawImage(picture, 0, top, picture.width, height, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
  });
  picture.close();
  return images;
}

const readBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

const isPdf = (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

/** Menyiapkan berkas untuk dikirim: {images} atau {pdf}, dalam base64. */
export async function prepareFiles(files) {
  const pdfs = files.filter(isPdf);
  if (pdfs.length) {
    if (files.length > 1) throw new FamilyError('Pilih satu PDF saja, tanpa gambar lain.');
    if (pdfs[0].size * 4 / 3 > MAX_SIZE) throw new FamilyError('PDF-nya terlalu besar. Pilih rentang tanggal yang lebih pendek.');
    return { pdf: await readBase64(pdfs[0]) };
  }
  const images = [];
  for (const file of files) images.push(...await shrinkPhoto(file));
  if (images.length > MAX_IMAGES || images.reduce((sum, it) => sum + it.length, 0) > MAX_SIZE) throw new FamilyError('Gambarnya terlalu banyak. Pilih lebih sedikit, lalu ulangi.');
  return { images };
}

/** Transaksi tercatat [it] searah dengan [row]; transfer dilihat dari sisi dompetnya. */
const isSameWay = (it, row) => it.type === 'TRANSFER' || it.type === (row.income ? 'INCOME' : 'EXPENSE');
/** Pembayaran kartu yang dulu dicatat sebagai pengeluaran dari bank, atau pemasukan di kartu. */
const isOtherSide = (it, row) => row.paysCard && it.type !== 'TRANSFER' && it.wallet_id !== row.own;
const sideOf = (it, row) => (it.type === 'TRANSFER' && row.income ? it.to_wallet_id : it.wallet_id);

/**
 * Mengubah hasil baca menjadi calon transaksi dan mencocokkannya satu lawan satu dengan yang sudah tercatat.
 * SAME: nominal, hari, dan dompetnya sama, jadi dilewati. SIMILAR: nominalnya sama tetapi harinya selisih
 * paling banyak tiga atau dompetnya beda, jadi ditanyakan.
 * [walletId] dompet pilihan pengguna untuk semuanya; [fallback] dipakai bila dompetnya tidak diketahui.
 * [payers] dompet lawan yang dipilih pengguna untuk pembayaran kartu, sesuai urutan [items].
 */
export function resolveItems(items, ledger, { walletId = null, fallback = null, payers = [] } = {}) {
  const all = ledger.wallets();
  const wallets = new Map(all.map((it) => [it.name, it.id]));
  const payer = ledger.usualPayerId();
  const habits = ledger.habits();
  const purchases = ledger.purchases();
  const rows = items.map((item, index) => {
    const known = walletId ?? wallets.get(item.wallet) ?? null;
    const own = known ?? fallback;
    const paid = cardPayment(item, own, all, payer);
    const other = (paid && payers[index]) ?? wallets.get(item.other) ?? paid?.id ?? null;
    const isTransfer = Boolean(other && own && other !== own);
    const type = isTransfer ? 'TRANSFER' : item.income ? 'INCOME' : 'EXPENSE';
    const categories = ledger.categories(type);
    // Kategori yang pernah dipilih untuk nama yang sama mengalahkan tebakan AI.
    const habit = habits.find((it) => it.type === type && item.place && it.note.toLowerCase() === item.place.toLowerCase());
    return {
      item, type, income: Boolean(item.income), known, own, paysCard: isTransfer && Boolean(paid), day: item.date ? fromIso(item.date) : today(),
      walletId: isTransfer && item.income ? other : own, toWalletId: isTransfer ? (item.income ? own : other) : null,
      categoryId: isTransfer ? null : (categories.find((it) => it.id === habit?.categoryId) ?? categories.find((it) => it.name === item.category))?.id ?? null,
      status: 'NEW', match: null, basket: isTransfer ? null : basketOf(item, purchases),
      /** Nomor cicilan yang terbaca; [asDebt] pilihan pengguna untuk mencatatnya sebagai cicilan. */
      debt: type === 'EXPENSE' ? installmentNumber(item.place) : null, asDebt: true,
    };
  });
  if (!rows.length) return rows;

  const byAmount = new Map();
  const days = rows.map((it) => it.day);
  for (const it of ledger.between(days.reduce((a, b) => Math.min(a, b)) - 3, days.reduce((a, b) => Math.max(a, b)) + 4)) {
    if (!byAmount.has(it.amount)) byAmount.set(it.amount, []);
    byAmount.get(it.amount).push({ it, day: dayFromMillis(it.occurred_at) });
  }
  const take = (row, status, fits) => {
    const near = byAmount.get(row.item.amount) ?? [];
    const found = near.filter((one) => Math.abs(one.day - row.day) <= 3 && fits(one))
      .sort((a, b) => Math.abs(a.day - row.day) - Math.abs(b.day - row.day))[0];
    if (!found) return;
    near.splice(near.indexOf(found), 1);
    Object.assign(row, { status, match: found.it });
  };
  // Yang sama persis dipasangkan dulu, supaya tidak direbut oleh yang hanya mirip.
  for (const row of rows) take(row, 'SAME', ({ it, day }) => isSameWay(it, row) && day === row.day && (!row.known || sideOf(it, row) === row.known));
  for (const row of rows) if (row.status === 'NEW') take(row, 'SIMILAR', ({ it }) => isSameWay(it, row) || isOtherSide(it, row));
  // Sudah tercatat tanpa daftar barang: catatannya tidak digandakan, barangnya ditambahkan.
  for (const row of rows) row.attach = row.status === 'SAME' && row.match.type === 'EXPENSE' && Boolean(row.basket) && !row.match.basket;
  return rows;
}

/** Hasil baca yang berisi banyak transaksi, untuk dipilih mana yang dicatat. */
export class Review {
  constructor(items, ledger) {
    this.ledger = ledger;
    this.items = items;
    this.fallback = ledger.usualWalletId();
    this.payers = [];
    this.setWallet(null);
  }

  setWallet(walletId) {
    const before = this.rows;
    this.pickedWallet = walletId;
    this.rows = resolveItems(this.items, this.ledger, { walletId, fallback: this.fallback, payers: this.payers });
    this.rows.forEach((row, index) => {
      const old = before?.[index];
      // Pilihan tangan tetap dipakai selama hasil pencocokannya tidak berubah.
      row.checked = old?.status === row.status ? old.checked : row.attach || (row.status === 'NEW' && row.item.clear && Boolean(row.item.date));
      if (old) row.asDebt = old.asDebt;
      if (old?.picked && old.type === row.type) Object.assign(row, { categoryId: old.categoryId, picked: true });
    });
  }

  /** Mengganti dompet lawan sebuah pembayaran kartu. */
  setPayer(row, id) {
    this.payers[this.rows.indexOf(row)] = id;
    this.setWallet(this.pickedWallet);
  }

  /** Dompet yang sama untuk semuanya, atau null bila campuran. */
  get walletId() {
    const ids = new Set(this.rows.map((it) => (it.type === 'TRANSFER' && it.income ? it.toWalletId : it.walletId)));
    return ids.size === 1 ? [...ids][0] : null;
  }

  setCategory(row, id) { Object.assign(row, { categoryId: id || null, picked: true }); }

  get sections() {
    const attaching = this.rows.filter((it) => it.attach);
    const skipped = this.rows.filter((it) => it.status === 'SAME' && !it.attach);
    const asking = this.rows.filter((it) => it.status === 'SIMILAR' || (it.status === 'NEW' && !(it.item.clear && it.item.date)));
    return { asking, fresh: this.rows.filter((it) => !skipped.includes(it) && !asking.includes(it) && !it.attach), attaching, skipped };
  }

  get chosen() { return this.rows.filter((it) => it.checked && it.walletId); }

  async undo(ids) {
    if (this.moved) await this.ledger.undoInstallments(this.moved);
    await this.ledger.deleteAll(ids);
  }

  /** Nomor transaksi yang baru; yang hanya ditambahi daftar barang tidak ikut. */
  async save() {
    const noon = 12 * 3_600_000;
    for (const it of this.chosen) if (it.attach) await this.ledger.attachBasket(it.match.id, it.basket);
    const rows = this.chosen.filter((it) => !it.attach);
    const ids = await this.ledger.saveAll(rows.map((it) => ({
      type: it.type, amount: it.item.amount, walletId: it.walletId, toWalletId: it.toWalletId, categoryId: it.categoryId, note: it.item.place, basket: it.basket,
      occurredAt: Math.min(this.ledger.startOf(it.day) + noon, Math.max(this.ledger.now(), this.ledger.startOf(it.day))),
    })));
    const debts = ids.filter((_, index) => rows[index].debt && rows[index].asDebt);
    if (debts.length) this.moved = await this.ledger.moveToInstallments(this.ledger.installmentPlans(debts));
    return ids;
  }
}
