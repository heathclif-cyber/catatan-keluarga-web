// Aturan pencatatan, sama dengan LedgerRepository.kt dan Installments.kt di Android.
import { cardStatus, isCard, isCardFee } from './card.js';
import { billPayment, paymentId } from './bill.js';
import { NO_BUDGET, WEEKS, mondayOf } from './budget.js';
import { dayFromMillis, dayInMonth, monthOf, parts, startMillis } from './dates.js';
import { nameId, newId } from './ids.js';
import { installmentNumber } from './numbered.js';
import { analyse, purchasesOf, renamed } from './prices.js';
import { MAX_AMOUNT } from './money.js';

const DEFAULT_CATEGORIES = [
  ['Makan & minum', 'EXPENSE', 'makan,minum,kopi,sarapan,makan siang,makan malam,jajan,nasi,nasi goreng,bakso,mie,ayam,es teh,gofood,grabfood,shopeefood,restoran,warteg'],
  ['Belanja harian', 'EXPENSE', 'belanja,sayur,beras,telur,minyak,sembako,pasar,indomaret,alfamart,supermarket,sabun,galon'],
  ['Transportasi', 'EXPENSE', 'bensin,pertalite,pertamax,parkir,tol,ojek,gojek,grab,taksi,angkot,bus,kereta,servis motor,servis mobil'],
  ['Tagihan', 'EXPENSE', 'listrik,token listrik,pln,air,pdam,internet,wifi,indihome,pulsa,paket data,bpjs,cicilan,pajak'],
  ['Rumah', 'EXPENSE', 'kontrakan,sewa,kos,perabot,renovasi,arisan,iuran'],
  ['Kesehatan', 'EXPENSE', 'obat,dokter,apotek,klinik,rumah sakit,vitamin'],
  ['Pendidikan & anak', 'EXPENSE', 'sekolah,spp,kursus,les,buku,susu,popok,uang saku,mainan'],
  ['Hiburan', 'EXPENSE', 'nonton,bioskop,netflix,spotify,game,liburan,wisata,hotel'],
  ['Sedekah & hadiah', 'EXPENSE', 'sedekah,zakat,infak,infaq,donasi,kado,kondangan'],
  ['Lainnya', 'EXPENSE', ''],
  ['Gaji', 'INCOME', 'gaji,gajian,thr,bonus,lembur,honor'],
  ['Usaha', 'INCOME', 'jualan,hasil jualan,penjualan,omzet,laba,proyek'],
  ['Pemasukan lain', 'INCOME', 'cashback,refund,bunga bank,hadiah,dividen'],
];

/** Penghasilan bulanan keluarga; 0 berarti belum diisi. */
export const NO_INCOME = { income: 0, incomeAt: 0, incomePending: false };

const DEBT_CATEGORY = 'Cicilan';
/** Sebelum ini cicilan yang ditulis sendiri selalu masuk Tagihan. Yang disimpan sesudahnya adalah pilihan pengguna. */
const DEBT_SPLIT_AT = Date.UTC(2026, 11, 25);
const DEBT_NOTE = /cicilan|angsuran|kpr|paylater/i;
const HABIT_WINDOW = 180 * 86_400_000;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Cicilan

export const months = (item) => item.last_month - item.first_month + 1;
export const dueIn = (item, month) => dayInMonth(month, item.day_of_month);
export const nextDue = (item, today) => {
  const current = monthOf(today);
  for (let month = Math.max(item.first_month, current); month <= item.last_month; month++) {
    if (dueIn(item, month) > today) return dueIn(item, month);
  }
  return null;
};
/** Berapa kali lagi harus dibayar setelah hari ini. */
export const remaining = (item, today) => {
  const next = nextDue(item, today);
  return next === null ? 0 : item.last_month - monthOf(next) + 1;
};
/** Yang belum jatuh tempo di [period], jadi belum mengurangi saldo. */
export const pendingIn = (item, period, today) => {
  let total = 0;
  for (let month = Math.max(item.first_month, monthOf(period.start)); month <= Math.min(item.last_month, monthOf(period.lastDay)); month++) {
    const due = dueIn(item, month);
    if (due > today && due >= period.start && due < period.until) total += item.amount;
  }
  return total;
};

