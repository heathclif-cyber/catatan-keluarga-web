// Login dan panggilan ke server, sama dengan ServerClient.kt.
import { randomHex, sha256 } from './ids.js';

/** Tidak sampai ke server, atau server sedang sibuk; layak dicoba lagi. */
export class OfflineError extends Error {}
/** Perlu masuk lagi dengan Google. */
export class SignedOutError extends Error {}
export class ServerError extends Error {}
/** Pesan yang bisa langsung ditampilkan ke pengguna. */
export class FamilyError extends Error {}

const LOGIN = 'catatan-login';
const ASKING = 'catatan-login-google';

export class Client {
  #config;
  #storage;
  #session;
  #refreshing = null;

  constructor(config, storage, now = Date.now) {
    this.#config = config;
    this.#storage = storage;
    this.now = now;
    this.#session = JSON.parse(storage.getItem(LOGIN) ?? 'null');
  }

  /** {id, name}, atau null bila belum masuk. */
  get account() { return this.#session?.account ?? null; }

  /** Alamat halaman login Google. Jawabannya kembali ke [redirect] di belakang tanda #. */
  async googleUrl(redirect) {
    // Google menerima hash-nya, server menerima aslinya, jadi token curian tidak bisa dipakai ulang.
    const asking = { nonce: randomHex(32), state: randomHex(16), at: this.now() };
    this.#storage.setItem(ASKING, JSON.stringify(asking));
    const query = new URLSearchParams({
      client_id: this.#config.googleClientId, redirect_uri: redirect, response_type: 'id_token',
      scope: 'openid email profile', nonce: await sha256(asking.nonce), state: asking.state, prompt: 'select_account',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
  }

  /** Membaca jawaban Google dari [hash]; null bila alamatnya bukan jawaban Google. */
  readGoogleAnswer(hash) {
    const answer = new URLSearchParams(hash.replace(/^#/, ''));
    if (!answer.has('id_token') && !answer.has('error')) return null;
    const asking = JSON.parse(this.#storage.getItem(ASKING) ?? 'null');
    this.#storage.removeItem(ASKING);
    if (!asking || asking.state !== answer.get('state') || this.now() - asking.at > 15 * 60_000) {
      return { error: 'Login tidak selesai. Tekan Masuk dengan Google sekali lagi.' };
    }
    const error = answer.get('error');
    if (error) return { error: error === 'access_denied' ? 'Belum jadi masuk, atau akun ini belum didaftarkan sebagai penguji.' : `Login Google gagal: ${error}` };
    return { idToken: answer.get('id_token'), nonce: asking.nonce };
  }

  /** Login yang sudah diterima server tetapi belum dipakai; lanjutkan dengan [accept]. */
  async exchange(idToken, nonce) {
    const answer = await this.#post('/auth/v1/token?grant_type=id_token', { provider: 'google', id_token: idToken, nonce });
    if (answer.status !== 200) throw answer.failure();
    return this.#parse(answer.json(), null);
  }

  accept(login) { this.#change(login); }

  async signOut() {
    const access = this.#session?.access;
    this.#change(null);
    // Kalau sedang tanpa internet, sesi di HP ini tetap sudah terhapus.
    if (access) await this.#post('/auth/v1/logout?scope=local', {}, access).catch(() => {});
  }

  call(name, args = {}) { return this.#ask(`/rest/v1/rpc/${name}`, args); }

  /** Edge Function; AI bisa butuh waktu lebih lama daripada panggilan biasa. */
  invoke(name, args) { return this.#ask(`/functions/v1/${name}`, args, 145_000); }

  async #ask(path, args, patience) {
    let token = await this.#token(null);
    let answer = await this.#post(path, args, token, patience);
    if (answer.status === 401) {
      token = await this.#token(token);
      answer = await this.#post(path, args, token, patience);
    }
    if (answer.status < 200 || answer.status > 299) throw answer.failure();
    return answer.body.trim() ? answer.json() : null;
  }

  async #token(rejected) {
    if (!this.#session) throw new SignedOutError();
    if (this.#session.access !== rejected && this.#session.expiresAt - 60_000 > this.now()) return this.#session.access;
    // Refresh token hanya berlaku sekali, jadi permintaan yang bersamaan menunggu hasil yang sama.
    this.#refreshing ??= this.#refresh().finally(() => { this.#refreshing = null; });
    return this.#refreshing;
  }

  async #refresh() {
    const current = this.#session;
    const answer = await this.#post('/auth/v1/token?grant_type=refresh_token', { refresh_token: current.refresh });
    // Sudah keluar atau berganti akun selagi menunggu.
    if (this.#session !== current) throw new SignedOutError();
    // 429 dan 5xx hanya gangguan sementara, jadi sesinya jangan dibuang.
    if ([400, 401, 403].includes(answer.status)) {
      this.#change(null);
      throw new SignedOutError();
    }
    if (answer.status !== 200) throw answer.failure();
    this.#change(this.#parse(answer.json(), current.account));
    return this.#session.access;
  }

  #change(session) {
    this.#session = session;
    if (session) this.#storage.setItem(LOGIN, JSON.stringify(session));
    else this.#storage.removeItem(LOGIN);
  }

  #parse(json, known) {
    const profile = json.user?.user_metadata;
    const account = known ?? { id: json.user.id, name: profile?.full_name?.trim() || profile?.name?.trim() || 'Anggota' };
    return { account, access: json.access_token, refresh: json.refresh_token, expiresAt: this.now() + json.expires_in * 1000 };
  }

  async #post(path, body, token, patience = 30_000) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), patience);
    try {
      const headers = { 'Content-Type': 'application/json', apikey: this.#config.key };
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(this.#config.url + path, { method: 'POST', headers, body: JSON.stringify(body), signal: abort.signal });
      return new Answer(response.status, await response.text());
    } catch {
      throw new OfflineError('Tidak tersambung');
    } finally {
      clearTimeout(timer);
    }
  }
}

class Answer {
  constructor(status, body) {
    this.status = status;
    this.body = body;
  }

  json() {
    try {
      return JSON.parse(this.body);
    } catch {
      throw new ServerError('Jawaban server tidak dikenali');
    }
  }

  failure() {
    if (this.status >= 500 || this.status === 429) return new OfflineError(`Server sibuk (${this.status})`);
    let message;
    try {
      const json = JSON.parse(this.body);
      message = json.message || json.msg;
    } catch { /* pakai kodenya saja */ }
    return new ServerError(message || `Kode ${this.status}`);
  }
}
