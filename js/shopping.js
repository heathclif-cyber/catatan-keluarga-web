// Layar harga barang, dan isian daftar barang di layar catat. Sama dengan PricesScreen.kt dan BasketEditor.kt.
import { dayLabel, dayMonth, today } from './dates.js';
import { confirmSheet, empty, formHeader, h, icon, panel, tile } from './dom.js';
import { group, rupiah } from './money.js';
import { changeText, feeText, packText, priceText, rhythm, savingText, similarNames, sizeText, unitPrice, verdict } from './prices.js';

/** Satuan di isian: [nama, satuan tersimpan, pengali]. */
const UNITS = [['tidak tahu', null, 1], ['gram', 'g', 1], ['kg', 'g', 1000], ['ml', 'ml', 1], ['liter', 'ml', 1000], ['buah', 'pcs', 1]];
const unitOf = ({ size, unit }) => {
  if (!unit || !size) return [0, ''];
  const index = UNITS.findIndex(([, it, scale]) => it === unit && (unit === 'pcs' || (scale === 1000) === size >= 1000));
  return [index, String(size / UNITS[index][2]).replace('.', ',')];
};

/** Di tengah kalimat: "hari ini", tetapi "Senin, 7 Desember" tetap berhuruf besar. */
const lowerDay = (day) => dayLabel(day).replace(/^(Hari ini|Kemarin)/, (text) => text.toLowerCase());

const labelled = (label, control) => h('label.field', {}, h('span', {}, label), control);

/** Isian satu barang. [onsave] menerima barangnya, atau null bila dihapus. */
function itemSheet(item, names, onsave) {
  const [unitIndex, sizeValue] = item ? unitOf(item) : [0, ''];
  const close = () => { dialog.close(); dialog.remove(); };
  const digits = (it) => Number(it.value.replace(/\D/g, ''));
  const name = h('input', { type: 'text', maxlength: 60, value: item?.name ?? '', list: 'nama-barang', autocomplete: 'off', oninput: () => check() });
  const total = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', value: item ? group(item.total) : '', placeholder: '0', oninput: () => { total.value = digits(total) ? group(String(digits(total)).slice(0, 12)) : ''; check(); } });
  const qty = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', value: String(item?.qty ?? 1), oninput: () => check() });
  const size = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: sizeValue, placeholder: 'misal 250', oninput: () => check() });
  const unit = h('select', { onchange: () => check() }, UNITS.map(([label], index) => h('option', { value: index, selected: index === unitIndex }, label)));
  const save = h('button.link', { onclick: () => {
    const [, itsUnit, scale] = UNITS[unit.value];
    const amount = Math.round(Number(size.value.replace(',', '.')) * scale);
    const isSized = itsUnit && amount > 0;
    close();
    onsave({ name: name.value.trim(), raw: item?.raw || item?.name || name.value.trim(), total: digits(total), qty: Math.min(Math.max(1, digits(qty)), 9999), size: isSized ? amount : 0, unit: isSized ? itsUnit : null });
  } }, 'Simpan');
  // Kebanyakan orang hanya perlu nama dan harga, jadi yang lain tidak langsung diperlihatkan.
  const hasExtra = Boolean(unitIndex) || item?.qty > 1;
  const extra = h('.item-size', { hidden: !hasExtra }, labelled('Jumlah', qty), labelled('Isi per kemasan', size), labelled('Satuan', unit));
  const more = h('button.link.more-size', { hidden: hasExtra, onclick: () => { extra.hidden = false; more.hidden = true; } }, 'Jumlah dan ukuran (opsional)');
  const check = () => { save.disabled = !name.value.trim() || !digits(total); };
  const dialog = h('dialog', { onclick: (event) => { if (event.target === dialog) close(); } }, h('.sheet', {}, h('h2', {}, item ? 'Ubah barang' : 'Tambah barang'),
    labelled('Nama barang', name), h('datalist', { id: 'nama-barang' }, names.map((it) => h('option', { value: it }))),
    labelled('Harga yang dibayar', total),
    more, extra,
    h('.sheet-actions', {}, item && h('button.link.danger', { onclick: () => { close(); onsave(null); } }, 'Hapus'), h('button.link', { onclick: close }, 'Batal'), save)));
  check();
  document.body.append(dialog);
  dialog.showModal();
}

/** "250 g · Rp102.920/kg"; harga satuannya tidak diulang bila yang dibeli hanya satu. */
const itemDetail = (it) => {
  const price = unitPrice(it);
  const isSingle = it.unit === 'pcs' && it.qty * it.size === 1;
  return [isSingle ? '1 buah' : sizeText(it), !isSingle && (it.unit || it.qty > 1) && priceText(price, it.unit)].filter(Boolean).join(' · ');
};

