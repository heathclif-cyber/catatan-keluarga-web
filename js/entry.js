// Isian layar catat, sama dengan EditorViewModel.kt.
import { billStatus } from './bill.js';
import { debtOf, isCard } from './card.js';
import { moveToDay, today } from './dates.js';
import { parse } from './parser.js';
import { rupiah } from './money.js';
import { resolveItems } from './receipt.js';

const NOTHING = { type: 'EXPENSE', amount: null, walletId: null, toWalletId: null, categoryId: null, note: '', daysAgo: 0 };

export class Entry {
  #last = null;

  /** [bill] {id, month} bila ini pembayaran tagihan, atau {card} bila ini pembayaran kartu kredit. */
  constructor(ledger, id = null, bill = null) {
    this.ledger = ledger;
    const row = id && ledger.transaction(id);
    if (row) {
      Object.assign(this, {
        id: row.id, type: row.type, digits: String(row.amount), walletId: row.wallet_id, toWalletId: row.to_wallet_id,
        categoryId: row.category_id, note: row.note, occurredAt: row.occurred_at, basket: row.basket ?? null,
      });
      return;
    }
    const wallets = ledger.wallets().map((it) => it.id);
    Object.assign(this, {
      id: null, type: 'EXPENSE', digits: '', walletId: ledger.usualWalletId(), toWalletId: null,
      categoryId: null, note: '', occurredAt: ledger.now(), basket: null,
    });
    const card = bill?.card && ledger.wallets().find((it) => it.id === bill.card);
    if (card) {
      const sources = ledger.wallets().filter((it) => !isCard(it));
      Object.assign(this, {
        type: 'TRANSFER', digits: debtOf(card) ? String(debtOf(card)) : '', toWalletId: card.id,
        walletId: (sources.find((it) => it.id === ledger.usualPayerId(card.id)) ?? sources.find((it) => it.kind === 'BANK') ?? sources[0])?.id ?? null,
      });
      return;
    }
    const item = bill && ledger.bills().find((it) => it.id === bill.id);
    if (!item) return;
    const { estimate } = billStatus(item, ledger.billPayments(today()), today());
    Object.assign(this, {
      bill, digits: estimate ? String(estimate) : '', note: item.name, categoryId: item.category_id,
      walletId: wallets.includes(item.wallet_id) ? item.wallet_id : this.walletId,
    });
  }

  get problem() {
    const isTransfer = this.type === 'TRANSFER';
    if (!Number(this.digits)) return 'Isi nominalnya dulu.';
    if (!this.walletId) return isTransfer ? 'Pilih dompet asal.' : 'Pilih dompet.';
    if (isTransfer && !this.toWalletId) return 'Pilih dompet tujuan.';
    if (isTransfer && this.toWalletId === this.walletId) return 'Dompet asal dan tujuan harus berbeda.';
    return null;
  }

  /** Kalimat siap pakai dari hal yang sering dicatat. */
  shortcuts() {
    return this.ledger.habits().filter((it) => it.uses >= 2).slice(0, 6)
      .map((it) => [it.note, rupiah(it.amount), this.ledger.walletName(it.walletId)].filter(Boolean).join(' '));
  }

  #read(text) {
    const categories = this.ledger.categories();
    const parsed = parse(text, this.ledger.wallets(), categories.map((it) => ({ ...it, keywords: it.keywords.split(',').filter(Boolean) })));
    if (parsed.type === 'TRANSFER') return parsed;
    // Kategori yang pernah dipilih untuk catatan yang sama mengalahkan kata kunci bawaan.
    const habit = this.ledger.habits().find((it) => it.note.toLowerCase() === parsed.note.toLowerCase());
    return habit && categories.some((it) => it.id === habit.categoryId) ? { ...parsed, type: habit.type, categoryId: habit.categoryId } : parsed;
  }

  /**
   * Untuk transaksi baru, catatan dibaca sebagai kalimat ("kopi 25rb gopay kemarin").
   * Hanya bagian yang berubah yang diterapkan, supaya pilihan manual tidak tertimpa.
   */
  setNote(text) {
    this.note = text.slice(0, 200);
    if (this.id || this.bill) return;
    const now = this.#read(this.note);
    const before = this.#last ?? NOTHING;
    this.#last = now;
    const changed = (key) => now[key] !== before[key];
    if (changed('type')) this.setType(now.type);
    if (changed('amount')) {
      // Nominal yang dihapus dari kalimat ikut hilang, kecuali sudah diubah lewat tombol angka.
      if (now.amount !== null) this.digits = String(now.amount);
      else if (this.digits === String(before.amount)) this.digits = '';
    }
    if (now.type === 'TRANSFER') {
      if (Object.keys(now).some(changed)) Object.assign(this, { walletId: now.walletId, toWalletId: now.toWalletId });
    } else if (now.walletId && changed('walletId')) {
      this.walletId = now.walletId;
    }
    if (changed('categoryId') && now.type === this.type) this.categoryId = now.categoryId;
    if (changed('daysAgo')) this.occurredAt = moveToDay(this.ledger.now(), today() - now.daysAgo);
  }

  /** Mengisi dari satu hasil baca. Kalau sama dengan yang sudah tercatat, isiannya dibiarkan kecuali [force]. */
  fill(item, force = false) {
    const [found] = resolveItems([item], this.ledger, { fallback: this.walletId });
    if (found.status === 'SAME' && !force) return found;
    this.#last = null;
    this.setDay(found.day);
    const { type, walletId, toWalletId, categoryId } = found;
    Object.assign(this, { type, walletId, toWalletId, categoryId, digits: String(item.amount), note: item.place, basket: found.basket });
    return found;
  }

  setItems(items) {
    const total = items.reduce((sum, it) => sum + it.total, 0);
    const before = this.basket?.items.reduce((sum, it) => sum + it.total, 0) ?? 0;
    // Nominal ikut terisi selama belum diubah sendiri.
    if (!this.id && (!this.digits || Number(this.digits) === before)) this.digits = total ? String(total) : '';
    this.basket = { store: '', complete: true, ...this.basket, items: items.slice(0, 100) };
  }

  setType(type) {
    // Kategori pengeluaran tidak berlaku untuk pemasukan, dan sebaliknya.
    if (this.type !== type) Object.assign(this, { type, categoryId: null, toWalletId: null });
  }

  setWallet(id) {
    this.walletId = id;
    if (this.toWalletId === id) this.toWalletId = null;
  }

  setDay(day) { this.occurredAt = moveToDay(this.occurredAt, day); }

  press(key) {
    const digits = key === 'hapus' ? this.digits.slice(0, -1) : (this.digits + key).replace(/^0+/, '');
    if (digits.length <= 12) this.digits = digits;
  }

  save() {
    // Nominal, dompet, dan tanggal tidak perlu tersimpan dua kali di dalam catatan.
    const read = this.id ? null : this.#last;
    const note = read && (read.amount === null || String(read.amount) === this.digits) ? read.note : this.note;
    return this.ledger.save({
      bill: this.bill, id: this.id, type: this.type, amount: Number(this.digits), walletId: this.walletId, toWalletId: this.toWalletId,
      categoryId: this.categoryId, note, occurredAt: this.occurredAt,
      basket: this.basket && { ...this.basket, store: this.basket.store || note.trim() },
    });
  }
}
