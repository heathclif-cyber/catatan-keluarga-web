import { isCard } from './card.js';
import { donut, engraving, water } from './art.js';
import { clock, dayFromMillis, dayLabel, dayMonth, fromIso, fullLabel, monthLabel, monthName, monthOf, monthShort, parts, PayPeriod, toIso, today, dayInMonth } from './dates.js';
import {
  bar, bigAmount, categoryIcon, confirmSheet, empty, field, formHeader, h, icon, panel, panelHeader, picker, pickerBox, tile, toast, walletIcon,
} from './dom.js';
import { Entry } from './entry.js';
import { BUDGET_CATEGORIES, NOT_BUDGETED, budgetAdvice, budgetStatus, budgetUsed, suggestBudget } from './budget.js';
import { FamilyError } from './client.js';
import { billDue, billStatus, firstBillMonth, looksLikeBill, usuallyVaries } from './bill.js';
import { DEBT_KINDS, LEVELS, SAFE_CONSUMER, debtSummary, estimateIncome, level, percent } from './debt.js';
import { health, tenths } from './health.js';
import { months, nextDue, remaining } from './ledger.js';
import { installmentNumber } from './numbered.js';
import { rupiah, short, group } from './money.js';
import { Review, prepareFiles, resolveItems } from './receipt.js';
import { basketPanel, pricesPanel } from './shopping.js';
import { advice, comparison, headline, monthPace, report, syncText } from './summary.js';

const HIDDEN = 'Rp ••••••';
const COLORS = [1, 2, 3, 4, 5].map((number) => `var(--cat${number})`);
const OTHER_COLOR = 'var(--outline)';
const TYPE_LABELS = { EXPENSE: 'Pengeluaran', INCOME: 'Pemasukan', TRANSFER: 'Transfer' };

// Bagian yang dipakai beberapa layar

function transactionRow(app, it) {
  const { ledger } = app;
  const isTransfer = it.type === 'TRANSFER';
  const wallet = ledger.walletName(it.wallet_id);
  const wallets = isTransfer ? `${wallet} ke ${ledger.walletName(it.to_wallet_id)}` : wallet;
  const category = isTransfer ? 'Transfer' : ledger.categoryName(it.category_id) ?? 'Tanpa kategori';
  const member = ledger.memberName(it.created_by);
  return h(`button.row.${it.type.toLowerCase()}`, { onclick: () => app.open('catat', it.id) },
    tile(isTransfer ? 'swap' : categoryIcon(category)),
    h('span.row-text', {}, h('b', {}, it.note || category),
      h('small', {}, `${member ? `${member.split(' ')[0]} · ` : ''}${it.note ? `${category}, ${wallets}` : wallets}`)),
    h('span.amount', {}, `${it.type === 'INCOME' ? '+' : ''}${rupiah(it.amount)}`));
}

const walletCard = (wallet, index, hidden, onclick) =>
  h(`button.wallet.w${index % 5}`, { onclick }, engraving(),
    h('span.wallet-name', {}, icon(walletIcon(wallet.kind), 20), h('span', {}, wallet.name)),
    isCard(wallet) ? h('b', {}, h('small', {}, wallet.balance > 0 ? 'Lebih bayar' : 'Tagihan'), hidden ? HIDDEN : rupiah(Math.abs(wallet.balance)))
      : h('b', {}, hidden ? HIDDEN : rupiah(wallet.balance)));

/** Uang yang benar-benar ada; tagihan kartu kredit disebut terpisah. */
const totalMoney = (rows) => rows.reduce((sum, it) => (isCard(it) ? sum : sum + it.balance), 0);

const walletOptions = (ledger) => ledger.wallets().map((it) => ({ id: it.id, name: it.name, icon: walletIcon(it.kind) }));
const categoryOptions = (ledger, type) => ledger.categories(type).map((it) => ({ id: it.id, name: it.name, icon: categoryIcon(it.name) }));

function amountInput(value, oninput) {
  const input = h('input', {
    type: 'text', inputmode: 'numeric', autocomplete: 'off', value: value ? group(value) : '', placeholder: '0',
    oninput: () => {
      const digits = input.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 12);
      input.value = group(digits);
      oninput(digits);
    },
  });
  return input;
}

/** Login di Safari tidak terbawa ke aplikasi di layar utama, jadi memasangnya perlu lebih dulu. */
const installPanel = (app, onclose) => (app.install ? panel({ title: 'Pasang di HP ini', action: onclose && 'Tutup', onaction: onclose },
  h('.pad.gap', {}, h('p.muted', {}, 'Muncul di layar utama seperti aplikasi biasa, tanpa APK. Catatannya tetap sama.'), h('button.main', { onclick: () => app.act(app.install) }, 'Pasang'))) : app.canInstall && panel({ title: 'Pasang di layar utama', action: onclose && 'Tutup', onaction: onclose },
  h('.pad', {}, h('ol', {}, h('li', {}, 'Tekan tombol Bagikan di Safari (kotak dengan panah ke atas).'),
    h('li', {}, 'Pilih Tambah ke Layar Utama, lalu Tambah.'), h('li', {}, 'Buka dari ikonnya, baru masuk dengan Google di sana.')),
  h('p.muted', {}, 'Catatan di Safari dan di aplikasi yang terpasang terpisah, jadi pakai salah satu saja.'))));

// Beranda

export function home(app) {
  const { ledger } = app;
  let day = null;
  const root = h('.home');
  const render = () => {
    const now = today();
    const month = monthPace(ledger, now);
    const hidden = ledger.preferences.hideBalance;
    const mask = (amount) => (hidden ? HIDDEN : rupiah(amount));
    const recent = ledger.transactions().slice(0, 5);
    const wallets = ledger.wallets();
    if (day !== null && (day < month.period.start || day >= month.period.until)) day = null;
    const versus = !hidden && comparison(month);
    const figure = (label, amount, name) => h('.figure', {}, icon(name), h('span', {}, h('small', {}, label), h('b', {}, mask(amount))));
    root.replaceChildren(...[
      h('.hero', {}, water(month.leftShare),
        h('.hero-top', {},
          h('button.period', { onclick: () => app.open('periode'), 'aria-label': `${month.period.name}, atur periode gajian` }, h('h1', {}, month.period.name), icon('expand', 20)),
          h('button.round', { onclick: () => app.act(() => ledger.setPreference({ hideBalance: !hidden })), 'aria-label': hidden ? 'Tampilkan saldo' : 'Sembunyikan saldo' }, icon(hidden ? 'eye_off' : 'eye', 24)),
          h('button.round', { onclick: () => app.open('keluarga'), 'aria-label': 'Keluarga' }, icon('people', 24))),
        h('.hero-text', {}, h('h2', {}, headline(month)), bigAmount(mask(month.income === 0 ? month.expense : Math.abs(month.left))), h('p', {}, advice(month, hidden)))),
      h('.lift', {}, recent.length
        ? panel({}, h('.figures', {}, figure('Masuk', month.income, 'cat_income'), figure('Keluar', month.expense, 'send')), versus && h('p.versus', {}, versus))
        : panel({}, empty('Mulai dari satu catatan', 'Tekan tombol + lalu tulis apa saja yang baru dibeli, misalnya kopi 25rb.'))),
      ledger.preferences.installHint && installPanel(app, () => app.act(() => ledger.setPreference({ installHint: false }))),
      !ledger.preferences.setupDone && walletSetup(app, wallets),
      ledger.budget.amount > 0 && budgetPanel(app, now, mask),
      h('div', {}, h('.outside', {}, panelHeader('Dompet', mask(totalMoney(wallets)), () => app.tab('dompet'))),
        h('.wallets', {}, wallets.map((it, index) => walletCard(it, index, hidden, () => app.tab('dompet'))))),
      cardPanel(app, ledger.cards(now).filter((it) => it.needsPayment), now, mask),
      billPanel(app, now, hidden),
      installmentPanel(app, month, mask),
      recent.length && panel({ title: `Irama ${month.period.name}` }, ribbon(app, month, day, (it) => { day = it; render(); })),
      recent.length && month.topCategories.length && panel({ title: 'Paling banyak ke', action: 'Laporan', onaction: () => app.tab('laporan') },
        month.topCategories.map((it, index) => h('.top', {}, h('span', {}, it.name ?? 'Tanpa kategori'), h('b', {}, rupiah(it.total)), bar(it.total / month.topCategories[0].total, COLORS[index])))),
      recent.length && panel({ title: 'Terakhir dicatat', action: 'Semua', onaction: () => app.tab('transaksi') }, recent.map((it) => transactionRow(app, it))),
    ].filter(Boolean));
  };
  render();
  return { root, update: render };
}

const COMMON_WALLETS = [['BCA', 'BANK'], ['BRI', 'BANK'], ['Mandiri', 'BANK'], ['BNI', 'BANK'], ['GoPay', 'EWALLET'], ['OVO', 'EWALLET'], ['DANA', 'EWALLET'], ['ShopeePay', 'EWALLET']];

function walletSetup(app, wallets) {
  const taken = wallets.map((it) => it.name.toLowerCase());
  return panel({}, h('.pad.gap', {}, h('div', {}, h('h2', {}, 'Dompet apa saja yang dipakai?'), h('p.muted', {}, 'Sentuh untuk menambahkan. Saldonya bisa diisi nanti.')),
    h('.chips', {}, COMMON_WALLETS.filter(([name]) => !taken.includes(name.toLowerCase())).map(([name, kind]) =>
      h('button.chip', { onclick: () => app.act(() => app.ledger.saveWallet({ name, kind, initialBalance: 0 })) }, name))),
    h('button.tonal', { onclick: () => app.act(() => app.ledger.setPreference({ setupDone: true })) }, 'Selesai')));
}

function installmentPanel(app, month, mask) {
  const items = app.ledger.installments();
  const upcoming = items.map((item) => ({ item, due: nextDue(item, month.today) })).filter((it) => it.due !== null)
    .sort((a, b) => a.due - b.due).slice(0, 3);
  const debt = debtSummary(items, app.ledger.income, month.today);
  return panel({ title: 'Cicilan', action: items.length ? 'Atur' : 'Tambah', onaction: () => app.open('cicilan') },
    upcoming.length > 0 && debt.income > 0 && h('p.muted.pad', {}, `${percent(debt.perMonth, debt.income)} dari penghasilan · ${LEVELS[level(debt.perMonth, debt.income)][0]}`),
    !upcoming.length && h('p.muted.pad', {}, items.length ? 'Semua cicilan sudah selesai.' : 'Isi sekali, lalu saldo berkurang sendiri setiap bulan sampai lunas.'),
    upcoming.map(({ item, due }) => installmentRow(item, dayLabel(due, month.today), mask(item.amount))));
}

