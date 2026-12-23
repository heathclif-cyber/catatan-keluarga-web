// Semua catatan ada di memori supaya layar langsung terisi, dan setiap perubahan langsung
// ditulis ke IndexedDB. Nama kolomnya sama dengan supabase/migrations, ditambah:
//   household_id  keluarga pemilik baris
//   pending       belum terkirim ke server

export const TABLES = ['wallets', 'categories', 'installments', 'bills', 'transactions'];

/** Penyimpanan di browser. Tes memakai [memoryDisk]. */
export async function openDisk(name = 'catatan-keluarga') {
  const open = () => new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 2);
    request.onupgradeneeded = () => {
      const { result } = request;
      for (const table of TABLES) if (!result.objectStoreNames.contains(table)) result.createObjectStore(table, { keyPath: 'id' });
      if (!result.objectStoreNames.contains('meta')) result.createObjectStore('meta');
    };
    request.onsuccess = () => {
      // Tab lain dengan versi baru tidak boleh menunggu tab ini.
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
  let database = await open();
  const all = [...TABLES, 'meta'];
  /** iOS kadang memutus database setelah aplikasi lama di latar belakang; sekali buka ulang sudah cukup. */
  const reopening = async (block) => {
    try {
      return await block();
    } catch {
      database = await open();
      return block();
    }
  };
  return {
    load: () => reopening(async () => {
      const transaction = database.transaction(all);
      const read = (request) => new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const [meta, ...rows] = await Promise.all([
        read(transaction.objectStore('meta').get('state')), ...TABLES.map((table) => read(transaction.objectStore(table).getAll())),
      ]);
      return { meta, tables: Object.fromEntries(TABLES.map((table, index) => [table, rows[index]])) };
    }),
    /** Semua atau tidak sama sekali. */
    write: ({ changes, meta }) => reopening(() =>
      new Promise((resolve, reject) => {
        const transaction = database.transaction(all, 'readwrite');
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
        for (const [table, id, row] of changes) {
          if (row) transaction.objectStore(table).put(row);
          else transaction.objectStore(table).delete(id);
        }
        if (meta) transaction.objectStore('meta').put(meta, 'state');
      })),
  };
}

export function memoryDisk() {
  const tables = Object.fromEntries(TABLES.map((table) => [table, new Map()]));
  let saved;
  return {
    async load() {
      return structuredClone({ meta: saved, tables: Object.fromEntries(TABLES.map((it) => [it, [...tables[it].values()]])) });
    },
    async write({ changes, meta }) {
      for (const [table, id, row] of changes) row ? tables[table].set(id, structuredClone(row)) : tables[table].delete(id);
      if (meta) saved = structuredClone(meta);
    },
  };
}

export class Store {
  #disk;
  #writes = Promise.resolve();
  #listeners = new Set();

  constructor(disk) {
    this.#disk = disk;
  }

  async load() {
    const { meta, tables } = await this.#disk.load();
    this.tables = Object.fromEntries(TABLES.map((table) => [table, new Map(tables[table].map((row) => [row.id, row]))]));
    /** {session, members, preferences} */
    this.meta = meta ?? null;
    this.version = (this.version ?? 0) + 1;
    return this;
  }

  onChange(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * [block] berjalan tanpa jeda, jadi tidak ada perubahan lain yang menyela di tengahnya.
   * Bila gagal, semua perubahannya dibatalkan. Selesai setelah tersimpan di HP.
   */
  async write(block) {
    const before = new Map();
    const oldMeta = this.meta;
    const remember = (table, id) => {
      const key = `${table}|${id}`;
      if (!before.has(key)) before.set(key, [table, id, this.tables[table].get(id)]);
    };
    const put = (table, row) => {
      remember(table, row.id);
      this.tables[table].set(row.id, row);
    };
    const remove = (table, id) => {
      remember(table, id);
      this.tables[table].delete(id);
    };
    let result;
    try {
      result = block({ put, remove, setMeta: (change) => { this.meta = { ...this.meta, ...change }; } });
    } catch (error) {
      for (const [table, id, row] of before.values()) row ? this.tables[table].set(id, row) : this.tables[table].delete(id);
      this.meta = oldMeta;
      throw error;
    }
    if (!before.size && this.meta === oldMeta) return result;
    this.version++;
    const batch = {
      changes: [...before.values()].map(([table, id]) => [table, id, this.tables[table].get(id)]),
      meta: this.meta === oldMeta ? null : this.meta,
    };
    this.#listeners.forEach((listener) => listener());
    const saving = this.#writes.then(() => this.#disk.write(batch));
    this.#writes = saving.catch(() => {});
    await saving;
    return result;
  }
}
