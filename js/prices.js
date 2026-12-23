// Harga barang dan pola belinya, sama dengan Prices.kt. Semuanya dihitung di HP, tanpa AI.
import { dayFromMillis } from './dates.js';
import { rupiah } from './money.js';

const WINDOW = 180;
/** Beda harga di bawah ini dianggap sama saja. */
const NOTABLE = 0.05;
/** Harga dibandingkan per kg, per liter, atau per buah. */
const SCALE = { g: 1000, ml: 1000, pcs: 1 };
export const UNIT_LABEL = { g: 'kg', ml: 'liter', pcs: 'buah' };

const plain = (text) => text.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
/** Perkiraan tidak perlu terlihat lebih teliti dari kenyataannya. */
const thousands = (value) => Math.round(value / 1000) * 1000;
const sum = (values) => values.reduce((a, b) => a + b, 0);
const groupBy = (rows, key) => {
  const groups = new Map();
  for (const row of rows) {
    const it = key(row);
    if (!groups.has(it)) groups.set(it, []);
    groups.get(it).push(row);
  }
  return groups;
};

/** Banyaknya dalam kg, liter, atau buah. Ukuran boleh kosong: yang dihitung lalu jumlah barangnya. */
const quantity = ({ qty, size, unit }) => (unit ? (qty * size) / SCALE[unit] : qty);
/** Harga per kg, liter, atau buah; per barang bila ukurannya tidak diisi. */
export const unitPrice = (it) => it.total / quantity(it);

export const priceText = (price, unit) => rupiah(Math.round(price)) + (unit ? `/${UNIT_LABEL[unit]}` : '');

const number = (value) => String(Math.round(value * 100) / 100).replace('.', ',');
export function sizeText({ qty, size, unit }) {
  const one = !unit || !size ? '' : unit === 'pcs' ? (size > 1 ? `isi ${size}` : '') : size >= 1000 ? `${number(size / 1000)} ${UNIT_LABEL[unit]}` : `${size} ${unit}`;
  return qty > 1 ? [`${qty}×`, one].filter(Boolean).join(' ') : one;
}

/** [transactions] terbaru lebih dulu. */
export function purchasesOf(transactions) {
  const rows = [];
  for (const it of transactions) {
    if (it.type !== 'EXPENSE' || !it.basket?.items?.length) continue;
    const day = dayFromMillis(it.occurred_at);
    const store = (it.basket.store || it.note).trim();
    for (const item of it.basket.items) rows.push({ ...item, id: it.id, day, store, price: unitPrice(item), amount: it.amount, basket: it.basket });
  }
  return rows;
}

/** Nama yang dikirim ke AI supaya barang yang sama tidak diberi nama baru. Dibatasi agar hemat token. */
export function knownNames(purchases) {
  const top = (key, count) => [...groupBy(purchases.filter((it) => it[key]), (it) => it[key].toLowerCase()).values()]
    .sort((a, b) => b.length - a.length).slice(0, count).map(([latest]) => latest[key]);
  return { products: top('name', 60), stores: top('store', 20) };
}

/** Nama dan ukuran yang pernah dibetulkan pengguna mengalahkan hasil baca AI. */
export function basketOf(item, purchases) {
  if (!item.products?.length || item.income) return null;
  const known = new Map();
  for (const it of purchases) for (const text of [it.raw, it.name]) if (text && plain(text) && !known.has(plain(text))) known.set(plain(text), it);
  return {
    store: item.place, complete: Boolean(item.complete),
    items: item.products.map(({ raw, name, total, qty, size, unit }) => {
      const before = known.get(plain(raw)) ?? known.get(plain(name));
      const isSame = before && plain(before.raw || before.name) === plain(raw);
      const [itsSize, itsUnit] = !unit && isSame ? [before.size, before.unit] : [size, unit];
      return { name: before?.name ?? name, raw, total, qty, size: itsSize, unit: itsUnit };
    }),
  };
}