function ribbon(app, { period, spending, today: now }, day, onselect) {
  const max = Math.max(0, ...spending.values());
  const bars = Array.from({ length: period.days }, (_, index) => {
    const date = period.dayAt(index + 1);
    const amount = spending.get(index + 1) ?? 0;
    // Akar kuadrat: satu belanja besar tidak membuat hari lain tak terlihat.
    const height = 4 + 58 * (max ? Math.sqrt(amount / max) : 0);
    const state = date === day ? '.picked' : date > now ? '.later' : !amount ? '.none' : day !== null ? '.dim' : '';
    return h(`button.day${state}${date === now ? '.now' : ''}`, {
      disabled: date > now, 'aria-label': `${dayMonth(date)}, keluar ${rupiah(amount)}`, 'aria-pressed': String(date === day),
      onclick: () => onselect(date === day ? null : date),
    }, h('span', { css: { height: `${height}px` } }));
  });
  const items = day === null ? [] : app.ledger.between(day, day + 1);
  return h('div', {}, h('.pad', {}, h('.ribbon', {}, bars),
    h('.ribbon-ends', {}, h('small', {}, String(parts(period.start).date)), h('small', {}, String(parts(period.lastDay).date)))),
  day === null
    ? h('p.muted.pad.small', {}, 'Sentuh batang untuk melihat isi tanggalnya.')
    : [panelHeader(dayLabel(day), 'Tutup', () => onselect(null)),
      items.length ? items.map((it) => transactionRow(app, it)) : h('p.muted.pad', {}, 'Tidak ada transaksi di tanggal ini.')]);
}

// Transaksi

export function transactions(app) {
  const { ledger } = app;
  let type = null;
  let query = '';
  let shown = 0;
  let rows = [];
  let lastDay = null;
  const list = h('.list');
  const chips = h('.chips.scroll');
  const more = new IntersectionObserver((entries) => { if (entries.some((it) => it.isIntersecting)) append(60); }, { rootMargin: '800px' });
  const sentinel = h('.sentinel');
  more.observe(sentinel);

  function append(count) {
    const end = Math.min(rows.length, shown + count);
    const nodes = [];
    for (; shown < end; shown++) {
      const day = dayFromMillis(rows[shown].occurred_at);
      if (day !== lastDay) nodes.push(h('h2.section', {}, dayLabel(day)));
      lastDay = day;
      nodes.push(transactionRow(app, rows[shown]));
    }
    list.append(...nodes);
  }

  const render = (keep = 0) => {
    const text = query.trim().toLowerCase();
    const matches = (value) => value?.toLowerCase().includes(text);
    rows = ledger.transactions().filter((it) => (!type || it.type === type) && (!text || matches(it.note) || matches(ledger.walletName(it.wallet_id))
      || matches(ledger.walletName(it.to_wallet_id)) || matches(ledger.categoryName(it.category_id))));
    shown = 0;
    lastDay = null;
    list.replaceChildren();
    if (!rows.length) list.append(text || type ? empty('Tidak ditemukan', 'Coba kata lain, atau pilih Semua.') : empty('Belum ada transaksi', 'Catat transaksi pertama dari tombol +.'));
    append(Math.max(60, keep));
    chips.replaceChildren(...[null, ...Object.keys(TYPE_LABELS)].map((it) =>
      h(`button.chip${it === type ? '.on' : ''}`, { 'aria-pressed': String(it === type), onclick: () => { type = it; render(); } }, it ? TYPE_LABELS[it] : 'Semua')));
  };
  let timer;
  const search = h('input', {
    type: 'search', placeholder: 'Cari catatan, dompet, atau kategori', 'aria-label': 'Cari transaksi', autocomplete: 'off',
    oninput: () => { query = search.value; clearTimeout(timer); timer = setTimeout(render, 200); },
  });
  render();
  const root = h('.page', {}, h('h1.title', {}, 'Transaksi'), h('.search', {}, icon('search'), search), chips, list, sentinel);
  return { root, update: () => render(shown) };
}

// Laporan

export function reports(app) {
  let offset = 0;
  let expanded = null;
  const root = h('.page');
  const render = () => {
    const state = report(app.ledger, today(), offset);
    const { period } = state;
    const move = (by) => () => { offset += by; expanded = null; render(); };
    const summaryLine = (label, amount) => h('p.summary', {}, h('span', {}, label), h('span', {}, rupiah(amount)));
    const left = state.incomeTotal - state.expenseTotal;
    const fees = app.ledger.cardFees(period);
    const max = Math.max(...state.history.map((it) => it.total));
    root.replaceChildren(...[
      h('.month', {}, h('h1', {}, period.label), h('button.round', { onclick: move(-1), 'aria-label': 'Periode sebelumnya' }, icon('prev', 24)),
        h('button.round', { onclick: move(1), disabled: !state.hasNext, 'aria-label': 'Periode berikutnya' }, icon('next', 24))),
      !state.hasNext && healthPanel(app, today()),
      !state.hasNext && budgetPanel(app, today()),
      !state.hasNext && pricesPanel(app),
      fees.length > 0 && feePanel(app, fees),
      max > 0 && panel({ title: `Pengeluaran 6 ${period.unit}` }, h('.history', {}, state.history.map((it, index) =>
        h(`.column${index === 5 ? '.now' : ''}`, { role: 'img', 'aria-label': `${it.period.label}, keluar ${rupiah(it.total)}` },
          h('b', {}, short(it.total)), h('span', { css: { height: `${8 + (84 * it.total) / max}px` } }), h('small', {}, it.period.shortName))))),
      ...(!state.expenses.length && !state.incomes.length ? [empty('Belum ada catatan', `Tidak ada pemasukan atau pengeluaran di ${period.unit} ini.`)] : [
        panel({}, h('.pad', {}, summaryLine('Pemasukan', state.incomeTotal), summaryLine('Pengeluaran', state.expenseTotal), summaryLine(left >= 0 ? 'Tersisa' : 'Kurang', Math.abs(left)))),
        state.expenses.length && panel({ title: 'Ke mana perginya' }, donutRow(state.expenses, state.expenseTotal), state.expenses.map((it, index) => line(it, COLORS[index] ?? OTHER_COLOR, period))),
        state.incomes.length && panel({ title: 'Dari mana datangnya' }, state.incomes.map((it) => line(it, 'var(--income)', period))),
      ]),
    ].filter(Boolean));
  };
  const donutRow = (lines, total) => {
    const rest = lines.slice(5).reduce((sum, it) => sum + it.share, 0);
    const slices = [...lines.slice(0, 5).map((it, index) => [it.share, COLORS[index]]), ...(rest > 0 ? [[rest, OTHER_COLOR]] : [])];
    return h('.donut-row', {}, h('.donut-box', {}, donut(slices), h('b', {}, short(total))),
      h('div', {}, h('h2', {}, `${lines[0].name ?? 'Tanpa kategori'} paling besar`), h('p.muted', {}, `${Math.round(lines[0].share * 100)}% dari semua pengeluaran`)));
  };
  const line = (it, color, period) => {
    const key = `${it.type}|${it.categoryId}`;
    const open = expanded === key;
    const details = !open ? [] : app.ledger.between(period.start, period.until)
      .filter((row) => row.type === it.type && row.category_id === it.categoryId).sort((a, b) => b.amount - a.amount).slice(0, 50);
    return h('div', {}, h('button.line', { 'aria-expanded': String(open), css: { '--color': color }, onclick: () => { expanded = open ? null : key; render(); } },
      tile(categoryIcon(it.name), '.tinted'),
      h('span.line-text', {}, h('span.line-top', {}, h('b', {}, it.name ?? 'Tanpa kategori'), h('b', {}, rupiah(it.total))), bar(it.share, color),
        h('small', {}, `${Math.round(it.share * 100)}%, ${it.count} transaksi${change(it)}`)),
      icon('expand', 20)),
    details.map((row) => h('button.detail', { onclick: () => app.open('catat', row.id) },
      h('span', {}, h('span', {}, row.note || 'Tanpa catatan'), h('small', {}, `${dayLabel(dayFromMillis(row.occurred_at))}, ${app.ledger.walletName(row.wallet_id)}`)), h('span', {}, rupiah(row.amount)))));
  };
  render();
  return { root, update: render };
}

function change({ previous, total }) {
  if (previous === null) return '';
  if (previous === 0) return ', sebelumnya tidak ada';
  if (previous === total) return ', sama dengan sebelumnya';
  return `, ${total > previous ? 'naik' : 'turun'} ${rupiah(Math.abs(total - previous))}`;
}

/** Uang yang keluar tanpa menjadi barang apa pun. */
const feePanel = (app, fees) => panel({ title: 'Bunga dan biaya kartu' }, h('.pad', {}, h('p.fee-total', {}, rupiah(fees.reduce((sum, it) => sum + it.amount, 0))),
  h('p.muted', {}, 'Hilang tanpa membeli apa pun. Berkurang bila tagihan kartu dibayar penuh sebelum jatuh tempo.')),
fees.slice(0, 10).map((row) => h('button.detail.fee', { onclick: () => app.open('catat', row.id) },
  h('span', {}, h('span', {}, row.note), h('small', {}, `${dayLabel(dayFromMillis(row.occurred_at))}, ${app.ledger.walletName(row.wallet_id)}`)), h('span', {}, rupiah(row.amount)))));

// Dompet

/** Tagihan kartu dan jatuh temponya. */
const cardPanel = (app, cards, now, mask) => cards.length > 0 && panel({ title: 'Kartu kredit' }, cards.map((it) => h('.row', {}, tile('card'),
  h('span.row-text', {}, h('b', {}, it.wallet.name), h(`small${it.debt && it.due !== null && it.due < now ? '.late' : ''}`, {}, !it.debt ? 'Tidak ada tagihan' : it.due === null ? 'Jatuh tempo belum diisi' : dueText(it, now)),
    it.debt > 0 && h('small', {}, `Tagihan ${mask(it.debt)}`)),
  it.debt > 0 && h('button.chip.pay', { 'aria-label': `Bayar ${it.wallet.name}`, onclick: () => app.open('catat', { card: it.wallet.id }) }, 'Bayar'))));

