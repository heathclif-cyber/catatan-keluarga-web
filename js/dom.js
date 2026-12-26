import { ICONS } from './icons.js';

const SVG = 'http://www.w3.org/2000/svg';

/**
 * Membuat elemen. Teks selalu dipasang sebagai teks, tidak pernah sebagai HTML,
 * jadi nama atau catatan dari anggota lain tidak bisa menyisipkan kode.
 */
export function h(name, props = {}, ...children) {
  const [tag, ...classes] = name.split('.');
  const element = document.createElement(tag || 'div');
  if (classes.length) element.className = classes.join(' ');
  apply(element, props);
  element.append(...children.flat(3).filter((it) => it !== null && it !== undefined && it !== false));
  return element;
}

export function svg(tag, props = {}, ...children) {
  const element = document.createElementNS(SVG, tag);
  apply(element, props);
  element.append(...children.flat());
  return element;
}

function apply(element, props) {
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'css') for (const [name, it] of Object.entries(value)) element.style.setProperty(name, it);
    else if (key === 'value') element.value = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
}

export function icon(name, size = 22) {
  const [path, width] = ICONS[name];
  return svg('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'icon', 'aria-hidden': 'true' },
    svg('path', { d: path, 'stroke-width': width }));
}

const CATEGORY_ICONS = {
  'Makan & minum': 'cat_food', 'Belanja harian': 'cat_groceries', Transportasi: 'cat_transport', Tagihan: 'cat_bill', Cicilan: 'calendar', Rumah: 'home',
  Kesehatan: 'cat_health', 'Pendidikan & anak': 'cat_school', Hiburan: 'cat_fun', 'Sedekah & hadiah': 'cat_gift', Gaji: 'cat_salary',
  Usaha: 'cat_business', 'Pemasukan lain': 'cat_income',
};
export const categoryIcon = (name) => CATEGORY_ICONS[name] ?? 'cat_other';
export const walletIcon = (kind) => ({ CASH: 'cash', EWALLET: 'phone', CREDIT: 'card' })[kind] ?? 'bank';

/** Nominal besar yang mengecil sendiri supaya selalu muat satu baris. */
export function bigAmount(text) {
  const size = Math.min(40, 340 / (text.length * 0.6));
  return h('p.big', { css: { 'font-size': `min(${size}px, ${155 / text.length}vw)` } }, text);
}

export const tile = (name, className = '') => h(`span.tile${className}`, {}, icon(name));

export const panelHeader = (title, action, onclick) =>
  h('.panel-head', {}, h('h2', {}, title), action && h('button.link', { onclick }, action));

export const panel = ({ title, action, onaction } = {}, ...children) =>
  h(`section.panel${title ? '' : '.plain'}`, {}, title && panelHeader(title, action, onaction), ...children);

export const empty = (title, body) => h('.empty', {}, h('h2', {}, title), h('p', {}, body));

export const bar = (share, color) =>
  h('.bar', {}, h('span', { css: { width: `${Math.min(1, Math.max(0, share)) * 100}%`, background: color } }));

export const formHeader = (title, onback) =>
  h('header.form-head', {}, h('button.round', { onclick: onback, 'aria-label': 'Kembali' }, icon('back')), h('h1', {}, title));

/** Pilihan bawaan iPhone di balik tampilan kita sendiri. [options]: {id, name, icon}. */
export function picker(label, options, selected, onselect, fallbackIcon = 'wallet') {
  const current = options.find((it) => it.id === selected);
  const select = h('select', { 'aria-label': label, onchange: () => onselect(select.value) },
    !current && h('option', { value: '', disabled: true, selected: true }, 'Pilih'),
    options.map((it) => h('option', { value: it.id, selected: it.id === selected }, it.name)));
  return pickerBox(label, current?.name ?? 'Pilih', current?.icon ?? fallbackIcon, select);
}

export const pickerBox = (label, value, iconName, control) =>
  h('.picker', {}, icon(iconName, 20), h('span.picker-text', {}, h('small', {}, label), h('b', {}, value)), icon('expand', 18), control);

export const field = (label, input, note) => h('label.field', {}, h('span', {}, label), input, note && h('small.error', {}, note));

export function confirmSheet(title, text, action, onconfirm) {
  const close = () => { dialog.close(); dialog.remove(); };
  const dialog = h('dialog', { onclick: (event) => { if (event.target === dialog) close(); } },
    h('.sheet', {}, h('h2', {}, title), h('p', {}, text), h('.sheet-actions', {},
      h('button.link', { onclick: close }, 'Batal'), h('button.link.danger', { onclick: () => { close(); onconfirm(); } }, action))));
  document.body.append(dialog);
  dialog.showModal();
}

let toastTimer;
export function hideToast() {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
}
export function toast(message, undo) {
  hideToast();
  const box = h('.toast', { role: 'status' }, h('span', {}, message),
    undo && h('button', { onclick: () => { box.remove(); undo(); } }, 'Urungkan'));
  document.body.append(box);
  toastTimer = setTimeout(() => box.remove(), undo ? 8000 : 4000);
}