/** Keranjang setelah [from] diganti [to], atau null bila tidak ada yang berubah. */
export function renamed(basket, from, to) {
  if (!basket.items.some((it) => same(it.name, from) && it.name !== to)) return null;
  return { ...basket, items: basket.items.map((it) => (same(it.name, from) ? { ...it, name: to, raw: it.raw || it.name } : it)) };
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Nama lain yang mungkin barang yang sama; pengguna yang memutuskan. */
export function similarNames(name, names) {
  const own = plain(name);
  const words = new Set(own.split(' '));
  return names.filter((it) => !same(it, name)).filter((it) => {
    const other = plain(it);
    const others = other.split(' ');
    const fewer = Math.min(words.size, others.length);
    return others.filter((word) => words.has(word)).length === fewer || distance(own, other) <= (Math.min(own.length, other.length) >= 6 ? 2 : 1);
  }).slice(0, 3);
}

/** Satu barang: harga di setiap toko, seberapa sering dibeli, dan apa yang bisa dihemat. */
function study(all, today) {
  const recent = all.filter((it) => today - it.day <= WINDOW);
  // Barang yang kadang ditimbang dan kadang per buah dibandingkan dalam satuan yang paling sering dipakai.
  const units = [...groupBy(recent, (it) => it.unit)].sort((a, b) => b[1].length - a[1].length);
  const [unit, rows] = units[0] ?? [null, []];

  // Nama toko boleh kosong; pembeliannya tetap dihitung, hanya tidak ikut dibandingkan antar toko.
  const byStore = [...groupBy(rows.filter((it) => it.store), (it) => it.store.toLowerCase()).values()];
  const stores = byStore.map((its) => ({
    name: its[0].store, price: median(its.slice(0, 3).map((it) => it.price)), latest: its[0], count: its.length,
  })).sort((a, b) => a.price - b.price);

  const days = [...new Set(recent.map((it) => it.day))].sort((a, b) => a - b);
  const last = days.at(-1) ?? all[0].day;
  const every = days.length >= 3 ? Math.max(1, Math.round((last - days[0]) / (days.length - 1))) : null;
  const isFrequent = every !== null && every <= 45 && today - last <= every * 3;

  // Pembelian terakhir belum habis dipakai, jadi tidak dihitung sebagai pemakaian.
  const span = rows.length ? rows[0].day - rows.at(-1).day : 0;
  const usage = (value) => (isFrequent && span >= 14 ? (sum(rows.filter((it) => it.day < rows[0].day).map(value)) * 30) / span : 0);
  const perMonth = usage(quantity);
  const costPerMonth = usage((it) => it.total);

  const [best] = stores.length >= 2 ? stores : [];
  const paid = perMonth > 0 ? costPerMonth / perMonth : 0;
  const saving = best && paid > best.price * (1 + NOTABLE) ? thousands((paid - best.price) * perMonth) : 0;

  // Kemasan besar hanya dibandingkan di toko yang sama, supaya tidak tercampur beda harga toko.
  let pack = null;
  if (isFrequent) {
    for (const its of byStore) {
      const sizes = [...groupBy(its, (it) => it.size)].map(([size, them]) => ({ size, price: median(them.map((it) => it.price)), count: them.length }));
      const usual = sizes.reduce((a, b) => (b.count > a.count ? b : a));
      for (const it of sizes) {
        const share = 1 - it.price / usual.price;
        if (it.size > usual.size && share >= NOTABLE && share > (pack?.share ?? 0)) pack = { store: its[0].store, size: it.size, usual: usual.size, unit, share };
      }
    }
  }

  const usualPrice = rows.length >= 3 ? median(rows.slice(1).map((it) => it.price)) : null;
  const change = usualPrice ? rows[0].price / usualPrice - 1 : 0;
  return {
    name: all[0].name, purchases: all, unit, stores, best: best ?? null, count: days.length, every, isFrequent, last,
    next: isFrequent ? last + every : null, perMonth, costPerMonth: thousands(costPerMonth), saving, pack,
    change: Math.abs(change) >= 0.1 ? change : 0,
  };
}

/** Barang yang sering dibeli lebih dulu. */
export function analyse(purchases, today) {
  const products = [...groupBy(purchases, (it) => it.name.trim().toLowerCase()).values()].map((rows) => study(rows, today))
    .sort((a, b) => b.count - a.count || b.last - a.last || (a.name < b.name ? -1 : 1));
  // Selisih antara yang dibayar dan jumlah harga barang, hanya dari belanja yang semua barangnya terbaca.
  const trips = [...new Map(purchases.filter((it) => it.basket.complete && today - it.day <= 90).map((it) => [it.id, it])).values()]
    .map((it) => it.amount - sum(it.basket.items.map((one) => one.total))).filter((fee) => fee > 0);
  return {
    products,
    due: products.filter((it) => it.next !== null && it.next <= today + 3).sort((a, b) => a.next - b.next),
    savings: products.filter((it) => it.saving >= 1000).sort((a, b) => b.saving - a.saving),
    packs: products.filter((it) => it.pack).sort((a, b) => b.pack.share - a.pack.share),
    fees: trips.length >= 3 ? { count: trips.length, total: sum(trips) } : null,
  };
}

const percent = (share) => `${Math.round(Math.abs(share) * 100)}%`;

/** Kalimat pendek untuk satu barang yang sedang dicatat, atau null bila harganya wajar. */
export function verdict(item, store, products) {
  const price = unitPrice(item);
  const known = products.find((it) => same(it.name, item.name));
  if (!known || known.unit !== item.unit) return null;
  const cheaper = known.stores.find((it) => !same(it.name, store));
  if (cheaper && price > cheaper.price * (1 + NOTABLE)) return `${percent(1 - cheaper.price / price)} lebih murah di ${cheaper.name}`;
  if (!known.stores.length) return null;
  const usual = median(known.stores.map((it) => it.price));
  if (price > usual * 1.1) return `${percent(price / usual - 1)} lebih mahal dari biasanya`;
  return cheaper && price < cheaper.price * (1 - NOTABLE) ? 'Termurah sejauh ini' : null;
}

export const rhythm = (it) => (it.every === null ? `${it.count}× dibeli` : `${it.count}× dibeli, kira-kira tiap ${it.every} hari`);
export const savingText = (it) => `Beli di ${it.best.name}, hemat sekitar ${rupiah(it.saving)} sebulan`;
export const packText = ({ pack }) => `Kemasan ${sizeText({ qty: 1, size: pack.size, unit: pack.unit })} di ${pack.store} ${percent(pack.share)} lebih murah per ${UNIT_LABEL[pack.unit]} daripada ${sizeText({ qty: 1, size: pack.usual, unit: pack.unit })}`;
export const feeText = ({ count, total }) => `Ongkir dan biaya lain ${rupiah(total)} dari ${count} belanja dalam 90 hari. Menggabungkan pesanan bisa menguranginya.`;
export const changeText = (it) => (it.change ? `Harga terakhir ${percent(it.change)} ${it.change > 0 ? 'lebih mahal' : 'lebih murah'} dari biasanya` : null);