export function wallets(app) {
  const { ledger } = app;
  const root = h('.page');
  const render = () => {
    const rows = ledger.wallets();
    const hidden = ledger.preferences.hideBalance;
    const mask = (amount) => (hidden ? HIDDEN : rupiah(amount));
    const now = today();
    const cards = ledger.cards(now);
    root.replaceChildren(...[h('.total', {}, h('p.muted', {}, 'Uang di semua dompet'), bigAmount(mask(totalMoney(rows))),
        cards.some((it) => it.debt) && h('p.muted', {}, `Tagihan kartu kredit ${mask(cards.reduce((sum, it) => sum + it.debt, 0))}`)),
      h('.stack', {}, rows.map((it, index) => walletCard(it, index, hidden, () => app.open('ubah-dompet', it.id)))),
      cardPanel(app, cards, now, mask),
      h('button.tonal', { onclick: () => app.open('ubah-dompet') }, 'Tambah dompet')].filter(Boolean));
  };
  render();
  return { root, update: render };
}

export function walletForm(app, id) {
  const { ledger } = app;
  const existing = id ? ledger.wallets().find((it) => it.id === id) : null;
  const form = { name: existing?.name ?? '', kind: existing?.kind ?? 'BANK', 
    balance: existing && (isCard(existing) ? -1 : 1) * existing.initial_balance > 0 ? String(Math.abs(existing.initial_balance)) : '', savings: existing?.is_savings ?? false, dueDay: existing?.due_day ?? 0 };
  // Nama harus unik karena dipakai untuk mengenali dompet di catat cepat.
  const isTaken = () => ledger.wallets().some((it) => it.id !== id && it.name.toLowerCase() === form.name.trim().toLowerCase());
  const name = h('input', { type: 'text', maxlength: 30, value: form.name, autocomplete: 'off', oninput: () => { form.name = name.value; render(); } });
  const warning = h('small.error');
  const kinds = h('.chips');
  const balanceLabel = h('span');
  const due = h('.card-due');
  const box = h('input', { type: 'checkbox', checked: form.savings, onchange: () => { form.savings = box.checked; } });
  const savings = h('label.switch', {}, h('span', {}, h('b', {}, 'Dompet tabungan'), h('small', {}, 'Dihitung sebagai dana darurat di Laporan.')), box);
  const save = h('button.main', { onclick: () => app.act(async () => {
    const card = isCard(form);
    // Tagihan kartu disimpan sebagai saldo minus.
    await ledger.saveWallet({ id: existing?.id, name: form.name, kind: form.kind, initialBalance: (Number(form.balance) || 0) * (card && form.balance ? -1 : 1),
      isSavings: !card && form.savings, dueDay: card ? form.dueDay : 0 });
    app.back();
  }) }, 'Simpan');
  const render = () => {
    warning.textContent = isTaken() ? 'Nama ini sudah dipakai' : '';
    save.disabled = !form.name.trim() || isTaken();
    kinds.replaceChildren(...[['CASH', 'Tunai'], ['BANK', 'Bank'], ['EWALLET', 'E-wallet'], ['CREDIT', 'Kartu kredit']].map(([kind, label]) =>
      h(`button.chip${form.kind === kind ? '.on' : ''}`, { 'aria-pressed': String(form.kind === kind), onclick: () => { form.kind = kind; render(); } }, label)));
    const card = isCard(form);
    balanceLabel.textContent = card ? 'Tagihan yang belum dibayar saat ini' : 'Saldo awal';
    if (card && existing) balanceLabel.textContent = 'Tagihan awal, sebelum transaksi yang tercatat';
    savings.hidden = card;
    due.replaceChildren(...(card ? [h('.pickers', {}, picker('Jatuh tempo', [{ id: '0', name: 'Tidak diingatkan', icon: 'calendar' },
      ...Array.from({ length: 31 }, (_, index) => ({ id: String(index + 1), name: `Tanggal ${index + 1}`, icon: 'calendar' }))], String(form.dueDay), (it) => { form.dueDay = Number(it); render(); })),
    h('p.muted.small', {}, 'Boleh kosong. Kalau diisi, diingatkan di Beranda mulai 10 hari sebelumnya.')] : []));
  };
  render();
  return { root: h('.page.form', {}, formHeader(existing ? 'Ubah dompet' : 'Dompet baru', app.back), field('Nama, misalnya BCA', name), warning, kinds,
    h('label.field', {}, balanceLabel, amountInput(form.balance, (digits) => { form.balance = digits; })), due, savings, save,
    existing && h('button.link.danger', { onclick: () => app.act(async () => {
      if (await ledger.deleteWallet(id)) app.back();
      else toast('Dompet ini masih punya transaksi, cicilan, atau tagihan, jadi belum bisa dihapus.');
    }) }, 'Hapus dompet')) };
}

// Catat

/**
 * iPhone menawarkan galeri, kamera, dan berkas dari satu tombol. Chrome di Android hanya langsung membuka galeri
 * bila yang diminta gambar saja; dicampur PDF, yang muncul pilihan aplikasi lain.
 */
const FILE_PICKERS = /Android/.test(navigator.userAgent) ? [
  ['Galeri', 'photo', { accept: 'image/*', multiple: true }], ['Kamera', 'camera', { accept: 'image/*', capture: 'environment' }], ['PDF', 'cat_bill', { accept: 'application/pdf', multiple: true }],
] : [['Foto atau PDF', 'camera', { accept: 'image/*,application/pdf', multiple: true }]];

export function editor(app, id) {
  const { ledger } = app;
  // Alamatnya id transaksi, atau {id, month} untuk membayar tagihan.
  const bill = typeof id === 'object' ? id : null;
  const entry = new Entry(ledger, bill ? null : id, bill);
  const types = h('.types', { role: 'tablist' });
  const amount = h('.entry-amount');
  const shortcuts = h('.chips.scroll');
  const notice = h('.notice', { role: 'status' });
  const tell = (text, action, onaction, recorded = false) => {
    notice.classList.toggle('recorded', recorded);
    notice.replaceChildren(...(text ? [h('p', {}, text), action && h('button.link', { onclick: onaction }, action)].filter(Boolean) : []));
  };
  const uploads = FILE_PICKERS.map(([label, name, kind]) => {
    const input = h('input', { type: 'file', hidden: true, 'aria-label': label, ...kind, onchange: () => {
      const files = [...input.files];
      input.value = '';
      if (files.length) scan(files);
    } });
    return { label, name, input };
  });
  let reading = false;

  async function scan(files) {
    reading = true;
    tell('Membaca… Mutasi yang panjang bisa sampai dua menit.');
    render();
    try {
      const { items, balanced } = await app.family.readReceipt(await prepareFiles(files));
      // Layarnya bisa sudah ditinggalkan selama menunggu.
      if (!root.isConnected) return;
      const [first] = resolveItems(items, ledger, { fallback: entry.walletId });
      if (items.length > 1 || first.attach || (first.debt && first.status !== 'SAME')) return app.swap('periksa', { items, balanced });
      use(items[0], false);
    } catch (error) {
      if (!(error instanceof FamilyError || error instanceof DOMException)) console.error(error);
      tell(error instanceof FamilyError ? error.message : 'Fotonya tidak bisa dibuka. Coba foto lain.');
    }
    reading = false;
    render();
  }

  function use(item, force) {
    const { status, match } = entry.fill(item, force);
    if (status === 'SAME' && !force) return tell(`Sudah pernah dicatat: ${aboutRecorded(ledger, match)}. Yang ini dilewati.`, 'Tetap catat', () => { use(item, true); render(); }, true);
    note.value = entry.note;
    tell([
      status === 'SAME' && `Sudah pernah dicatat: ${aboutRecorded(ledger, match)}.`,
      status === 'SIMILAR' && `Mirip dengan ${aboutRecorded(ledger, match)}. Pastikan bukan transaksi yang sama.`,
      !item.clear && 'Nominalnya kurang jelas di foto. Periksa dulu.',
      !item.date && 'Tanggalnya tidak terbaca, jadi dipakai hari ini.',
    ].filter(Boolean).join(' ') || 'Sudah terbaca. Periksa sebentar, lalu simpan.', null, null, Boolean(match));
  }

  const pickers = h('.pickers');
  const grid = h('.grid');
  let showKeys = false;
  const basket = h('.basket');
  const save = h('button.main', { onclick: () => app.once(async () => {
    const isNew = !entry.id;
    const saved = await entry.save();
    app.back();
    if (isNew) toast('Tersimpan', () => app.act(() => ledger.setDeleted('transactions', saved, true)));
  }) });
  const change = (block) => () => { block(); render(); };
  const note = h('input.note', {
    type: 'text', maxlength: 200, value: entry.note, placeholder: entry.id ? 'Catatan' : 'Tulis: kopi 25rb gopay', 'aria-label': 'Catatan', autocomplete: 'off', enterkeyhint: 'done',
    oninput: change(() => entry.setNote(note.value)), onkeydown: (event) => { if (event.key === 'Enter') note.blur(); },
    // Keyboard sistem dan tombol angka tidak tampil bersamaan.
    onfocus: () => root.classList.add('typing'), onblur: () => root.classList.remove('typing'),
  });

  function render() {
    const isTransfer = entry.type === 'TRANSFER';
    types.replaceChildren(...[['EXPENSE', 'Keluar'], ['INCOME', 'Masuk'], ['TRANSFER', 'Transfer']].map(([type, label]) =>
      h('button', { role: 'tab', 'aria-selected': String(entry.type === type), onclick: change(() => entry.setType(type)) }, label)));
    amount.replaceChildren(bigAmount(rupiah(Number(entry.digits))));
    amount.classList.toggle('blank', !entry.digits);
    const canMove = entry.id && entry.type === 'EXPENSE' && ledger.transaction(entry.id)?.type === 'EXPENSE' && !ledger.transaction(entry.id).installment_id;
    const blank = !entry.id && !entry.note && !entry.digits && !reading;
    shortcuts.replaceChildren(...(canMove ? [h('button.chip', { onclick: () => app.swap('ubah-cicilan', { from: entry.id }) }, 'Jadikan cicilan')] : []), ...(blank ? uploads.map(({ label, name, input }) => h('button.chip.photo', { onclick: () => input.click() }, icon(name, 18), label)) : []), ...(blank ? entry.shortcuts() : [])
      .map((text) => h('button.chip', { onclick: change(() => { note.value = text; entry.setNote(text); }) }, text)));
    const options = walletOptions(ledger);
    const day = dayFromMillis(entry.occurredAt);
    const date = h('input', {
      type: 'date', value: toIso(day), 'aria-label': 'Tanggal', onclick: () => { try { date.showPicker(); } catch { /* iPhone membukanya sendiri */ } },
      onchange: change(() => { if (date.value) entry.setDay(fromIso(date.value)); }),
    });
    pickers.replaceChildren(...[
      picker(isTransfer ? 'Dari dompet' : 'Dompet', options, entry.walletId, (it) => change(() => entry.setWallet(it))()),
      isTransfer && picker('Ke dompet', options.filter((it) => it.id !== entry.walletId), entry.toWalletId, (it) => change(() => { entry.toWalletId = it; })()),
      pickerBox('Tanggal', dayLabel(day), 'calendar', date),
    ].filter(Boolean));
    grid.replaceChildren(...(isTransfer ? [options.length < 2 && h('p.muted.wide', {}, 'Transfer butuh minimal dua dompet. Tambahkan dulu di menu Dompet.')].filter(Boolean)
      : categoryOptions(ledger, entry.type).map((it) => h('button.category', {
        'aria-pressed': String(it.id === entry.categoryId), onclick: change(() => { entry.categoryId = entry.categoryId === it.id ? null : it.id; }),
      }, tile(it.icon), h('small', {}, it.name)))));
    // Tanpa barang, tautannya di bawah kategori supaya tidak mengganggu pencatatan cepat.
    const hasItems = Boolean(entry.basket?.items.length);
    basket.classList.toggle('below', !hasItems);
    // Tombol angka disembunyikan supaya daftar barangnya kelihatan.
    keypad.hidden = hasItems && !showKeys;
    basket.replaceChildren(...(entry.type === 'EXPENSE' && !entry.bill ? [basketPanel(ledger, entry, render), keypad.hidden && h('button.link', { onclick: () => { showKeys = true; render(); } }, 'Ubah nominal')].filter(Boolean) : []));
    // Tombol yang belum aktif menyebutkan apa yang kurang.
    save.disabled = reading || Boolean(entry.problem);
    save.textContent = reading ? 'Membaca…' : entry.problem ?? 'Simpan';
  }

  const keypad = h('.keypad', {}, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', 'hapus'].map((key) =>
    h('button', { onclick: change(() => entry.press(key)), 'aria-label': key === 'hapus' ? 'Hapus satu angka' : key }, key === 'hapus' ? icon('back', 24) : key)));
  const root = h('.entry', {}, h('.entry-head', {}, h('button.round', { onclick: app.back, 'aria-label': 'Tutup' }, icon('close', 24)), types,
    entry.id ? h('button.round', { 'aria-label': 'Hapus transaksi', onclick: () => app.once(async () => {
      await ledger.setDeleted('transactions', entry.id, true);
      app.back();
      toast('Transaksi dihapus', () => app.act(() => ledger.setDeleted('transactions', entry.id, false)));
    }) }, icon('delete', 24)) : h('span.round')), amount, h('.pad', {}, note), shortcuts, ...uploads.map((it) => it.input),
  h('.entry-body', {}, h('.entry-scroll', {}, notice, pickers, basket, grid), keypad, save));
  render();
  if (bill?.card) tell('Isi sesuai yang dibayar. Dicatat sebagai transfer, jadi tidak dihitung sebagai pengeluaran lagi.');
  else if (entry.bill) tell(entry.digits ? 'Nominalnya masih perkiraan. Sesuaikan, lalu simpan.' : 'Isi nominal tagihannya, lalu simpan.');
  return { root };
}