export class Ledger {
  #cache = new Map();
  #cachedVersion = -1;

  constructor(store, now = Date.now) {
    this.store = store;
    this.now = now;
  }

  get session() { return this.store.meta.session; }
  get members() { return this.store.meta.members; }
  get preferences() { return this.store.meta.preferences; }

  /** Data awal dibuat saat pertama kali dibuka. */
  async prepare() {
    if (this.store.meta?.session) return;
    await this.store.write(({ put, setMeta }) => {
      const at = this.now();
      const session = { householdId: newId(), memberId: newId(), shared: false, householdName: '', rev: 0, ...NO_INCOME };
      setMeta({ session, members: [], preferences: { payday: 1, hideBalance: false, setupDone: false, installHint: true } });
      put('wallets', {
        id: newId(), household_id: session.householdId, owner_id: session.memberId, name: 'Tunai', kind: 'CASH',
        initial_balance: 0, created_at: at, updated_at: at, deleted_at: null, pending: true,
      });
      DEFAULT_CATEGORIES.forEach(([name, type, keywords], sort_order) => put('categories', {
        id: newId(), household_id: session.householdId, name, type, keywords, sort_order, updated_at: at, deleted_at: null, pending: true,
      }));
    });
  }

  setPreference(change) {
    return this.store.write(({ setMeta }) => setMeta({ preferences: { ...this.preferences, ...change } }));
  }

  get income() { return this.session.income ?? 0; }

  setIncome(income) {
    return this.store.write(({ setMeta }) => {
      const { session } = this;
      setMeta({ session: { ...session, income, incomeAt: Math.max(this.now(), (session.incomeAt ?? 0) + 1), incomePending: true } });
    });
  }

  /** {amount, categories, at}; amount 0 berarti tidak dianggarkan. */
  get budget() { return this.session.budget ?? NO_BUDGET; }

  setBudget(amount, categories) {
    return this.store.write(({ setMeta }) => setMeta({
      session: { ...this.session, budget: { amount, categories, at: Math.max(this.now(), this.budget.at + 1) }, budgetPending: true },
    }));
  }

  /** Belanja [names] sejak beberapa minggu lalu. Cicilan dan tagihan punya jadwal sendiri, jadi tidak ikut. */
  budgetSpending(names, today = dayFromMillis(this.now())) {
    const monday = mondayOf(today);
    return this.between(monday - WEEKS * 7, monday + 7)
      .filter((it) => it.type === 'EXPENSE' && !it.installment_id && names.includes(this.categoryName(it.category_id)))
      .map((it) => ({ day: dayFromMillis(it.occurred_at), amount: it.amount }));
  }

  /** Hari pertama ada pengeluaran, null bila belum ada. */
  firstExpenseDay() {
    const first = this.transactions().filter((it) => it.type === 'EXPENSE').pop();
    return first ? dayFromMillis(first.occurred_at) : null;
  }

  /** Dihitung sekali untuk setiap versi data. */
  #once(key, compute) {
    if (this.#cachedVersion !== this.store.version) {
      this.#cache.clear();
      this.#cachedVersion = this.store.version;
    }
    if (!this.#cache.has(key)) this.#cache.set(key, compute());
    return this.#cache.get(key);
  }