/** Daftar barang di layar catat. Bisa diisi dari struk atau ditulis sendiri. */
export function basketPanel(ledger, entry, onchange) {
  const { basket } = entry;
  const { products } = ledger.products();
  const names = products.map((it) => it.name);
  const items = basket?.items ?? [];
  const put = (next) => {
    entry.setItems(next);
    onchange();
  };
  const add = () => itemSheet(null, names, (it) => put([...items, it]));
  if (!items.length) return h('button.link.add-item', { onclick: add }, 'Tambah daftar barang');
  const store = h('input', { type: 'text', maxlength: 60, value: basket.store || entry.note, 'aria-label': 'Toko', placeholder: 'Toko (opsional)', onchange: () => { entry.basket = { ...basket, store: store.value.trim() }; onchange(); } });
  const left = Number(entry.digits) - items.reduce((sum, it) => sum + it.total, 0);
  return panel({ title: `Barang (${items.length})`, action: 'Tambah', onaction: add },
    h('.pad.basket-store', {}, icon('wallet', 18), store),
    items.map((it, index) => {
      const note = verdict(it, basket.store || entry.note, products);
      return h('button.detail.basket-item', { onclick: () => itemSheet(it, names, (next) => put(next ? items.map((one, at) => (at === index ? next : one)) : items.filter((_, at) => at !== index))) },
        h('span', {}, h('span', {}, it.name), itemDetail(it) && h('small', {}, itemDetail(it)), note && h('small.verdict', {}, note)), h('span', {}, rupiah(it.total)));
    }),
    !basket.complete && h('p.muted.small.pad', {}, 'Sebagian barang mungkin tidak terlihat di gambar.'),
    basket.complete && left > 0 && h('p.muted.small.pad', {}, `Ongkir dan biaya lain ${rupiah(left)}`));
}

// Harga barang

const cheapest = (it) => (it.best ? `Termurah di ${it.best.name}` : it.stores.length ? `Baru dari ${it.stores[0].name}` : null);
const productRow = (app, it, detail, value) => h('button.row', { onclick: () => app.open('barang', it.name) }, tile('cat_groceries'),
  h('span.row-text', {}, h('b', {}, it.name), h('small', {}, detail)), h('b.amount', {}, value));
const priceOfProduct = (it) => (it.stores.length ? priceText(it.stores[0].price, it.unit) : priceText(unitPrice(it.purchases[0]), it.purchases[0].unit));

/** Ringkasan di Laporan. */
export function pricesPanel(app) {
  const { products, due, savings } = app.ledger.products();
  const total = savings.reduce((sum, it) => sum + it.saving, 0);
  return panel({ title: 'Harga barang', action: products.length ? 'Lihat' : null, onaction: () => app.open('harga') }, h('p.muted.pad', {}, [
    !products.length && 'Foto struk belanja atau rincian pesanan. Setelah barang yang sama tercatat di dua toko, terlihat mana yang lebih murah.',
    products.length && total > 0 && `Bisa hemat sekitar ${rupiah(total)} sebulan dari ${savings.length} barang yang sering dibeli.`,
    products.length && !total && `${products.length} barang tercatat. Sarannya muncul setelah barang yang sama dibeli beberapa kali di toko berbeda.`,
    due.length && ` Waktunya beli lagi: ${due.slice(0, 3).map((it) => it.name).join(', ')}.`,
  ].filter(Boolean)));
}

export function pricesScreen(app) {
  let query = '';
  const lists = h('.page-part');
  const search = h('input', { type: 'search', placeholder: 'Cari barang', 'aria-label': 'Cari barang', autocomplete: 'off', oninput: () => { query = search.value.trim().toLowerCase(); render(); } });
  const root = h('.page.form.prices', {}, formHeader('Harga barang', app.back), h('.search', {}, icon('search', 20), search), lists);
  const dueText = (it) => {
    const now = today();
    const when = it.next < now ? `Biasanya sudah dibeli lagi ${now - it.next} hari lalu` : it.next === now ? 'Biasanya dibeli lagi hari ini' : `Biasanya dibeli lagi ${lowerDay(it.next)}`;
    return it.best ? `${when} · termurah di ${it.best.name}` : when;
  };
  const advice = (it, text) => h('button.row', { onclick: () => app.open('barang', it.name) }, h('span.row-text', {}, h('b', {}, it.name), h('small', {}, text)), icon('next', 20));
  function render() {
    const { products, due, savings, packs, fees } = app.ledger.products();
    const found = products.filter((it) => !query || it.name.toLowerCase().includes(query) || it.purchases.some((one) => one.store.toLowerCase().includes(query)));
    lists.replaceChildren(...(!products.length ? [empty('Belum ada barang', 'Foto struk belanja, atau buka rincian pesanan Shopee dan tekan "Lihat Semua" sebelum screenshot. Bisa juga ditulis sendiri saat mencatat pengeluaran.')] : [
      !query && due.length && panel({ title: 'Waktunya beli lagi' }, due.map((it) => productRow(app, it, dueText(it), it.best ? priceText(it.best.price, it.unit) : ''))),
      !query && (savings.length || packs.length || fees) && panel({ title: 'Bisa lebih hemat' }, savings.map((it) => advice(it, savingText(it))), packs.map((it) => advice(it, packText(it))),
        fees && h('p.muted.pad', {}, feeText(fees))),
      found.length ? panel({ title: query ? `Hasil (${found.length})` : 'Semua barang' }, found.slice(0, 200).map((it) => productRow(app, it, [rhythm(it), cheapest(it)].filter(Boolean).join(' · '), priceOfProduct(it)))) : empty('Tidak ditemukan', 'Coba nama barang atau toko lain.'),
    ]).filter(Boolean));
  }
  render();
  return { root, update: render };
}