const aboutRecorded = (ledger, it) => `${it.note || (it.type === 'TRANSFER' ? 'Transfer' : ledger.categoryName(it.category_id)) || 'Tanpa kategori'}, ${rupiah(it.amount)}, ${dayLabel(dayFromMillis(it.occurred_at))}`;

/** Hasil baca yang berisi banyak transaksi: pilih mana yang dicatat. */
export function reviewScreen(app, { items, balanced }) {
  const { ledger } = app;
  const review = new Review(items, ledger);
  const wallet = h('.review-wallet');
  const lists = h('.page-part');
  const save = h('button.main', { onclick: () => app.once(async () => {
    const count = review.chosen.length;
    const ids = await review.save();
    const added = count - ids.length;
    app.back();
    if (!ids.length) return toast(`Daftar barang ditambahkan ke ${added} catatan`);
    toast(`${ids.length} transaksi tersimpan${added ? `, ${added} dilengkapi barangnya` : ''}`, () => app.act(() => review.undo(ids)));
  }) });

  function row(it) {
    const isTransfer = it.type === 'TRANSFER';
    const box = h('input', { type: 'checkbox', checked: it.checked, 'aria-label': `Catat ${it.item.place || 'transaksi'}, ${rupiah(it.item.amount)}`, onchange: () => { it.checked = box.checked; count(); } });
    const category = !isTransfer && h('select.category-pick', { 'aria-label': `Kategori ${it.item.place}`, onchange: () => review.setCategory(it, category.value) },
      h('option', { value: '', selected: !it.categoryId }, 'Tanpa kategori'), ledger.categories(it.type).map((one) => h('option', { value: one.id, selected: one.id === it.categoryId }, one.name)));
    if (category && it.debt) category.hidden = it.asDebt;
    const recorded = it.status === 'SAME' ? `Sudah pernah dicatat: ${aboutRecorded(ledger, it.match)}${it.attach ? '. Hanya daftar barangnya yang ditambahkan.' : ''}`
      : it.status === 'SIMILAR' && `Mirip dengan ${aboutRecorded(ledger, it.match)}. Centang bila ini transaksi lain.`;
    const warnings = [
      it.status !== 'SAME' && !it.item.clear && 'Nominalnya kurang jelas. Centang bila sudah benar.',
      it.status !== 'SAME' && !it.item.date && 'Tanggalnya tidak terbaca, jadi dipakai hari ini.',
    ].filter(Boolean).join(' ');
    return h('.review-row', {}, box, h('.review-text', {},
      h('.review-top', {}, h('b', {}, it.item.place || 'Tanpa nama'), h(`span.amount${it.income ? '.in' : ''}`, {}, `${it.income ? '+' : ''}${rupiah(it.item.amount)}`)),
      h('small', {}, `${dayLabel(it.day)} · ${isTransfer ? `Transfer ${ledger.walletName(it.walletId)} ke ${ledger.walletName(it.toWalletId)}` : ledger.walletName(it.walletId)}${it.basket ? ` · ${it.basket.items.length} barang` : ''}`),
      it.paysCard && it.status !== 'SAME' && h('label.payer', {}, it.income ? 'Dibayar dari' : 'Membayar kartu', payerPick(it)),
      recorded && h('small.recorded', {}, recorded), warnings && h('small.warn', {}, warnings),
      it.status !== 'SAME' && it.debt && h('label.debt-pick', {}, h('input', { type: 'checkbox', checked: it.asDebt, onchange: () => { it.asDebt = !it.asDebt; if (category) category.hidden = it.asDebt; } }),
        `Cicilan ke-${it.debt.number} dari ${it.debt.total}`),
      it.status !== 'SAME' && category));
  }

  function payerPick(it) {
    const chosen = it.income ? it.walletId : it.toWalletId;
    const select = h('select.category-pick', { onchange: () => { review.setPayer(it, select.value); render(); } },
      ledger.wallets().filter((one) => isCard(one) !== it.income).map((one) => h('option', { value: one.id, selected: one.id === chosen }, one.name)));
    return select;
  }

  function count() {
    const { length } = review.chosen;
    save.disabled = !length;
    save.textContent = length ? (review.chosen.every((it) => it.attach) ? 'Tambahkan daftar barang' : `Catat ${length} transaksi`) : 'Centang yang mau dicatat';
  }

  function render() {
    const { asking, fresh, attaching, skipped } = review.sections;
    wallet.replaceChildren(picker('Dompet untuk semua', walletOptions(ledger), review.walletId, (id) => { review.setWallet(id); render(); }));
    lists.replaceChildren(...[
      asking.length && panel({ title: `Perlu dicek (${asking.length})` }, asking.map(row)),
      fresh.length && panel({ title: `Baru (${fresh.length})` }, fresh.map(row)),
      attaching.length && panel({ title: `Dilengkapi barangnya (${attaching.length})` }, attaching.map(row)),
      skipped.length && panel({ title: `Sudah tercatat, dilewati (${skipped.length})` }, skipped.map(row)),
    ].filter(Boolean));
    count();
  }
  render();
  return { root: h('.page.form.review', {}, formHeader('Pilih yang dicatat', app.back),
    balanced === false && h('.notice', { role: 'status' }, h('p', {}, 'Jumlahnya tidak cocok dengan saldo akhir di mutasi. Mungkin ada baris yang terlewat atau salah baca, jadi periksa dulu.')),
    balanced === true && h('p.muted.small', {}, 'Cocok dengan saldo awal dan saldo akhir di mutasi.'),
    wallet, lists, h('.review-save', {}, save)) };
}

// Tagihan rutin

const billAmount = ({ bill, estimate, payment }) => (payment ? rupiah(payment.amount) : estimate ? `${bill.is_fixed ? '' : '± '}${rupiah(estimate)}` : 'Belum tahu');

/** "Lewat 3 hari, jatuh tempo 20 Desember" */
function dueText({ due }, now) {
  if (due < now) return `Lewat ${now - due} hari, jatuh tempo ${dayMonth(due)}`;
  if (due === now) return 'Jatuh tempo hari ini';
  return due - now <= 10 ? `${due - now} hari lagi, ${dayMonth(due)}` : `Jatuh tempo ${dayMonth(due)}`;
}

function billRow(app, status, now, { mask = (text) => text, onedit } = {}) {
  const { bill, month } = status;
  return h('.row', {}, tile('cat_bill'), h(onedit ? 'button.row-text' : 'span.row-text', { onclick: onedit }, h('b', {}, bill.name), h(`small${status.due < now ? '.late' : ''}`, {}, dueText(status, now)), h('small', {}, mask(billAmount(status)))),
    h('button.chip.pay', { 'aria-label': `Bayar ${bill.name}`, onclick: () => app.open('catat', { id: bill.id, month }) }, 'Bayar'));
}

const billStatuses = (ledger, now) => ledger.bills().map((it) => billStatus(it, ledger.billPayments(now), now)).sort((a, b) => a.due - b.due);

