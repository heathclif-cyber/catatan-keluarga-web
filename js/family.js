// Grup keluarga dan sinkronisasinya, sama dengan FamilyRepository.kt.
// Untuk baris yang sama, updated_at terbesar yang menang, di server maupun di HP.
import { NO_BUDGET } from './budget.js';
import { knownNames } from './prices.js';
import { FamilyError, OfflineError, ServerError, SignedOutError } from './client.js';
import { toIso, today } from './dates.js';
import { newId } from './ids.js';
import { NO_INCOME } from './ledger.js';
import { TABLES } from './store.js';

const BATCH = 500;
/** Naik bila ada jenis data baru, supaya yang dulu terlewat oleh versi lama diambil ulang dari server. */
const FORMAT = 3;

const STATUS_MESSAGES = {
  already_member: 'Akun ini sudah punya keluarga. Tekan Sinkronkan untuk memuatnya.',
  server_full: 'Server ini sudah punya keluarga. Minta kode undangan ke pemiliknya.',
  household_full: 'Anggota keluarga ini sudah penuh.',
  too_many_attempts: 'Terlalu banyak percobaan. Coba lagi satu jam lagi.',
};

export class Family {
  #queue = Promise.resolve();
  #listeners = new Set();
  /** Server yang belum diperbarui belum bisa menerima tagihan; barisnya menunggu di HP. */
  #takesBills = false;
  #format = 0;
  status = { running: false, lastSuccess: null, problem: null };

  constructor(store, ledger, client, now = Date.now) {
    this.store = store;
    this.ledger = ledger;
    this.client = client;
    this.now = now;
  }

  onStatus(listener) { this.#listeners.add(listener); }
  #setStatus(status) {
    this.status = status;
    this.#listeners.forEach((listener) => listener());
  }

  get account() { return this.client.account; }

  /** [files] {images} atau {pdf} dari prepareFiles. Hasilnya {items, balanced}; lihat resolveItems. */
  async readReceipt({ images, pdf }) {
    if (!this.account || !this.ledger.session.shared) throw new FamilyError('Foto struk memakai server keluarga. Masuk dulu lewat ikon Keluarga di Beranda.');
    const answer = await reporting(async () => {
      try {
        return await this.client.invoke('baca-struk', {
          // Satu gambar dikirim dengan nama lama, supaya tetap terbaca oleh server yang belum diperbarui.
          ...(pdf ? { pdf } : images.length === 1 ? { image: images[0] } : { images }), many: true,
          today: toIso(today()), wallets: this.ledger.wallets().map((it) => it.name),
          categories: this.ledger.categories('EXPENSE').map((it) => it.name), income_categories: this.ledger.categories('INCOME').map((it) => it.name),
          ...knownNames(this.ledger.purchases()),
        });
      } catch (error) {
        if (error instanceof ServerError && error.message === 'Foto tidak valid') throw new FamilyError('Server belum bisa membaca ini. Perbarui dulu fungsi baca-struk di Supabase.');
        throw error;
      }
    });
    if (answer?.status !== 'ok') {
      if (answer?.reason) throw new FamilyError(`Tidak ada transaksi yang terbaca. ${answer.reason}`);
      throw new FamilyError(RECEIPT_PROBLEMS[answer?.status] ?? RECEIPT_PROBLEMS.unreadable);
    }
    return answer.items ? { items: answer.items, balanced: answer.balanced } : { items: [answer], balanced: null };
  }

  pendingCount() {
    const household = this.ledger.session.householdId;
    const { incomePending, budgetPending } = this.ledger.session;
    let count = (incomePending ? 1 : 0) + (budgetPending ? 1 : 0);
    for (const table of TABLES) for (const row of this.store.tables[table].values()) if (row.pending && row.household_id === household) count++;
    return count;
  }

