import { CONFIG } from './config.js';
import { Client } from './client.js';
import { today } from './dates.js';
import { h, hideToast, icon, toast } from './dom.js';
import { Family } from './family.js';
import { Ledger } from './ledger.js';
import { Store, openDisk } from './store.js';
import { pricesScreen, productScreen } from './shopping.js';
import * as screens from './screens.js';

const TABS = { beranda: ['Beranda', 'home', screens.home], transaksi: ['Transaksi', 'list', screens.transactions], laporan: ['Laporan', 'chart', screens.reports], dompet: ['Dompet', 'wallet', screens.wallets] };
const PAGES = {
  catat: screens.editor, periksa: screens.reviewScreen, 'ubah-dompet': screens.walletForm, cicilan: screens.installments, 'ubah-cicilan': screens.installmentForm, tagihan: screens.bills, 'ubah-tagihan': screens.billForm, penghasilan: screens.incomeForm, anggaran: screens.budgetForm,
  harga: pricesScreen, barang: productScreen, periode: screens.periodScreen, keluarga: screens.familyScreen,
};

const isInstalled = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Chrome menawarkan pemasangan sekali, biasanya sebelum layarnya siap, jadi disimpan sampai tombolnya ditekan.
let offer = null;
let onOffer = () => {};
const setOffer = (event) => { offer = event; onOffer(); };
addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); setOffer(event); });
addEventListener('appinstalled', () => setOffer(null));