/** Ringkasan di Beranda: hanya yang perlu dibayar sekarang. */
function billPanel(app, now, hidden) {
  const all = billStatuses(app.ledger, now);
  const waiting = all.filter((it) => it.needsPayment);
  const text = !all.length ? 'Listrik, WiFi, BPJS: isi sekali, lalu diingatkan setiap bulan.'
    : all.some((it) => !it.payment) ? 'Belum ada yang perlu dibayar sekarang.' : 'Semua tagihan bulan ini sudah beres.';
  return panel({ title: 'Tagihan rutin', action: all.length ? 'Atur' : 'Tambah', onaction: () => app.open('tagihan') },
    waiting.length ? waiting.map((it) => billRow(app, it, now, { mask: (amount) => (hidden ? HIDDEN : amount) })) : h('p.muted.pad', {}, text));
}

export function bills(app) {
  const { ledger } = app;
  const root = h('.page.form');
  const render = () => {
    const now = today();
    const all = billStatuses(ledger, now);
    const unpaid = all.filter((it) => !it.bill.is_fixed && !it.payment);
    const paid = all.filter((it) => !it.bill.is_fixed && it.payment);
    const fixed = all.filter((it) => it.bill.is_fixed);
    const misplaced = ledger.installments().filter((it) => remaining(it, now) > 0 && looksLikeBill(it.name));
    const perMonth = all.reduce((sum, it) => sum + (it.payment?.amount ?? it.estimate), 0);
    const settings = (it, detail) => installmentRow(it.bill, detail, billAmount(it), () => app.open('ubah-tagihan', it.bill.id), 'cat_bill');
    root.replaceChildren(...[
      formHeader('Tagihan rutin', app.back),
      misplaced.length && misplacedPanel(app, misplaced),
      !all.length && panel({}, empty('Belum ada tagihan', 'Listrik, WiFi, BPJS, dan langganan. Yang tetap dicatat sendiri, yang berubah-ubah diingatkan setiap bulan.')),
      all.length > 0 && h('.total', {}, h('p.muted', {}, 'Perkiraan per bulan'), bigAmount(rupiah(perMonth))),
      unpaid.length > 0 && panel({ title: 'Belum dibayar' }, unpaid.map((it) => billRow(app, it, now, { onedit: () => app.open('ubah-tagihan', it.bill.id) }))),
      paid.length > 0 && panel({ title: 'Sudah dibayar' }, paid.map((it) => settings(it, `Dibayar ${dayMonth(dayFromMillis(it.payment.occurred_at))}`))),
      fixed.length > 0 && panel({ title: 'Dicatat otomatis' }, fixed.map((it) => settings(it, `Setiap tanggal ${it.bill.day_of_month} dari ${ledger.walletName(it.bill.wallet_id)}`))),
      h('button.tonal', { onclick: () => app.open('ubah-tagihan') }, 'Tambah tagihan'),
    ].filter(Boolean));
  };
  render();
  return { root, update: render };
}

const misplacedPanel = (app, items) => panel({ title: 'Ini sepertinya tagihan' }, h('p.muted.pad', {}, 'Selama masih di menu Cicilan, ikut dihitung sebagai utang di rasio.'),
  items.map((it) => h('.row', {}, tile('cat_bill'), h('span.row-text', {}, h('b', {}, it.name), h('small', {}, rupiah(it.amount))),
    h('button.chip', { 'aria-label': `Pindahkan ${it.name}`, onclick: () => app.open('ubah-tagihan', { from: it.id }) }, 'Pindahkan'))));

/** [id] tagihan yang diubah, atau {from} untuk memindahkan cicilan menjadi tagihan. */
export function billForm(app, id) {
  const { ledger } = app;
  const now = today();
  const from = typeof id === 'object' ? ledger.installments().find((it) => it.id === id.from) : null;
  const existing = id && !from ? ledger.bills().find((it) => it.id === id) : null;
  const source = existing ?? from;
  const form = {
    name: source?.name ?? '', digits: source?.amount ? String(source.amount) : '', walletId: source?.wallet_id ?? ledger.wallets()[0]?.id ?? null,
    day: source?.day_of_month ?? parts(now).date, fixed: existing ? existing.is_fixed : from ? !usuallyVaries(from.name) : false,
  };
  const name = h('input', { type: 'text', maxlength: 60, value: form.name, autocomplete: 'off', oninput: () => { form.name = name.value; render(); } });
  const kinds = h('.chips');
  const label = h('span');
  const amount = h('label.field', {}, label, amountInput(form.digits, (digits) => { form.digits = digits; render(); }));
  const pickers = h('.pickers');
  const about = h('p.muted.small');
  const firstMonth = () => {
    if (from) return monthOf(nextDue(from, now) ?? billDue({ day_of_month: form.day }, firstBillMonth(form.day, now)));
    // Yang baru menjadi tetap tidak boleh mencatat bulan-bulan yang sudah lewat.
    return existing && (existing.is_fixed || !form.fixed) ? existing.first_month : firstBillMonth(form.day, now);
  };
  const save = h('button.main', { onclick: () => app.once(async () => {
    await ledger.saveBill({
      id: existing?.id, name: form.name, amount: Number(form.digits), isFixed: form.fixed, walletId: form.walletId, dayOfMonth: form.day, firstMonth: firstMonth(),
    }, from?.id);
    app.back();
  }) });
  function render() {
    kinds.replaceChildren(...[[false, 'Berubah-ubah'], [true, 'Tetap']].map(([fixed, text]) =>
      h(`button.chip${form.fixed === fixed ? '.on' : ''}`, { 'aria-pressed': String(form.fixed === fixed), onclick: () => { form.fixed = fixed; render(); } }, text)));
    label.textContent = form.fixed ? 'Nominal per bulan' : 'Perkiraan per bulan (boleh kosong)';
    pickers.replaceChildren(
      picker(form.fixed ? 'Potong dari' : 'Biasanya dari', walletOptions(ledger), form.walletId, (it) => { form.walletId = it; render(); }),
      picker(form.fixed ? 'Setiap tanggal' : 'Batas tanggal', Array.from({ length: 31 }, (_, index) => ({ id: String(index + 1), name: String(index + 1), icon: 'calendar' })),
        String(form.day), (it) => { form.day = Number(it); render(); }));
    about.textContent = form.fixed ? `Dicatat sendiri setiap tanggal ${form.day}, mulai ${monthLabel(firstMonth())}.`
      : 'Diingatkan di Beranda mulai 10 hari sebelumnya. Tekan Bayar, lalu isi nominalnya.';
    const problem = !form.name.trim() ? 'Isi nama tagihannya dulu' : form.fixed && !Number(form.digits) ? 'Isi nominal per bulannya' : !form.walletId ? 'Pilih dompet' : null;
    save.disabled = Boolean(problem);
    save.textContent = problem ?? 'Simpan';
  }
  render();
  return { root: h('.page.form', {}, formHeader(existing ? 'Ubah tagihan' : from ? 'Pindahkan ke tagihan' : 'Tagihan baru', app.back), field('Nama, misalnya Listrik', name), kinds, amount, pickers, about, save,
    from && h('p.muted.small', {}, 'Dihapus dari menu Cicilan. Yang sudah tercatat tetap ada, dan kategorinya menjadi Tagihan.'),
    existing && [h('button.link.danger', { onclick: () => app.once(async () => {
      await ledger.setDeleted('bills', id, true);
      app.back();
      toast('Tagihan dihapus', () => app.act(() => ledger.setDeleted('bills', id, false)));
    }) }, 'Hapus tagihan'), h('p.muted.small', {}, 'Yang sudah tercatat tetap ada di daftar transaksi.')]) };
}

// Kesehatan keuangan

const HEALTH_COLORS = { GOOD: 'var(--income)', FAIR: 'var(--marker)', LOW: 'var(--error)' };
const SAVE_LABELS = { GOOD: 'Bagus', FAIR: 'Cukup', LOW: 'Kurang' };
const FUND_LABELS = { GOOD: 'Kuat', FAIR: 'Cukup', LOW: 'Kurang' };

function healthPanel(app, now) {
  const { ledger } = app;
  const { income } = ledger;
  const debt = debtSummary(ledger.installments(), income, now);
  const marked = ledger.wallets().filter((it) => it.is_savings);
  const it = health(ledger.periodTotals(PayPeriod.of(now, ledger.preferences.payday), 3), marked.length ? marked.reduce((sum, wallet) => sum + wallet.balance, 0) : null);
  const check = (title, value, badge, color, text, open) => h('button.check', { onclick: open },
    h('span.check-top', {}, h('b', {}, title), value && h('b', {}, value), badge && h('span.level', { css: { '--color': color } }, badge)), h('small', {}, text));
  const debtLevel = income ? level(debt.perMonth, income) : null;
  return panel({ title: 'Cek kesehatan keuangan' },
    check('Cicilan', income && percent(debt.perMonth, income), debtLevel && LEVELS[debtLevel][0], LEVEL_COLORS[debtLevel],
      income ? 'Dari penghasilan. Sehat bila paling banyak 30%.' : 'Isi penghasilan bulanan dulu di menu Cicilan.', () => app.open('cicilan')),
    check('Uang yang disisihkan', it.rate !== null && `${tenths(it.rate)}%`, SAVE_LABELS[it.saveLevel], HEALTH_COLORS[it.saveLevel],
      it.rate === null ? 'Muncul setelah ada satu periode penuh dengan pemasukan tercatat.'
        : `${it.saved < 0 ? `Pengeluaran lebih besar ${rupiah(-it.saved)}` : `Tersisa ${rupiah(it.saved)}`} per periode, rata-rata ${it.count} periode terakhir. Minimal 10%, idealnya 20%.`),
    check('Dana darurat', it.months !== null && `${tenths(it.months)} bulan`, FUND_LABELS[it.fundLevel], HEALTH_COLORS[it.fundLevel],
      it.savings === null ? 'Tandai dulu dompet mana yang berisi tabungan, di menu Dompet.'
        : it.months === null ? 'Muncul setelah ada satu periode penuh dengan pengeluaran tercatat.'
          : `Cukup untuk ${tenths(it.months)} bulan pengeluaran, sekitar ${rupiah(it.monthly)} per bulan. ${it.missing ? `Kurang ${rupiah(it.missing)} lagi sampai 3 bulan.` : 'Anjurannya 3 sampai 6 bulan.'}`, () => app.tab('dompet')));
}