  #active(table) {
    const household = this.session.householdId;
    return [...this.store.tables[table].values()].filter((row) => row.household_id === household && row.deleted_at === null);
  }

  /** Terbaru lebih dulu. */
  transactions() {
    return this.#once('transactions', () => {
      // Seperti JOIN di Android: transaksi yang dompetnya belum diterima belum ditampilkan.
      const rows = this.#active('transactions').filter((it) => this.store.tables.wallets.has(it.wallet_id));
      return rows.sort((a, b) => b.occurred_at - a.occurred_at || byText(b.id, a.id));
    });
  }

  wallets() {
    return this.#once('wallets', () => {
      const totals = new Map();
      const add = (id, amount) => totals.set(id, (totals.get(id) ?? 0) + amount);
      for (const it of this.#active('transactions')) {
        add(it.wallet_id, it.type === 'INCOME' ? it.amount : -it.amount);
        if (it.to_wallet_id) add(it.to_wallet_id, it.amount);
      }
      return this.#active('wallets')
        .sort((a, b) => a.created_at - b.created_at || byText(a.id, b.id))
        .map((wallet) => ({ ...wallet, balance: wallet.initial_balance + (totals.get(wallet.id) ?? 0) }));
    });
  }

  /** Kartu kredit beserta tagihannya, yang paling dekat jatuh temponya lebih dulu. */
  cards(today = dayFromMillis(this.now())) {
    const since = startMillis(today - 90);
    return this.wallets().filter(isCard).map((wallet) => cardStatus(wallet,
      this.transactions().filter((it) => it.to_wallet_id === wallet.id && it.occurred_at >= since).map((it) => dayFromMillis(it.occurred_at)), today))
      .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity));
  }

  /** Dompet yang terakhir dipakai membayar kartu [cardId], atau kartu mana pun. */
  usualPayerId(cardId = null) {
    const cards = new Set(this.wallets().filter(isCard).map((it) => it.id));
    const payments = this.transactions().filter((it) => cards.has(it.to_wallet_id) && !cards.has(it.wallet_id));
    return (payments.find((it) => it.to_wallet_id === cardId) ?? payments[0])?.wallet_id ?? null;
  }

  /** Bunga, denda, dan biaya kartu di [period], terbesar lebih dulu. */
  cardFees(period) {
    const cards = new Set(this.wallets().filter(isCard).map((it) => it.id));
    if (!cards.size) return [];
    return this.between(period.start, period.until)
      .filter((it) => it.type === 'EXPENSE' && cards.has(it.wallet_id) && !it.installment_id && isCardFee(it.note)).sort((a, b) => b.amount - a.amount);
  }

  categories(type) {
    const all = this.#once('categories', () => this.#active('categories').sort((a, b) => a.sort_order - b.sort_order));
    return type ? all.filter((it) => it.type === type) : all;
  }

  installments() {
    return this.#once('installments', () =>
      this.#active('installments').sort((a, b) => a.day_of_month - b.day_of_month || a.created_at - b.created_at));
  }

  bills() {
    return this.#once('bills', () => this.#active('bills').sort((a, b) => a.day_of_month - b.day_of_month || a.created_at - b.created_at));
  }

  /** Pengeluaran yang mungkin pembayaran tagihan, sejak tiga bulan lalu; terbaru lebih dulu. */
  billPayments(today = dayFromMillis(this.now())) {
    return this.#once(`pembayaran ${today}`, () => {
      const since = startMillis(dayInMonth(monthOf(today) - 3, 1));
      const bills = new Set(this.bills().map((it) => it.id));
      const categories = new Set(this.bills().map((it) => it.category_id));
      return this.transactions().filter((it) => it.type === 'EXPENSE' && it.occurred_at >= since
        && (it.installment_id ? bills.has(it.installment_id) : categories.has(it.category_id)));
    });
  }

  /** Pemasukan dan pengeluaran [count] periode terakhir yang sudah selesai sebelum [current]. */
  periodTotals(current, count) {
    return Array.from({ length: count }, (_, index) => current.plus(-1 - index)).map(({ start, until }) => {
      const total = { income: 0, expense: 0 };
      for (const it of this.between(start, until)) {
        if (it.type === 'INCOME') total.income += it.amount;
        else if (it.type === 'EXPENSE') total.expense += it.amount;
      }
      return total;
    });
  }

  transaction(id) {
    const row = this.store.tables.transactions.get(id);
    return row && row.deleted_at === null ? row : null;
  }

  walletName(id) { return this.store.tables.wallets.get(id)?.name ?? ''; }
  categoryName(id) { return this.store.tables.categories.get(id)?.name ?? null; }
  /** Yang mencatat; hanya disebut bila anggota keluarganya lebih dari satu. */
  memberName(id) { return this.members.length > 1 ? this.members.find((it) => it.id === id)?.name ?? null : null; }

  /** Semua barang yang pernah dibeli, terbaru lebih dulu. */
  purchases() { return this.#once('purchases', () => purchasesOf(this.transactions())); }

  products() { return this.#once('products', () => analyse(this.purchases(), dayFromMillis(this.now()))); }

  /** Menambahkan daftar barang ke transaksi yang sudah tercatat. */
  attachBasket(id, basket) {
    return this.store.write(({ put }) => {
      const row = this.transaction(id);
      if (row) put('transactions', { ...row, basket, updated_at: this.#stamp(row), pending: true });
    });
  }

  /** Mengganti nama barang di semua catatan. Nama yang sudah ada berarti digabungkan. */
  renameProduct(from, to) {
    return this.store.write(({ put }) => {
      for (const row of this.transactions()) {
        const basket = row.basket && renamed(row.basket, from, to);
        if (basket) put('transactions', { ...row, basket, updated_at: this.#stamp(row), pending: true });
      }
    });
  }

  startOf(day) { return startMillis(day); }

  /** Dompet yang terakhir dipakai, atau yang pertama. */
  usualWalletId() {
    const wallets = this.wallets().map((it) => it.id);
    const last = this.lastUsedWalletId();
    return wallets.includes(last) ? last : wallets[0] ?? null;
  }

  between(from, until) {
    const start = startMillis(from);
    const end = startMillis(until);
    return this.transactions().filter((it) => it.occurred_at >= start && it.occurred_at < end);
  }

  /** Transfer antar dompet bukan pemasukan maupun pengeluaran, jadi tidak ikut dihitung. */
  categoryTotals(period) {
    const totals = new Map();
    for (const it of this.between(period.start, period.until)) {
      if (it.type === 'TRANSFER') continue;
      const key = `${it.type}|${it.category_id}`;
      const row = totals.get(key) ?? { type: it.type, categoryId: it.category_id, name: this.categoryName(it.category_id), total: 0, count: 0 };
      row.total += it.amount;
      row.count++;
      totals.set(key, row);
    }
    return [...totals.values()].sort((a, b) => b.total - a.total);
  }

  /** Pengeluaran per hari; hari pertama periode bernomor 1. */
  dailySpending(period) {
    const days = new Map();
    for (const it of this.between(period.start, period.until)) {
      if (it.type !== 'EXPENSE') continue;
      const number = period.numberOf(dayFromMillis(it.occurred_at));
      days.set(number, (days.get(number) ?? 0) + it.amount);
    }
    return days;
  }

  spendingHistory(last, count) {
    return Array.from({ length: count }, (_, index) => last.plus(index - count + 1)).map((period) => ({
      period, total: this.between(period.start, period.until).reduce((sum, it) => (it.type === 'EXPENSE' ? sum + it.amount : sum), 0),
    }));
  }

  /** Gaji yang tercatat dari tiga periode terakhir sampai periode berikutnya. */
  salaries(period) {
    return [-3, -2, -1, 0, 1].flatMap((offset) => {
      const { start, until } = period.plus(offset);
      return this.between(start, until).filter((it) => it.type === 'INCOME' && this.categoryName(it.category_id) === 'Gaji')
        .map(({ amount, note }) => ({ offset, amount, note }));
    });
  }

  lastUsedWalletId() {
    return this.transactions().find((it) => it.created_by === this.session.memberId && !it.installment_id)?.wallet_id ?? null;
  }

  /** Kebiasaan enam bulan terakhir, yang paling sering lebih dulu; isinya dari catatan terbaru. */
  habits() {
    return this.#once('habits', () => {
      const since = this.now() - HABIT_WINDOW;
      const found = new Map();
      for (const it of this.transactions()) {
        if (it.occurred_at < since) break;
        if (it.type === 'TRANSFER' || !it.note || it.installment_id) continue;
        const key = it.note.toLowerCase();
        const habit = found.get(key);
        if (habit) habit.uses++;
        else found.set(key, { note: it.note, type: it.type, amount: it.amount, walletId: it.wallet_id, categoryId: it.category_id, uses: 1, last: it.occurred_at });
      }
      return [...found.values()].sort((a, b) => b.uses - a.uses || b.last - a.last);
    });
  }

  /** updated_at baris yang sama harus selalu naik, karena yang terbesar yang menang saat sinkronisasi. */
  #stamp(existing) { return Math.max(this.now(), (existing?.updated_at ?? 0) + 1); }

  save(draft) { return this.saveAll([draft]).then(([id]) => id); }

  /** Semuanya tersimpan, atau tidak satu pun. */
  saveAll(drafts) {
    for (const draft of drafts) {
      if (!(Number.isInteger(draft.amount) && draft.amount >= 1 && draft.amount <= MAX_AMOUNT)) throw new Error('Nominal tidak valid');
      if (draft.type === 'TRANSFER' && (!draft.toWalletId || draft.toWalletId === draft.walletId)) throw new Error('Transfer butuh dua dompet berbeda');
    }
    return this.store.write(({ put }) => drafts.map((draft) => {
      const isTransfer = draft.type === 'TRANSFER';
      // Pembayaran tagihan punya nomor tetap per bulan, jadi dua orang yang membayar bersamaan tidak tercatat dobel.
      const { bill } = draft;
      const id = bill ? paymentId(bill, bill.month) : draft.id;
      const existing = bill ? this.store.tables.transactions.get(id) : id ? this.transaction(id) : null;
      const row = {
        id: existing?.id ?? (bill ? id : newId()),
        household_id: this.session.householdId,
        created_by: existing?.created_by ?? this.session.memberId,
        type: draft.type,
        amount: draft.amount,
        wallet_id: draft.walletId,
        to_wallet_id: isTransfer ? draft.toWalletId : null,
        category_id: isTransfer ? null : draft.categoryId ?? null,
        note: draft.note.trim(),
        occurred_at: draft.occurredAt,
        created_at: existing?.created_at ?? this.now(),
        updated_at: this.#stamp(existing),
        deleted_at: null,
        installment_id: bill?.id ?? existing?.installment_id ?? null,
        basket: draft.basket ?? existing?.basket ?? null,
        pending: true,
      };
      put('transactions', row);
      return row.id;
    }));
  }

  deleteAll(ids) {
    return this.store.write(({ put }) => ids.forEach((id) => {
      const row = this.store.tables.transactions.get(id);
      if (row) put('transactions', { ...row, deleted_at: this.now(), updated_at: this.#stamp(row), pending: true });
    }));
  }

  setDeleted(table, id, deleted) {
    return this.store.write(({ put }) => {
      const row = this.store.tables[table].get(id);
      if (row) put(table, { ...row, deleted_at: deleted ? this.now() : null, updated_at: this.#stamp(row), pending: true });
    });
  }

  saveWallet({ id, name, kind, initialBalance, isSavings, dueDay }) {
    if (!name.trim()) throw new Error('Nama dompet kosong');
    return this.store.write(({ put }) => {
      const existing = id ? this.store.tables.wallets.get(id) : null;
      const at = this.now();
      put('wallets', {
        id: newId(), household_id: this.session.householdId, owner_id: this.session.memberId, created_at: at, deleted_at: null,
        ...existing, name: name.trim(), kind, initial_balance: initialBalance, is_savings: isSavings ?? existing?.is_savings ?? false,
        due_day: dueDay ?? existing?.due_day ?? 0, updated_at: this.#stamp(existing), pending: true,
      });
    });
  }

  /** false bila dompet masih punya transaksi, cicilan, atau tagihan. */
  async deleteWallet(id) {
    const used = [...this.store.tables.transactions.values()].some((it) => it.deleted_at === null && (it.wallet_id === id || it.to_wallet_id === id))
      || ['installments', 'bills'].some((table) => [...this.store.tables[table].values()].some((it) => it.deleted_at === null && it.wallet_id === id));
    if (!used) await this.setDeleted('wallets', id, true);
    return !used;
  }

  /** Terpisah dari Tagihan, yang tidak termasuk utang. */
  #debtCategory(put) {
    const { householdId } = this.session;
    const categories = this.categories('EXPENSE');
    const existing = categories.find((it) => it.name === DEBT_CATEGORY);
    if (existing) return existing.id;
    // Isian cepat "cicilan motor" sekarang masuk ke sini, bukan lagi ke Tagihan.
    const bills = categories.find((it) => it.name === 'Tagihan');
    if (bills) {
      const keywords = bills.keywords.split(',').filter((it) => it !== 'cicilan').join(',');
      put('categories', { ...bills, keywords, updated_at: this.#stamp(bills), pending: true });
    }
    // Sama di semua HP, supaya tidak ganda bila dua orang mengisi cicilan pertama bersamaan.
    const id = nameId(`${householdId}:${DEBT_CATEGORY}`);
    put('categories', {
      id, household_id: householdId, name: DEBT_CATEGORY, type: 'EXPENSE', keywords: 'cicilan,angsuran,kredit,kpr,paylater',
      sort_order: bills?.sort_order ?? 0, updated_at: this.now(), deleted_at: null, pending: true,
    });
    return id;
  }

  /** Data dari versi lama: cicilan dan catatannya keluar dari Tagihan. Aman dipanggil berulang kali. */
  #splitDebt() {
    return this.store.write(({ put }) => {
      const debt = this.#debtCategory(put);
      const bills = this.categories('EXPENSE').find((it) => it.name === 'Tagihan')?.id;
      if (!bills) return;
      const move = (table, row) => put(table, { ...row, category_id: debt, updated_at: this.#stamp(row), pending: true });
      const items = this.installments();
      const ids = new Set(items.map((it) => it.id));
      for (const it of items) if (it.category_id === bills) move('installments', it);
      for (const it of this.store.tables.transactions.values()) {
        if (it.category_id !== bills || it.deleted_at !== null) continue;
        if (it.installment_id ? ids.has(it.installment_id) : it.updated_at < DEBT_SPLIT_AT && DEBT_NOTE.test(it.note)) move('transactions', it);
      }
    });
  }

  /** Perubahan hanya berlaku untuk bulan yang belum tercatat. */
  async saveInstallment(draft) {
    if (!draft.name.trim() || !(draft.amount >= 1 && draft.amount <= MAX_AMOUNT) || draft.lastMonth < draft.firstMonth) {
      throw new Error('Cicilan tidak valid');
    }
    await this.store.write(({ put }) => {
      const existing = draft.id ? this.store.tables.installments.get(draft.id) : null;
      put('installments', {
        id: existing?.id ?? newId(),
        household_id: this.session.householdId,
        created_by: existing?.created_by ?? this.session.memberId,
        name: draft.name.trim(),
        amount: draft.amount,
        wallet_id: draft.walletId,
        category_id: this.#debtCategory(put),
        day_of_month: draft.dayOfMonth,
        first_month: draft.firstMonth,
        last_month: draft.lastMonth,
        kind: draft.kind ?? existing?.kind ?? null,
        created_at: existing?.created_at ?? this.now(),
        updated_at: this.#stamp(existing),
        deleted_at: null,
        pending: true,
      });
    });
    await this.recordDueInstallments();
  }

  /**
   * Pengeluaran yang di catatannya ada nomor cicilan, terbaru lebih dulu, satu rencana untuk setiap cicilan.
   * [ids] membatasi ke transaksi tertentu.
   */
  installmentPlans(ids = null) {
    const used = new Set();
    const plans = [];
    for (const it of this.transactions()) {
      if (used.has(it.id) || (ids && !ids.includes(it.id)) || it.type !== 'EXPENSE' || it.installment_id) continue;
      const found = installmentNumber(it.note);
      if (!found) continue;
      const day = dayFromMillis(it.occurred_at);
      const plan = { from: it.id, ...found, name: found.name.slice(0, 60), amount: it.amount, walletId: it.wallet_id, dayOfMonth: parts(day).date, lastMonth: monthOf(day) + found.total - found.number, kind: 'CONSUMER' };
      for (const row of this.installmentSeries(plan, used).values()) used.add(row.id);
      plans.push(plan);
    }
    return plans;
  }

  /** Catatan bulan-bulan lain dari cicilan yang sama ikut dipindahkan, satu untuk setiap bulan: Map bulan ke transaksi. */
  installmentSeries({ from, lastMonth }, used = new Set()) {
    const source = this.transaction(from);
    if (!source) return new Map();
    const nameOf = (it) => (installmentNumber(it.note)?.name ?? it.note).trim().toLowerCase();
    const month = (it) => monthOf(dayFromMillis(it.occurred_at));
    const found = new Map([[month(source), source]]);
    for (const it of this.transactions()) {
      if (it.type !== 'EXPENSE' || it.installment_id || used.has(it.id) || it.amount !== source.amount || it.wallet_id !== source.wallet_id) continue;
      if (found.has(month(it)) || month(it) > lastMonth || !nameOf(source) || nameOf(it) !== nameOf(source)) continue;
      const number = installmentNumber(it.note);
      if (!number || month(it) + number.total - number.number === lastMonth) found.set(month(it), it);
    }
    return found;
  }

  /**
   * Memindahkan pengeluaran menjadi cicilan. [plans] dari installmentPlans atau dari formulir. Catatannya diganti dengan
   * yang bernomor tetap per bulan, jadi saldo tidak berubah dan bulan itu tidak tercatat dua kali.
   * Hasilnya untuk undoInstallments.
   */
  async moveToInstallments(plans) {
    const done = { installments: [], made: [], removed: [] };
    await this.store.write(({ put }) => {
      const category = this.#debtCategory(put);
      const { transactions } = this.store.tables;
      const known = [...this.installments()];
      const isTaken = (id) => done.made.includes(id) || transactions.get(id)?.deleted_at === null;
      for (const plan of plans) {
        const source = this.transaction(plan.from);
        if (!source || source.installment_id || done.removed.includes(source.id)) continue;
        const rows = this.installmentSeries(plan, new Set(done.removed));
        const idIn = (item, month) => nameId(`${item.id}:${month}`);
        const last = Math.max(...rows.keys());
        // Bulan sebelum yang terakhir dicatat tidak diisi sendiri, supaya saldo tidak berkurang tiba-tiba.
        let first = last;
        while (rows.has(first - 1)) first--;
        let item = known.find((it) => it.amount === plan.amount && it.last_month === plan.lastMonth && it.name.toLowerCase() === plan.name.trim().toLowerCase()
          && ![...rows.keys()].some((month) => isTaken(idIn(it, month))));
        if (!item) {
          item = {
            id: newId(), household_id: this.session.householdId, created_by: this.session.memberId, name: plan.name.trim(), amount: plan.amount,
            wallet_id: plan.walletId, category_id: category, day_of_month: plan.dayOfMonth, first_month: first, last_month: Math.max(plan.lastMonth, last),
            kind: plan.kind ?? null, created_at: this.now(), updated_at: this.now(), deleted_at: null, pending: true,
          };
          put('installments', item);
          known.push(item);
          done.installments.push(item.id);
        }
        for (const [month, row] of rows) {
          const id = idIn(item, month);
          put('transactions', { ...row, id, note: item.name, category_id: category, installment_id: item.id, updated_at: this.#stamp(transactions.get(id)), pending: true });
          put('transactions', { ...row, deleted_at: this.now(), updated_at: this.#stamp(row), pending: true });
          done.made.push(id);
          done.removed.push(row.id);
        }
      }
    });
    await this.recordDueInstallments();
    return done;
  }

  /** Mengembalikan semuanya menjadi pengeluaran, termasuk bulan yang ikut tercatat sendiri. */
  undoInstallments({ installments, made, removed }) {
    return this.store.write(({ put }) => {
      const at = this.now();
      const mark = (table, row, deleted_at) => put(table, { ...row, deleted_at, updated_at: this.#stamp(row), pending: true });
      for (const id of installments) mark('installments', this.store.tables.installments.get(id), at);
      for (const it of [...this.store.tables.transactions.values()]) {
        if (removed.includes(it.id)) mark('transactions', it, null);
        else if (it.deleted_at === null && (made.includes(it.id) || installments.includes(it.installment_id))) mark('transactions', it, at);
      }
    });
  }

  /**
   * [draft] {id, name, amount, isFixed, walletId, dayOfMonth, firstMonth}. Bila [from] terisi, tagihan ini menggantikan
   * cicilan itu, dan yang sudah tercatat dari sana ikut pindah ke kategori Tagihan.
   */
  async saveBill(draft, from = null) {
    if (!draft.name.trim() || !(draft.amount >= (draft.isFixed ? 1 : 0) && draft.amount <= MAX_AMOUNT)) throw new Error('Tagihan tidak valid');
    await this.store.write(({ put }) => {
      const existing = draft.id ? this.store.tables.bills.get(draft.id) : null;
      const category = existing?.category_id ?? this.categories('EXPENSE').find((it) => it.name === 'Tagihan')?.id ?? null;
      put('bills', {
        id: existing?.id ?? newId(),
        household_id: this.session.householdId,
        created_by: existing?.created_by ?? this.session.memberId,
        name: draft.name.trim(),
        amount: draft.amount,
        is_fixed: draft.isFixed,
        wallet_id: draft.walletId,
        category_id: category,
        day_of_month: draft.dayOfMonth,
        first_month: draft.firstMonth,
        created_at: existing?.created_at ?? this.now(),
        updated_at: this.#stamp(existing),
        deleted_at: null,
        pending: true,
      });
      const old = from && this.store.tables.installments.get(from);
      if (!old) return;
      put('installments', { ...old, deleted_at: this.now(), updated_at: this.#stamp(old), pending: true });
      for (const it of this.store.tables.transactions.values()) {
        if (it.installment_id === from && it.category_id === old.category_id) {
          put('transactions', { ...it, category_id: category, updated_at: this.#stamp(it), pending: true });
        }
      }
    });
    await this.recordDueInstallments();
  }

  /**
   * Mencatat semua cicilan dan tagihan tetap yang sudah jatuh tempo, termasuk bulan-bulan saat aplikasi tidak dibuka.
   * Aman dipanggil berulang kali. Hasilnya jumlah transaksi baru.
   */
  async recordDueInstallments() {
    await this.#splitDebt();
    return this.store.write(({ put }) => {
      const today = dayFromMillis(this.now());
      let recorded = 0;
      const payments = this.billPayments(today);
      const fixed = this.bills().filter((it) => it.is_fixed).map((it) => ({ ...it, last_month: Infinity }));
      for (const item of [...this.installments(), ...fixed]) {
        for (let month = item.first_month; month <= Math.min(item.last_month, monthOf(today)); month++) {
          const due = dueIn(item, month);
          const id = nameId(`${item.id}:${month}`);
          // Yang sudah ada dilewati, termasuk yang sudah dihapus pengguna.
          if (due > today || this.store.tables.transactions.has(id)) continue;
          if (item.last_month === Infinity && billPayment(item, month, payments)) continue;
          put('transactions', {
            id, household_id: item.household_id, created_by: item.created_by, type: 'EXPENSE', amount: item.amount,
            wallet_id: item.wallet_id, to_wallet_id: null, category_id: item.category_id, note: item.name,
            occurred_at: startMillis(due), created_at: this.now(),
            // Bukan waktu sekarang: perubahan orang dari HP lain harus menang atas pencatatan otomatis.
            updated_at: startMillis(due),
            deleted_at: null, installment_id: item.id, pending: true,
          });
          recorded++;
        }
      }
      return recorded;
    });
  }
}