export function productScreen(app, name) {
  const { ledger } = app;
  const root = h('.page.form');
  const rename = (from, to) => app.once(async () => {
    await ledger.renameProduct(from, to);
    // Nama ini juga alamat layarnya.
    app.swap('barang', to);
  });
  const askMerge = (from, to) => confirmSheet('Gabungkan barang?', `Semua catatan "${from}" menjadi "${to}". Struk berikutnya otomatis mengikuti.`, 'Gabungkan', () => rename(from, to));

  function render() {
    const { products } = ledger.products();
    const it = products.find((one) => one.name.toLowerCase() === name.toLowerCase());
    if (!it) return root.replaceChildren(formHeader('Harga barang', app.back), empty('Barang tidak ada', 'Mungkin sudah dihapus atau berganti nama.'));
    const names = products.map((one) => one.name);
    const input = h('input', { type: 'text', maxlength: 60, value: it.name, 'aria-label': 'Nama barang', autocomplete: 'off', oninput: () => { save.disabled = !input.value.trim() || input.value.trim() === it.name; } });
    const save = h('button.link', { disabled: true, onclick: () => {
      const to = input.value.trim();
      const target = names.find((one) => one !== it.name && one.toLowerCase() === to.toLowerCase());
      if (target) askMerge(it.name, target);
      else rename(it.name, to);
    } }, 'Ganti');
    const advice = [it.saving >= 1000 && savingText(it), it.pack && packText(it), changeText(it)].filter(Boolean);
    const dearest = it.stores.at(-1)?.price;
    root.replaceChildren(...[
      formHeader(it.name, app.back),
      h('p.muted', {}, [rhythm(it), it.costPerMonth > 0 && `sekitar ${rupiah(it.costPerMonth)} sebulan`, it.next !== null && `perkiraan beli lagi ${dayMonth(it.next)}`].filter(Boolean).join(', ')),
      advice.length && panel({ title: 'Saran' }, advice.map((text) => h('p.pad.advice', {}, text))),
      it.stores.length ? panel({ title: 'Harga per toko' }, it.stores.map((store, index) => h('.store', {}, h('.store-top', {}, h('span', {}, store.name), h('b', {}, priceText(store.price, it.unit))),
        h('span.store-bar', { 'aria-hidden': 'true' }, h('i', { css: { width: `${(100 * store.price) / dearest}%`, background: index === 0 && it.best ? 'var(--income)' : 'var(--outline)' } })),
        h('small', {}, `Terakhir ${lowerDay(store.latest.day)}, ${rupiah(store.latest.total)}${sizeText(store.latest) ? ` untuk ${sizeText(store.latest)}` : ''}`))),
        !it.unit && h('p.muted.small.pad', {}, 'Harga per barang, tanpa melihat ukurannya.'))
        : panel({ title: 'Harga per toko' }, h('p.muted.pad', {}, it.purchases[0].store ? 'Sudah lama tidak dibeli, jadi harganya tidak dibandingkan.' : 'Nama tokonya belum diisi. Isi di catatannya kalau mau membandingkan harga.')),
      panel({ title: 'Riwayat' }, it.purchases.slice(0, 50).map((one) => h('button.detail.basket-item', { onclick: () => app.open('catat', one.id) },
        h('span', {}, h('span', {}, one.store || 'Tanpa nama toko'), h('small', {}, [dayLabel(one.day), itemDetail(one)].filter(Boolean).join(' · '))), h('span', {}, rupiah(one.total))))),
      panel({ title: 'Nama barang' }, h('.pad.rename', {}, input, save),
        similarNames(it.name, names).map((other) => h('.pad.rename', {}, h('span', {}, `Sama dengan "${other}"?`), h('button.link', { onclick: () => askMerge(it.name, other) }, 'Gabungkan')))),
    ].filter(Boolean));
  }
  render();
  return { root, update: render };
}