// Cicilan

const installmentRow = (item, detail, amount, onclick, name = 'calendar') =>
  h(onclick ? 'button.row' : '.row', { onclick }, tile(name), h('span.row-text', {}, h('b', {}, item.name), h('small', {}, detail)), h('span.amount', {}, amount));

const LEVEL_COLORS = { HEALTHY: 'var(--income)', CAREFUL: 'var(--marker)', HEAVY: 'var(--error)' };

function ratioPanel(app, debt) {
  const { income, perMonth, consumer, unsorted } = debt;
  if (!income) {
    return panel({ title: 'Rasio cicilan' }, h('.pad.gap', {},
      h('p.muted', {}, 'Isi penghasilan bulanan keluarga, supaya terlihat apakah cicilannya masih sehat.'),
      perMonth > 0 && h('p', {}, `Cicilan per bulan ${rupiah(perMonth)}.`),
      h('button.main', { onclick: () => app.open('penghasilan') }, 'Isi penghasilan')));
  }
  const state = level(perMonth, income);
  const [name, meaning] = LEVELS[state];
  return panel({ title: 'Rasio cicilan', action: 'Ubah penghasilan', onaction: () => app.open('penghasilan') }, h('.pad.gap', {},
    h('.ratio', {}, bigAmount(percent(perMonth, income)), h('span.level', { css: { '--color': LEVEL_COLORS[state] } }, name)),
    gauge(perMonth, income, LEVEL_COLORS[state]),
    h('p', {}, `${rupiah(perMonth)} dari ${rupiah(income)} per bulan. ${meaning}`),
    consumer > 0 && h('p.muted', {}, consumerText(consumer, income)),
    unsorted > 0 && h('p.muted', {}, `${unsorted} cicilan belum diberi jenis. Sentuh cicilannya untuk memilih.`)));
}

const consumerText = (consumer, income) => (consumer * 100 <= income * SAFE_CONSUMER
  ? `Utang konsumtif ${percent(consumer, income)}, masih di dalam anjuran 10%.` : `Utang konsumtif ${percent(consumer, income)}, lewat dari anjuran 10%.`);

/** Penuh di 50%; garisnya menandai batas 30%. */
const gauge = (perMonth, income, color) => h('.gauge', { 'aria-hidden': 'true' }, bar(perMonth / income / 0.5, color), h('i'), h('small', {}, 'batas 30%'));

/** Lebih dari ini, daftarnya diringkas dulu. */
const FEW_STEPS = 4;

/** Setiap baris: kapan, apa yang lunas, dan cicilan per bulan yang tersisa sesudahnya. */
function stepsPanel({ steps, outstanding, income, perMonth, safeAfter }, isOpen, onopen) {
  const max = Math.max(perMonth, ...steps.map((it) => it.after));
  const step = (when, what, after) => h('.step', {},
    h('.step-top', {}, h('b', {}, when), h('b', {}, after ? rupiah(after) : 'Bebas cicilan')),
    h('.step-top', {}, h('small', {}, what), after > 0 && income > 0 && h('small', {}, `${percent(after, income)} penghasilan`)),
    bar(max ? after / max : 0, income ? LEVEL_COLORS[level(after, income)] : COLORS[1]));
  const brief = steps.length > FEW_STEPS + 1 && !isOpen;
  return panel({ title: 'Kapan cicilan berkurang' }, h('.pad.gap', {},
    h('.facts', {}, h('span', {}, h('small', {}, 'Sisa semuanya'), h('b', {}, rupiah(outstanding))), h('span', {}, h('small', {}, 'Lunas semua'), h('b', {}, monthLabel(steps.at(-1).month)))),
    safeAfter !== null && h('p.versus', {}, `Kembali di bawah batas 30% setelah ${monthLabel(safeAfter)}.`),
    h('p.muted.small', {}, 'Angka di kanan adalah cicilan per bulan.'),
    step('Sekarang', 'Semua cicilan berjalan', perMonth),
    (brief ? steps.slice(0, FEW_STEPS) : steps).map((it) => step(`Setelah ${monthLabel(it.month)}`, `${it.names.join(', ')} lunas, ${rupiah(it.freed)}`, it.after)),
    brief && h('button.tonal', { onclick: onopen }, `Lihat semua (${steps.length})`),
    h('p.muted.small', {}, 'Dihitung dari sisa angsuran. Kalau dilunasi lebih cepat, angka dari bank bisa berbeda.')));
}

function simulationPanel(ledger) {
  let amount = 0;
  const result = h('div', { role: 'status' });
  const render = () => {
    const { income, perMonth, room, consumerRoom, safeAfter } = debtSummary(ledger.installments(), ledger.income, today());
    if (!income) return;
    const after = perMonth + amount;
    const [name, meaning] = LEVELS[level(after, income)];
    result.replaceChildren(...(amount ? [h('p', {}, h('b', {}, `Rasionya menjadi ${percent(after, income)}: ${name}.`)), h('p.muted', {}, meaning)]
      : [h('p.muted', {}, room ? `Sampai batas 30%, masih ada ruang ${rupiah(room)} per bulan. Untuk utang konsumtif, ${consumerRoom ? `paling banyak ${rupiah(consumerRoom)}` : 'ruangnya sudah habis'}.`
        : safeAfter === null ? 'Sudah tidak ada ruang untuk cicilan baru.' : `Belum ada ruang untuk cicilan baru sampai ${monthLabel(safeAfter)}.`)]));
  };
  // Hasilnya di atas isian, supaya tidak tertutup keyboard.
  const root = panel({ title: 'Coba cicilan baru' }, h('.pad.gap', {}, result, field('Nominal per bulan', amountInput('', (digits) => { amount = Number(digits); render(); }))));
  return { root, render };
}

const BUDGET_LEVELS = { OK: ['Aman', 'var(--income)'], NEAR: ['Hati-hati', 'var(--marker)'], OVER: ['Lewat', 'var(--error)'] };

function budgetPanel(app, now, mask = rupiah) {
  const { budget } = app.ledger;
  const it = budgetStatus(budget, budget.amount ? app.ledger.budgetSpending(budget.categories, now) : [], now);
  if (!it) {
    return panel({ title: 'Anggaran mingguan' }, h('.pad.gap', {},
      h('p.muted', {}, 'Tentukan jatah belanja seminggu supaya tidak berlebihan. Sisanya terlihat di Beranda.'),
      h('button.tonal', { onclick: () => app.open('anggaran') }, 'Buat anggaran')));
  }
  const [label, color] = BUDGET_LEVELS[it.level];
  return panel({ title: 'Belanja minggu ini', action: 'Atur', onaction: () => app.open('anggaran') }, h('.pad.budget', {},
    h('.check-top', {}, h('b', {}, `${it.left < 0 ? 'Lewat' : 'Sisa'} ${mask(Math.abs(it.left))}`), it.level !== 'OVER' && h('span.level', { css: { '--color': color } }, label)),
    bar(it.allowance ? Math.min(1, it.spent / it.allowance) : 1, color),
    h('p', {}, budgetAdvice(it, mask)), h('p.muted.small', {}, budgetUsed(it, mask))));
}

export function budgetForm(app) {
  const { ledger } = app;
  const { budget } = ledger;
  const names = ledger.categories('EXPENSE').map((it) => it.name).filter((it) => !NOT_BUDGETED.includes(it));
  const chosen = new Set((budget.amount ? budget.categories : BUDGET_CATEGORIES).filter((it) => names.includes(it)));
  const first = ledger.firstExpenseDay();
  let digits = budget.amount ? String(budget.amount) : '';
  const save = h('button.main', { onclick: () => app.once(async () => { await ledger.setBudget(Number(digits), [...chosen]); app.back(); }) });
  const change = (value) => {
    digits = value;
    save.disabled = !Number(digits) || !chosen.size;
    save.textContent = !Number(digits) ? 'Isi jatahnya dulu' : chosen.size ? 'Simpan' : 'Pilih kategorinya dulu';
  };
  const input = amountInput(digits, change);
  const advice = h('.gap');
  const chips = h('.chips');
  const render = () => {
    chips.replaceChildren(...names.map((name) => h(`button.chip${chosen.has(name) ? '.on' : ''}`, {
      'aria-pressed': String(chosen.has(name)), onclick: () => { if (!chosen.delete(name)) chosen.add(name); render(); },
    }, name)));
    const it = suggestBudget(ledger.budgetSpending([...chosen]), first, today());
    advice.replaceChildren(...it ? [
      h('button.tonal', { onclick: () => { input.value = group(it.amount); change(String(it.amount)); } }, `Pakai saran, ${rupiah(it.amount)}`),
      h('p.muted.small', {}, `Biasanya ${rupiah(it.average)} seminggu, dari ${it.weeks} minggu terakhir. Sarannya dikurangi 10%.`),
    ] : chosen.size ? [h('p.muted.small', {}, 'Saran nominal muncul setelah ada dua minggu penuh catatan belanja.')] : []);
    change(digits);
  };
  render();
  return { root: h('.page.form', {}, formHeader('Anggaran mingguan', app.back),
    h('p', {}, 'Jatah belanja dari Senin sampai Minggu. Cicilan, tagihan, dan transfer tidak dihitung.'),
    field('Jatah per minggu', input), advice, h('p', {}, h('b', {}, 'Yang dihitung')), chips, save,
    budget.amount > 0 && h('button.link', { onclick: () => app.once(async () => { await ledger.setBudget(0, []); app.back(); }) }, 'Berhenti pakai anggaran'),
    h('p.muted.small', {}, 'Kalau lewat, jatah minggu depannya berkurang. Kalau sisa, tidak ditambahkan, supaya jadi tabungan. Anggaran ini untuk belanja semua anggota keluarga.')) };
}

export function incomeForm(app) {
  const { ledger } = app;
  let digits = ledger.income ? String(ledger.income) : '';
  const estimate = estimateIncome(ledger.salaries(PayPeriod.of(today(), ledger.preferences.payday)));
  const save = h('button.main', { onclick: () => app.once(async () => { await ledger.setIncome(Number(digits)); app.back(); }) });
  const change = (value) => {
    digits = value;
    save.disabled = !Number(digits);
    save.textContent = Number(digits) ? 'Simpan' : 'Isi nominalnya dulu';
  };
  const input = amountInput(digits, change);
  change(digits);
  return { root: h('.page.form', {}, formHeader('Penghasilan keluarga', app.back),
    h('p', {}, 'Jumlahkan penghasilan rutin semua anggota keluarga dalam sebulan. THR dan bonus jangan dihitung.'),
    field('Penghasilan per bulan', input),
    estimate && h('button.tonal', { onclick: () => { input.value = group(estimate); change(String(estimate)); } }, `Pakai gaji tercatat, ${rupiah(estimate)}`),
    save, h('p.muted.small', {}, 'Angka ini dipakai bersama oleh semua anggota keluarga, dan hanya untuk menghitung rasio. Saldo tidak berubah.')) };
}