  /** Satu per satu, supaya dua sinkronisasi tidak berjalan bersamaan. */
  #locked(block) {
    const run = this.#queue.then(block);
    this.#queue = run.catch(() => {});
    return run;
  }

  async signIn(idToken, nonce) {
    const login = await reporting(() => this.client.exchange(idToken, nonce));
    const { shared, memberId } = this.ledger.session;
    if (shared && memberId !== login.account.id) {
      throw new FamilyError('HP ini terhubung ke keluarga lewat akun lain. Masuk dengan akun yang sama seperti sebelumnya.');
    }
    this.client.accept(login);
    await this.sync();
  }

  /** Catatan tetap ada di HP; hanya sinkronisasinya yang berhenti. */
  async signOut() {
    await this.client.signOut();
    this.#setStatus({ running: false, lastSuccess: null, problem: null });
  }

  async create(name) {
    await this.#locked(async () => {
      const account = this.#requireAccount();
      const household = await this.#ask('create_household', {
        p_id: this.ledger.session.householdId, p_name: name, p_member_name: account.name,
      });
      await this.#activate(household, account);
    });
    await this.sync();
  }

  async join(code) {
    await this.#locked(async () => {
      const account = this.#requireAccount();
      const household = await this.#ask('join_household', { p_code: code, p_member_name: account.name });
      await reporting(() => this.#adopt(household, account));
    });
    await this.sync();
  }

  #requireAccount() {
    if (!this.account) throw new FamilyError('Sesi berakhir. Masuk lagi dengan Google.');
    return this.account;
  }

  async #ask(name, args) {
    const answer = await reporting(() => this.client.call(name, args));
    if (answer.status === 'ok') return answer.household;
    throw new FamilyError(STATUS_MESSAGES[answer.status] ?? 'Kode salah atau sudah tidak berlaku. Minta kode baru.');
  }

  /** {code, expires_at} */
  invite() { return reporting(() => this.client.call('create_invite')); }

  async removeMember(id) {
    await reporting(() => this.client.call('remove_member', { p_user: id }));
    await this.sync();
  }

  /** Salinan semua catatan tetap ada di HP ini. */
  async leave() {
    // Yang belum terkirim diusahakan sampai dulu ke anggota lain.
    await this.sync();
    await this.#locked(async () => {
      await reporting(() => this.client.call('leave_household'));
      await this.#detach();
      this.#setStatus({ running: false, lastSuccess: null, problem: null });
    });
  }

  /** Tidak melempar error jaringan; hasilnya terlihat di [status]. */
  sync() {
    return this.#locked(async () => {
      const account = this.account;
      if (!account) return;
      this.#setStatus({ ...this.status, running: true });
      let problem = null;
      try {
        if (await this.#connect(account)) await this.#push();
      } catch (error) {
        if (error instanceof OfflineError) problem = 'OFFLINE';
        else if (error instanceof SignedOutError) problem = 'SIGNED_OUT';
        else if (error instanceof ServerError) problem = 'REJECTED';
        else {
          this.#setStatus({ ...this.status, running: false, problem: 'REJECTED' });
          throw error;
        }
      }
      this.#setStatus({ running: false, lastSuccess: problem ? this.status.lastSuccess : this.now(), problem });
    });
  }

  /** Menarik perubahan. false bila akun ini tidak punya keluarga. */
  async #connect(account) {
    const { session } = this.ledger;
    if (session.shared && await this.#pull(session)) return true;
    const household = await this.client.call('my_household');
    if (!household) {
      if (session.shared) await this.#detach();
      return false;
    }
    // Permintaan membuat keluarga bisa sampai ke server tanpa jawabannya sampai ke HP.
    if (household.id === session.householdId) await this.#activate(household, account);
    else await this.#adopt(household, account);
    return true;
  }

  async #fetch(household, since) {
    const page = await this.client.call('sync_pull', { p_household: household, p_since: since });
    if (page) {
      this.#takesBills = page.bills !== undefined;
      // Naik setiap kali server mengenal data baru.
      this.#format = Math.min(FORMAT, page.format ?? (this.#takesBills ? 1 : 0));
    }
    return page;
  }

  /** false bila bukan anggota lagi. */
  async #pull({ householdId, rev }) {
    for (let since = rev; ;) {
      const page = await this.#fetch(householdId, since);
      if (!page) return false;
      const isComplete = (this.ledger.session.format ?? 0) >= this.#format;
      if (!isComplete && since === rev && rev > 0) {
        rev = 0;
        since = 0;
        continue;
      }
      await this.store.write((write) => {
        this.#receive(write, page);
        const { session, members } = this.ledger;
        const next = { ...session, rev: page.rev, householdName: page.household.name, ...newerIncome(session, page.household), ...newerBudget(session, page.household) };
        if (!page.more) next.format = this.#format;
        const changed = JSON.stringify(next) !== JSON.stringify(session)
          || JSON.stringify(members) !== JSON.stringify(page.household.members);
        if (changed) write.setMeta({ session: next, members: page.household.members });
        if (!page.more) this.#reviveUsedWallets(write);
      });
      since = page.rev;
      if (!page.more) return true;
    }
  }

  #receive({ put }, page) {
    for (const table of TABLES) {
      for (const row of page[table] ?? []) {
        const own = this.store.tables[table].get(row.id);
        if (own?.pending && own.updated_at > row.updated_at) continue;
        const received = { ...row, household_id: page.household.id, pending: false };
        if (table === 'installments' && !received.kind) {
          received.kind = own?.kind ?? null;
          // Server baru saja diperbarui dan belum pernah menerima jenis utangnya, jadi dikirim ulang.
          if (received.kind && page.household.income_updated_at !== undefined) {
            received.updated_at++;
            received.pending = true;
          }
        }
        if (table === 'transactions' && !received.basket) {
          received.basket = own?.basket ?? null;
          if (received.basket && this.#format >= 2) {
            received.updated_at++;
            received.pending = true;
          }
        }
        if (table === 'wallets' && typeof received.is_savings !== 'boolean') {
          received.is_savings = own?.is_savings ?? false;
          if (received.is_savings && this.#takesBills) {
            received.updated_at++;
            received.pending = true;
          }
        }
        if (table === 'wallets' && typeof received.due_day !== 'number') {
          received.due_day = own?.due_day ?? 0;
          if (received.due_day && this.#format >= 3) {
            received.updated_at++;
            received.pending = true;
          }
        }
        put(table, received);
      }
    }
  }

  /** Dompet yang dihapus di satu HP selagi HP lain masih mencatat di dalamnya. */
  #reviveUsedWallets({ put }) {
    const { householdId } = this.ledger.session;
    const deleted = [...this.store.tables.wallets.values()].filter((it) => it.household_id === householdId && it.deleted_at !== null);
    if (!deleted.length) return;
    const used = this.#usedWallets((row) => row.deleted_at === null);
    for (const wallet of deleted) {
      if (used.has(wallet.id)) put('wallets', { ...wallet, deleted_at: null, updated_at: Math.max(this.now(), wallet.updated_at + 1), pending: true });
    }
  }

  #usedWallets(matches) {
    const used = new Set();
    for (const row of this.store.tables.transactions.values()) if (matches(row)) used.add(row.wallet_id).add(row.to_wallet_id);
    for (const table of ['installments', 'bills']) for (const row of this.store.tables[table].values()) if (matches(row)) used.add(row.wallet_id);
    return used;
  }

  async #push() {
    const { householdId } = this.ledger.session;
    for (;;) {
      const batch = Object.fromEntries(TABLES.map((table) => {
        const rows = [];
        if (table === 'bills' && !this.#takesBills) return [table, rows];
        for (const row of this.store.tables[table].values()) {
          if (row.pending && row.household_id === householdId && rows.push(row) === BATCH) break;
        }
        return [table, rows];
      }));
      const { income, incomeAt, incomePending, budgetPending } = this.ledger.session;
      const { budget } = this.ledger;
      if (!incomePending && !budgetPending && TABLES.every((table) => !batch[table].length)) return;
      const changes = Object.fromEntries(TABLES.map((table) => [table, batch[table].map(({ pending, household_id, ...row }) => row)]));
      if (incomePending) changes.income = { amount: income, updated_at: incomeAt };
      if (budgetPending) changes.budget = { amount: budget.amount, categories: budget.categories, updated_at: budget.at };
      await this.client.call('sync_push', { p_household: householdId, p_changes: changes });
      await this.store.write(({ put, setMeta }) => {
        const { session } = this.ledger;
        setMeta({ session: {
          ...session, incomePending: session.incomePending && session.incomeAt !== incomeAt, budgetPending: Boolean(session.budgetPending) && this.ledger.budget.at !== budget.at,
        } });
        for (const table of TABLES) {
          for (const sent of batch[table]) {
            // Yang diubah lagi selama pengiriman tetap ditandai belum terkirim.
            const now = this.store.tables[table].get(sent.id);
            if (now?.updated_at === sent.updated_at && now.household_id === householdId) put(table, { ...now, pending: false });
          }
        }
      });
    }
  }

  /** Keluarga baru yang isinya berasal dari HP ini. */
  #activate(household, account) {
    return this.store.write((write) => {
      this.#move(write, household.id, account.id);
      this.#enter(write, household, account, 0);
    });
  }

  /**
   * Masuk ke keluarga yang sudah ada. Semua isinya diambil dulu, baru catatan di HP ini
   * digabungkan sekaligus; kalau terputus di tengah jalan, bisa diulang dari awal.
   */
  async #adopt(household, account) {
    let since = 0;
    for (let more = true; more;) {
      const page = await this.#fetch(household.id, since);
      if (!page) throw new ServerError('Bukan anggota keluarga ini');
      await this.store.write((write) => this.#receive(write, page));
      since = page.rev;
      more = page.more;
    }
    await this.store.write((write) => {
      // Isi keluarga sebelumnya bukan milik keluarga yang baru, jadi tidak ikut dibawa.
      if (!this.ledger.session.shared) {
        this.#mergeInto(write, household.id, account);
        this.#move(write, household.id, account.id);
      }
      this.#enter(write, household, account, since);
    });
  }

  #mergeInto({ put, remove }, target, account) {
    const old = this.ledger.session.householdId;
    const rowsOf = (table, household) => [...this.store.tables[table].values()].filter((it) => it.household_id === household);
    const live = (table, household) => rowsOf(table, household).filter((it) => it.deleted_at === null);

    const categories = new Map(live('categories', target).map((it) => [`${it.type}|${it.name.toLowerCase()}`, it.id]));
    const replaced = new Map();
    for (const own of live('categories', old)) {
      const same = categories.get(`${own.type}|${own.name.toLowerCase()}`);
      if (!same) continue;
      replaced.set(own.id, same);
      remove('categories', own.id);
    }
    for (const table of ['transactions', 'installments', 'bills']) {
      for (const row of rowsOf(table, old)) {
        if (replaced.has(row.category_id)) put(table, { ...row, category_id: replaced.get(row.category_id) });
      }
    }

    const taken = new Set(live('wallets', target).map((it) => it.name.toLowerCase()));
    const used = this.#usedWallets(() => true);
    for (const own of live('wallets', old).sort((a, b) => a.created_at - b.created_at)) {
      let { name } = own;
      if (taken.has(name.toLowerCase())) {
        // Dompet bawaan yang belum pernah dipakai tidak perlu muncul dua kali.
        if (own.initial_balance === 0 && !used.has(own.id)) {
          remove('wallets', own.id);
          continue;
        }
        const base = `${own.name} ${account.name.split(' ')[0]}`;
        name = base;
        for (let number = 2; taken.has(name.toLowerCase()); number++) name = `${base} ${number}`;
        put('wallets', { ...own, name, updated_at: Math.max(this.now(), own.updated_at + 1) });
      }
      taken.add(name.toLowerCase());
    }
  }

  #move({ put }, target, member) {
    const { householdId, memberId } = this.ledger.session;
    const owner = { wallets: 'owner_id', installments: 'created_by', bills: 'created_by', transactions: 'created_by' };
    for (const table of TABLES) {
      for (const row of this.store.tables[table].values()) {
        if (row.household_id !== householdId) continue;
        const moved = { ...row, household_id: target, pending: true };
        if (owner[table] && row[owner[table]] === memberId) moved[owner[table]] = member;
        put(table, moved);
      }
    }
  }

  #enter({ setMeta }, household, account, rev) {
    setMeta({
      session: { householdId: household.id, memberId: account.id, shared: true, householdName: household.name, rev, ...incomeOnEntry(this.ledger.session, household), ...budgetOnEntry(this.ledger.session, household) },
      members: household.members,
      preferences: { ...this.ledger.preferences, setupDone: true },
    });
  }

  /** Menjadi catatan pribadi lagi, dengan identitas baru supaya tidak tercampur dengan keluarga lama. */
  #detach() {
    return this.store.write((write) => {
      const { memberId, income = 0, incomeAt = 0 } = this.ledger.session;
      const { budget } = this.ledger;
      const household = newId();
      this.#move(write, household, memberId);
      write.setMeta({ session: { householdId: household, memberId, shared: false, householdName: '', rev: 0, income, incomeAt, incomePending: false, budget, budgetPending: false }, members: [] });
    });
  }
}