const here = () => new URL('./', location.href).href.split(/[?#]/)[0];

async function start() {
  // Jawaban Google dibaca lalu langsung dihapus dari alamat, supaya tidak tertinggal di riwayat.
  const { hash } = location;
  if (hash) history.replaceState(null, '', location.pathname);

  const store = await new Store(await openDisk()).load();
  const ledger = new Ledger(store);
  await ledger.prepare();
  const client = new Client(CONFIG, localStorage);
  const family = new Family(store, ledger, client);

  const stage = h('main');
  const nav = h('nav');
  document.body.replaceChildren(stage, nav);
  const scrolls = {};
  let place = { tab: 'beranda' };
  let screen;
  let stopped = false;

  const act = async (block) => {
    try {
      return await block();
    } catch (error) {
      console.error(error);
      // Memori dan isi HP bisa berbeda setelah gagal menyimpan, jadi dibaca ulang.
      await store.load().catch(() => {});
      screen.update?.();
      toast('Gagal menyimpan. Periksa ruang kosong di HP lalu coba lagi.');
    }
  };
  let working = false;
  const app = {
    ledger, family, act, canInstall: isApple && !isInstalled,
    /** Terisi bila browser bisa memasang aplikasinya langsung, misalnya Chrome di Android. */
    get install() {
      return offer && (async () => {
        const asked = offer;
        setOffer(null);
        await asked.prompt();
      });
    },
    /** Ketukan ganda tidak boleh menyimpan dua kali. */
    async once(block) {
      if (working) return;
      working = true;
      await act(block);
      working = false;
    },
    open(page, id) {
      // Pesan tidak boleh menutupi tombol di layar berikutnya.
      hideToast();
      const next = { tab: place.tab, page, id };
      history.pushState(next, '');
      show(next);
    },
    /** Mengganti halaman ini, jadi tombol kembali tidak membukanya lagi. */
    swap(page, id) {
      const next = { tab: place.tab, page, id };
      history.replaceState(next, '');
      show(next);
    },
    tab(tab) {
      if (tab === place.tab && !place.page) return stage.scrollTo({ top: 0, behavior: 'smooth' });
      history.replaceState({ tab }, '');
      show({ tab });
    },
    back: () => history.back(),
    sync: () => sync(),
    askGoogle: async () => {
      location.assign(await client.googleUrl(here()));
      // Halaman ini segera ditinggalkan; tombolnya tetap terkunci sampai saat itu.
      await new Promise((resolve) => { setTimeout(resolve, 8000); });
    },
  };

  function show(next, message) {
    if (!place.page) scrolls[place.tab] = stage.scrollTop;
    const isPage = Boolean(next.page);
    place = next;
    screen = isPage ? PAGES[next.page](app, next.id, message) : TABS[next.tab][2](app);
    stage.replaceChildren(screen.root);
    stage.scrollTop = isPage ? 0 : scrolls[next.tab] ?? 0;
    nav.hidden = isPage;
    document.body.classList.toggle('in-entry', next.page === 'catat');
    const button = ([id, [label, name]]) => h('button.tab', { 'aria-current': id === next.tab ? 'page' : null, onclick: () => app.tab(id) }, icon(name, 24), h('span', {}, label));
    const tabs = Object.entries(TABS).map(button);
    nav.replaceChildren(...tabs.slice(0, 2), h('button.add', { 'aria-label': 'Catat transaksi', onclick: () => app.open('catat') }, icon('add', 30)), ...tabs.slice(2));
  }

  addEventListener('popstate', (event) => show(event.state ?? { tab: place.tab }));

  let redraw = 0;
  let soon;
  store.onChange(() => {
    cancelAnimationFrame(redraw);
    redraw = requestAnimationFrame(() => screen.update?.());
    clearTimeout(soon);
    soon = setTimeout(() => { if (family.pendingCount() > 0) sync(); }, 1500);
  });
  onOffer = () => screen?.update?.();
  family.onStatus(() => screen.onStatus?.());

  const sync = async () => {
    if (stopped) return;
    try {
      await family.sync();
    } catch (error) {
      console.error(error);
    }
  };

  // Dijalankan saat dibuka, saat kembali dari latar belakang, dan saat tanggal berganti.
  let day = today();
  const refresh = async () => {
    // Kalau bisa, perubahan cicilan dari HP lain diterima dulu sebelum mencatat yang jatuh tempo.
    await Promise.race([sync(), new Promise((resolve) => { setTimeout(resolve, 5000); })]);
    if (stopped) return;
    const recorded = await act(() => ledger.recordDueInstallments());
    if (recorded > 0) toast(`${recorded} cicilan atau tagihan dicatat otomatis`);
    if (day !== today()) {
      day = today();
      screen.update?.();
    }
  };
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? refresh() : sync()));
  addEventListener('online', sync);
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (day === today()) sync();
    else refresh();
  }, 60_000);

  // Dua tab yang menulis bersamaan bisa saling menimpa, jadi hanya yang terakhir dibuka yang berjalan.
  navigator.locks?.request('catatan-keluarga', { steal: true }, () => new Promise(() => {})).catch(() => {
    stopped = true;
    document.body.replaceChildren(h('main.halt', {}, h('h1', {}, 'Catatan dibuka di tab lain'), h('button.main', { onclick: () => location.reload() }, 'Pakai di sini')));
  });

  // Tinggi yang tersisa di atas keyboard iPhone.
  const fit = () => document.documentElement.style.setProperty('--tall', `${visualViewport.height}px`);
  if (window.visualViewport) {
    visualViewport.addEventListener('resize', fit);
    fit();
  }

  const answer = client.readGoogleAnswer(hash);
  history.replaceState({ tab: 'beranda' }, '');
  show({ tab: 'beranda' });
  if (answer) {
    history.pushState({ tab: 'beranda', page: 'keluarga' }, '');
    show({ tab: 'beranda', page: 'keluarga' }, answer.error);
    if (!answer.error) await screen.run(() => family.signIn(answer.idToken, answer.nonce))();
  }
  navigator.storage?.persist?.().catch(() => {});
  await refresh();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start().catch((error) => {
  console.error(error);
  document.body.replaceChildren(h('main.halt', {}, h('h1', {}, 'Catatan belum bisa dibuka'),
    h('p', {}, 'Pastikan Safari tidak dalam mode Pribadi dan masih ada ruang kosong, lalu coba lagi.'), h('button.main', { onclick: () => location.reload() }, 'Coba lagi')));
});