/** Pengeluaran yang kelihatannya cicilan, dari nomor seperti 005/024 di catatannya. */
function movePanel(app, plans) {
  const { ledger } = app;
  return panel({ title: 'Ini sepertinya cicilan' }, h('p.muted.pad', {}, 'Masih tercatat sebagai pengeluaran biasa. Setelah dipindahkan, bulan berikutnya dicatat sendiri sampai lunas.'),
    plans.map((it) => h('.row', {}, tile('cat_bill'), h('span.row-text', {}, h('b', {}, it.name), h('small', {}, `${rupiah(it.amount)}, ke-${it.number} dari ${it.total}`)),
      h('button.chip.pay', { 'aria-label': `Pindahkan ${it.name}`, onclick: () => app.open('ubah-cicilan', { from: it.from }) }, 'Periksa'))),
    h('.pad', {}, h('button.main', { onclick: () => app.once(async () => {
      const moved = await ledger.moveToInstallments(plans);
      toast(`${plans.length} pengeluaran menjadi cicilan`, () => app.act(() => ledger.undoInstallments(moved)));
    }) }, plans.length > 1 ? `Pindahkan semua (${plans.length})` : 'Pindahkan')));
}

export function installments(app) {
  const { ledger } = app;
  const { root: simulation, render: renderSimulation } = simulationPanel(ledger);
  const root = h('.page.form');
  let isOpen = false;
  const render = () => {
    const now = today();
    const items = ledger.installments();
    const active = items.filter((it) => remaining(it, now) > 0).sort((a, b) => nextDue(a, now) - nextDue(b, now));
    const finished = items.filter((it) => remaining(it, now) === 0);
    const edit = (it) => () => app.open('ubah-cicilan', it.id);
    const debt = debtSummary(items, ledger.income, now);
    renderSimulation();
    root.replaceChildren(...[
      formHeader('Cicilan', app.back),
      items.some((it) => remaining(it, now) > 0 && looksLikeBill(it.name)) && misplacedPanel(app, items.filter((it) => remaining(it, now) > 0 && looksLikeBill(it.name))),
      ledger.installmentPlans().length > 0 && movePanel(app, ledger.installmentPlans()),
      ratioPanel(app, debt),
      !items.length && panel({}, empty('Belum ada cicilan', 'Isi sekali saja. Setiap jatuh tempo, saldo dompet berkurang sendiri sampai bulan terakhir.')),
      active.length > 0 && panel({ title: 'Cicilan berjalan' }, active.map((it) => {
        const left = remaining(it, now);
        return h('button.debt', { onclick: edit(it) },
          h('span.step-top', {}, h('b', {}, it.name), h('b', {}, rupiah(it.amount))),
          h('small', {}, `${DEBT_KINDS[it.kind]?.[0] ?? 'Jenis belum dipilih'}, tanggal ${it.day_of_month} dari ${ledger.walletName(it.wallet_id)}`),
          bar(1 - left / months(it), COLORS[1]),
          h('span.step-top', {}, h('small', {}, `${left} kali lagi, sampai ${monthShort(it.last_month)} ${Math.floor(it.last_month / 12)}`), h('small', {}, `Sisa ${rupiah(it.amount * left)}`)));
      })),
      h('button.tonal', { onclick: () => app.open('ubah-cicilan') }, 'Tambah cicilan'),
      h('p.muted.small', {}, 'Cicilan yang terlanjur dicatat sebagai pengeluaran: buka catatannya di Transaksi, lalu tekan Jadikan cicilan.'),
      debt.steps.length > 0 && stepsPanel(debt, isOpen, () => { isOpen = true; render(); }),
      debt.income > 0 && simulation,
      finished.length && panel({ title: 'Sudah selesai' }, finished.map((it) => installmentRow(it, `Selesai ${monthLabel(it.last_month)}`, rupiah(it.amount), edit(it)))),
    ].filter(Boolean));
  };
  render();
  return { root, update: render };
}

/** [id] cicilan yang diubah, atau {from} untuk memindahkan pengeluaran menjadi cicilan. */
export function installmentForm(app, id) {
  const { ledger } = app;
  const now = today();
  const current = monthOf(now);
  const source = typeof id === 'object' && id ? ledger.transaction(id.from) : null;
  const existing = id && !source ? ledger.installments().find((it) => it.id === id) : null;
  const read = source && installmentNumber(source.note);
  const paid = source && dayFromMillis(source.occurred_at);
  const form = source ? {
    name: (read?.name ?? source.note).slice(0, 60), digits: String(source.amount), walletId: source.wallet_id, day: parts(paid).date,
    first: monthOf(paid), last: monthOf(paid), kind: read ? 'CONSUMER' : null, number: read?.number ?? null, total: read?.total ?? null,
  } : {
    name: existing?.name ?? '', digits: existing ? String(existing.amount) : '', walletId: existing?.wallet_id ?? ledger.wallets()[0]?.id ?? null,
    day: existing?.day_of_month ?? parts(now).date, first: existing?.first_month ?? current, last: existing?.last_month ?? current + 11, kind: existing?.kind ?? null,
  };
  const set = (key, read = (it) => it) => (value) => { form[key] = read(value); render(); };
  const plan = () => ({ from: source.id, name: form.name, amount: Number(form.digits), walletId: form.walletId, dayOfMonth: form.day, lastMonth: form.first + form.total - form.number, kind: form.kind });
  const name = h('input', { type: 'text', maxlength: 60, value: form.name, autocomplete: 'off', oninput: () => set('name')(name.value) });
  const pickers = h('.pickers');
  const summary = h('div');
  const save = h('button.main', { onclick: () => app.once(async () => {
    if (source) {
      const moved = await ledger.moveToInstallments([plan()]);
      app.back();
      return toast('Dipindahkan ke cicilan', () => app.act(() => ledger.undoInstallments(moved)));
    }
    await ledger.saveInstallment({
      id: existing?.id, name: form.name, amount: Number(form.digits), walletId: form.walletId,
      dayOfMonth: form.day, firstMonth: form.first, lastMonth: form.last, kind: form.kind,
    });
    app.back();
  }) });
  const numbers = (from, to, label) => Array.from({ length: to - from + 1 }, (_, index) => ({ id: String(from + index), name: label(from + index), icon: 'calendar' }));

  function moveLines() {
    const { lastMonth } = plan();
    const months = [...ledger.installmentSeries(plan()).keys()];
    if (!months.length) return ['Catatan ini sudah dihapus.'];
    const latest = Math.max(...months);
    // Bulan sesudah catatan terakhir yang jatuh temponya sudah lewat langsung menyusul tercatat.
    const missed = [];
    for (let month = latest + 1; month <= Math.min(lastMonth, current); month++) if (dayInMonth(month, form.day) <= now) missed.push(monthName(month));
    const left = lastMonth - latest - missed.length;
    return [
      left > 0 ? `Cicilan ke-${form.number} dari ${form.total}. Masih ${left} kali lagi, dicatat sendiri setiap tanggal ${form.day} sampai ${monthLabel(lastMonth)}.`
        : `Cicilan ke-${form.number} dari ${form.total}, lunas ${monthLabel(lastMonth)}.`,
      'Catatan ini pindah ke kategori Cicilan. Saldonya tidak berubah.',
      months.length > 1 && `${months.length - 1} catatan bulan lain dengan nama dan nominal yang sama ikut dipindahkan.`,
      missed.length > 0 && `${missed.join(', ')} belum tercatat, jadi ikut dicatat dan mengurangi saldo.`,
    ];
  }

  function render() {
    const { day, first, last } = form;
    const amount = Number(form.digits);
    const year = Math.floor(last / 12);
    const thisYear = parts(now).year;
    const problem = !form.name.trim() ? 'Isi nama cicilannya dulu' : !amount ? 'Isi nominal per bulannya' : !form.kind ? 'Pilih jenis utangnya' : !form.walletId ? 'Pilih dompet'
      : source && !form.total ? 'Pilih berapa kali cicilannya' : source && !form.number ? 'Pilih ini cicilan ke berapa' : last < first ? 'Bulan terakhir mendahului bulan mulai' : null;
    pickers.replaceChildren(...[
      picker('Jenis utang', Object.entries(DEBT_KINDS).map(([id, [label, name]]) => ({ id, name: label, icon: name })), form.kind, set('kind'), 'cat_other'),
      picker('Potong dari', walletOptions(ledger), form.walletId, set('walletId')),
      picker('Setiap tanggal', numbers(1, 31, String), String(day), set('day', Number)),
      source && picker('Berapa kali', TOTALS.concat(TOTALS.includes(form.total) || !form.total ? [] : form.total).map((it) => ({ id: String(it), name: `${it} kali`, icon: 'calendar' })), String(form.total ?? ''),
        (it) => { form.total = Number(it); if (form.number > form.total) form.number = null; render(); }, 'calendar'),
      source && picker('Ini cicilan ke', numbers(1, form.total ?? 60, String), String(form.number ?? ''), (it) => { form.number = Number(it); render(); }, 'calendar'),
      !existing && !source && picker('Mulai', numbers(current, current + 11, (it) => `${monthShort(it)} ${Math.floor(it / 12)}`), String(first), set('first', Number)),
      // Bulan dan tahun dipisah supaya cicilan panjang seperti KPR tidak perlu digulir satu per satu.
      !source && picker('Sampai dengan', numbers(0, 11, monthName), String(last % 12), set('last', (it) => year * 12 + Number(it))),
      !source && picker('Tahun', numbers(Math.min(thisYear, year), thisYear + 30, String), String(year), set('last', (it) => Number(it) * 12 + (last % 12))),
    ].filter(Boolean));
    // Akibat dari isian, ditulis sebelum disimpan supaya tidak ada potongan yang mengejutkan.
    const lines = problem ? [] : source ? moveLines() : existing ? [`Perubahan berlaku untuk bulan yang belum tercatat, sampai ${monthLabel(last)}.`] : [
      `${rupiah(amount)} dicatat setiap tanggal ${day}, ${last - first + 1} kali sampai ${monthLabel(last)}. Totalnya ${rupiah(amount * (last - first + 1))}.`,
      first === current && dayInMonth(current, day) <= now
        && `Cicilan ${monthName(current)} langsung mengurangi saldo. Kalau sudah dibayar dan dicatat, ubah Mulai ke bulan depan.`,
    ];
    if (!problem && !source && day > 28) lines.push('Di bulan yang lebih pendek, dicatat pada hari terakhir.');
    summary.replaceChildren(...(lines.length ? [panel({}, h('.pad', {}, lines.filter(Boolean).map((it) => h('p', {}, it))))] : []));
    save.disabled = Boolean(problem);
    save.textContent = problem ?? 'Simpan';
  }
  render();
  return { root: h('.page.form', {}, formHeader(source ? 'Jadikan cicilan' : existing ? 'Ubah cicilan' : 'Cicilan baru', app.back), field('Nama, misalnya Cicilan motor', name),
    field('Nominal per bulan', amountInput(form.digits, set('digits'))), pickers,
    h('p.muted.small', {}, 'Konsumtif: barang, paylater, kartu kredit. Listrik, WiFi, dan BPJS bukan utang, jadi isi di menu Tagihan rutin.'), summary, save,
    existing && [h('button.link.danger', { onclick: () => app.once(async () => {
      await ledger.setDeleted('installments', id, true);
      app.back();
      toast('Cicilan dihapus', () => app.act(async () => {
        await ledger.setDeleted('installments', id, false);
        await ledger.recordDueInstallments();
      }));
    }) }, 'Hapus cicilan'), h('p.muted.small', {}, 'Bulan yang sudah tercatat tetap ada di daftar transaksi.')]) };
}