/** Penghasilan yang terakhir diubah yang menang. Yang lebih baru di HP dikirim (lagi) ke server. */
function newerIncome({ income = 0, incomeAt = 0, incomePending = false }, household) {
  const at = household.income_updated_at;
  // Server yang belum mengenal penghasilan.
  if (at === undefined) return { income, incomeAt, incomePending };
  return at >= incomeAt ? { income: household.income, incomeAt: at, incomePending: false } : { income, incomeAt, incomePending: true };
}

function incomeOnEntry(session, household) {
  if (household.id === session.householdId) return newerIncome(session, household);
  // Angka yang sudah dipakai keluarga tidak diganti oleh angka pribadi anggota yang baru masuk.
  return newerIncome(session.shared || household.income_updated_at ? NO_INCOME : session, household);
}

/** Aturannya sama dengan penghasilan. */
function newerBudget({ budget = NO_BUDGET, budgetPending = false }, household) {
  const at = household.budget_updated_at;
  if (at === undefined) return { budget, budgetPending };
  return at >= budget.at ? { budget: { amount: household.budget, categories: household.budget_categories, at }, budgetPending: false } : { budget, budgetPending: true };
}

function budgetOnEntry(session, household) {
  if (household.id === session.householdId) return newerBudget(session, household);
  return newerBudget(session.shared || household.budget_updated_at ? {} : session, household);
}

const RECEIPT_PROBLEMS = {
  unreadable: 'Tidak terbaca. Pastikan total bayarnya kelihatan, lalu coba lagi.',
  bad_pdf: 'PDF-nya tidak bisa dibuka, biasanya karena dikunci password. Simpan ulang tanpa password, atau kirim tangkapan layarnya.',
  too_long: 'Isinya terlalu banyak untuk sekali baca. Pilih rentang tanggal yang lebih pendek.',
  limit: 'Jatah membaca struk bulan ini sudah habis.',
  busy: 'AI sedang sibuk. Coba lagi sebentar lagi.',
  not_ready: 'Foto struk belum siap di server. Periksa API key dan saldo AI-nya.',
};

/** Mengubah kegagalan teknis menjadi kalimat untuk pengguna. */
async function reporting(block) {
  try {
    return await block();
  } catch (error) {
    if (error instanceof OfflineError) throw new FamilyError('Tidak bisa menghubungi server. Periksa internet lalu coba lagi.');
    if (error instanceof SignedOutError) throw new FamilyError('Sesi berakhir. Masuk lagi dengan Google.');
    if (error instanceof ServerError) throw new FamilyError(`Server menolak permintaan: ${error.message}`);
    throw error;
  }
}