/** Lama cicilan yang umum. */
const TOTALS = [...Array.from({ length: 59 }, (_, index) => index + 2), ...Array.from({ length: 25 }, (_, index) => 72 + index * 12)];

// Periode gajian

export function periodScreen(app) {
  const { ledger } = app;
  const root = h('.page.form');
  const render = () => {
    const { payday } = ledger.preferences;
    const period = PayPeriod.of(today(), payday);
    const options = Array.from({ length: 31 }, (_, index) => ({ id: String(index + 1), name: index ? `Tanggal ${index + 1}` : 'Tanggal 1 (bulan biasa)', icon: 'calendar' }));
    root.replaceChildren(formHeader('Periode gajian', app.back), h('p', {}, 'Sisa uang dan laporan dihitung dari satu gajian ke gajian berikutnya.'),
      h('.pickers.one', {}, picker('Gajian setiap', options, String(payday), (it) => app.act(() => ledger.setPreference({ payday: Number(it) })))),
      panel({ title: 'Periode sekarang' }, h('.pad', {}, [
        `${fullLabel(period.start)} sampai ${fullLabel(period.lastDay)}, ${period.days} hari.`,
        !period.isCalendarMonth && `Gaji masuk hitungan ini bila tanggal transaksinya ${fullLabel(period.start)} atau sesudahnya.`,
        !period.isCalendarMonth && 'Kalau gaji cair lebih awal, misalnya karena hari libur, ubah tanggal transaksinya ke tanggal gajian.',
        payday > 28 && 'Di bulan yang lebih pendek, periodenya mulai pada hari terakhir.',
      ].filter(Boolean).map((it) => h('p', {}, it)))),
      h('p.muted.small', {}, 'Setelan ini hanya untuk HP ini. Catatan Anda tidak berubah, dan tanggalnya bisa diganti kapan saja.'));
  };
  render();
  return { root, update: render };
}

// Keluarga

export function familyScreen(app, _, startMessage) {
  const { ledger, family } = app;
  let busy = false;
  let message = startMessage ?? null;
  let invite = null;
  let shown = null;
  let name = null;
  let code = '';
  const root = h('.page.form');

  const run = (block) => async () => {
    if (busy) return;
    busy = true;
    message = null;
    render();
    try {
      await block();
    } catch (error) {
      if (!(error instanceof FamilyError)) console.error(error);
      message = error instanceof FamilyError ? error.message : 'Ada yang tidak beres. Tutup aplikasinya lalu coba lagi.';
    }
    busy = false;
    render();
  };
  const signInButton = () => h('button.main', { disabled: busy, onclick: run(app.askGoogle) }, 'Masuk dengan Google');

  function signIn() {
    return [installPanel(app), panel({ title: 'Catat bersama keluarga' }, h('.pad.gap', {},
      h('p.muted', {}, 'Semua anggota melihat dompet, transaksi, dan cicilan yang sama. Tanpa internet tetap bisa mencatat; perubahannya menyusul saat tersambung.'),
      h('p.muted', {}, 'Kalau akun Google Anda sudah punya keluarga, catatan di HP ini ikut digabungkan ke sana.'), signInButton()))];
  }

  function choose(account) {
    name ??= `Keluarga ${account.name.split(' ')[0]}`;
    const create = h('button.main', { disabled: busy || !name.trim(), onclick: run(() => family.create(name)) }, 'Buat keluarga');
    const join = h('button.tonal.wide', { onclick: run(() => family.join(code)) }, 'Gabung');
    const complete = () => code.replace(/[^a-z0-9]/gi, '').length === 8;
    join.disabled = busy || !complete();
    const nameInput = h('input', { type: 'text', maxlength: 60, value: name, oninput: () => { name = nameInput.value; create.disabled = busy || !name.trim(); } });
    const codeInput = h('input', { type: 'text', maxlength: 12, value: code, autocapitalize: 'characters', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false',
      oninput: () => { code = codeInput.value; join.disabled = busy || !complete(); } });
    return [
      panel({ title: 'Punya kode undangan?' }, h('.pad.gap', {}, field('Kode undangan', codeInput), join)),
      panel({ title: 'Buat keluarga baru' }, h('.pad.gap', {}, field('Nama keluarga', nameInput), create)),
      h('p', {}, 'Catatan yang sudah ada di HP ini ikut masuk dan akan terlihat oleh semua anggota keluarga.'),
      h('button.link', { disabled: busy, onclick: run(() => family.signOut()) }, `Masuk sebagai ${account.name}. Ganti akun`),
    ];
  }

  function joined(account) {
    const { members, session } = ledger;
    const isOwner = members.some((it) => it.id === account?.id && it.is_owner);
    return [
      app.install && installPanel(app),
      panel({ title: session.householdName }, members.map((it) => h('.row', {}, tile('people'),
        h('span.row-text', {}, h('b', {}, it.id === account?.id ? `${it.name} (Anda)` : it.name), it.email && h('small', {}, it.email), it.is_owner && h('small', {}, 'Pemilik')),
        isOwner && it.id !== account.id && h('button.link', { disabled: busy, onclick: () => confirmSheet(`Keluarkan ${it.name}?`,
          `${it.email ? `Akun ${it.email}. ` : ''}Catatan yang sudah dibuatnya tetap ada di keluarga ini. Salinan yang sudah ada di HP-nya tidak ikut terhapus.`, 'Keluarkan',
          run(async () => { await family.removeMember(it.id); invite = null; })) }, 'Keluarkan')))),
      isOwner && invitePanel(),
      panel({ title: 'Sinkronisasi', action: account && 'Sinkronkan', onaction: () => app.sync() },
        h('.pad.gap', {}, h('p.muted', { role: 'status' }, syncText({ account, status: family.status, pending: family.pendingCount() }, clock)), !account && signInButton())),
      account && h('button.link.danger', { disabled: busy, onclick: () => confirmSheet(`Keluar dari ${session.householdName}?`,
        members.length > 1 ? 'HP ini menyimpan salinan catatannya, tetapi tidak lagi menerima perubahan dari anggota lain.'
          : 'Anda anggota terakhir, jadi data keluarga di server akan dihapus. Catatan di HP ini tetap ada.', 'Keluar',
        run(async () => { await family.leave(); invite = null; })) }, 'Keluar dari keluarga'),
    ];
  }

  function invitePanel() {
    const make = run(async () => { invite = await family.invite(); });
    if (!invite) {
      return panel({ title: 'Tambah anggota' }, h('.pad.gap', {}, h('p.muted', {}, 'Buat satu kode untuk setiap orang. Kodenya berlaku 24 jam dan hanya bisa dipakai sekali.'),
        h('button.main', { disabled: busy, onclick: make }, 'Buat kode undangan')));
    }
    const readable = `${invite.code.slice(0, 4)}-${invite.code.slice(4)}`;
    const until = clock(invite.expires_at);
    const text = `Kode keluarga di Catatan Keluarga: ${readable}\nBuka aplikasinya, sentuh ikon orang di Beranda, masuk dengan Google, lalu masukkan kode ini. Berlaku sampai ${until}, untuk satu orang.`;
    const share = async () => {
      try {
        if (navigator.share) return await navigator.share({ text });
        await navigator.clipboard.writeText(text);
        toast('Kode disalin');
      } catch (error) {
        if (error.name !== 'AbortError') toast(`Belum bisa dibagikan. Kodenya ${readable}`);
      }
    };
    return panel({ title: 'Tambah anggota' }, h('.pad.gap', {}, h('p.code', {}, readable),
      h('p.muted', {}, `Untuk satu orang, berlaku sampai ${until}. Berikan hanya kepada keluarga, karena pemakainya bisa melihat semua catatan.`),
      h('button.main', { onclick: share }, 'Bagikan kode'), h('button.link', { disabled: busy, onclick: make }, 'Buat kode baru')));
  }

  function render() {
    const { account } = family;
    const { shared } = ledger.session;
    // Sinkronisasi berkala tidak boleh mengganggu orang yang sedang mengetik.
    const view = JSON.stringify([busy, message, account, shared, shared && [ledger.session.householdName, ledger.members, invite, family.status, family.pendingCount()]]);
    if (view === shown) return;
    shown = view;
    root.replaceChildren(...[formHeader('Keluarga', app.back), busy && h('.progress', { role: 'progressbar', 'aria-label': 'Sedang diproses' }),
      message && panel({}, h('p.error.pad', { role: 'alert' }, message)), ...(shared ? joined(account) : account ? choose(account) : signIn())].filter(Boolean));
  }
  render();
  return { root, update: render, onStatus: render, say: (text) => { message = text; render(); }, run };
}
