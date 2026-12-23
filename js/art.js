// Hiasan "Permukaan": air, ukiran kartu, batang harian, dan donat. Bentuknya sama dengan Water.kt dan MonthRibbon.kt.
import { svg } from './dom.js';

const HIGHEST = 96;
const LOWEST = 176;
let shownLevel = null;

const wavePath = (y, height, phase) => {
  let path = 'M0,700';
  for (let step = 0; step <= 48; step++) {
    path += `L${(400 * step) / 48},${(y + height * Math.sin((step / 48) * 2 * Math.PI * 0.9 + phase)).toFixed(1)}`;
  }
  return `${path}L400,700Z`;
};

/** [level] 1 berarti penuh dan 0 berarti surut. Hanya bergerak saat nilainya berubah. */
export function water(level) {
  const place = (value) => `translate(0, ${LOWEST + (HIGHEST - LOWEST) * value}px)`;
  const waves = svg('g', { class: 'waves' },
    svg('path', { d: wavePath(-13, 11, 1.1), class: 'wave-far' }),
    svg('path', { d: wavePath(-4, 12, 2.3), class: 'wave-mid' }),
    svg('path', { d: wavePath(8, 10, 0.2), fill: 'url(#air)' }));
  waves.style.transform = place(shownLevel ?? level);
  if (shownLevel !== null && shownLevel !== level) requestAnimationFrame(() => requestAnimationFrame(() => { waves.style.transform = place(level); }));
  shownLevel = level;
  return svg('svg', { class: 'water', viewBox: '0 0 400 700', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    svg('defs', {}, svg('linearGradient', { id: 'air', x1: '0.8', y1: '0', x2: '0.3', y2: '0.45' },
      svg('stop', { offset: '0', class: 'stop-light' }), svg('stop', { offset: '0.5', class: 'stop-mid' }), svg('stop', { offset: '1', class: 'stop-deep' }))),
    waves);
}

const ENGRAVING = Array.from({ length: 12 }, (_, line) => {
  const points = Array.from({ length: 121 }, (_, step) => {
    const angle = (step / 120) * 2 * Math.PI;
    const radius = 36 * (1 + 0.32 * Math.sin(8 * angle + (line * 2 * Math.PI) / 12));
    return `${(50 + radius * Math.cos(angle)).toFixed(1)},${(50 + radius * Math.sin(angle)).toFixed(1)}`;
  });
  return `M${points.join('L')}`;
}).join('');
export const engraving = () => svg('svg', { class: 'engraving', viewBox: '0 0 100 100', 'aria-hidden': 'true' }, svg('path', { d: ENGRAVING }));

export function donut(slices) {
  const gap = slices.length > 1 ? 3 : 0;
  let start = -90;
  const point = (angle) => `${68 + 56 * Math.cos((angle * Math.PI) / 180)},${68 + 56 * Math.sin((angle * Math.PI) / 180)}`;
  return svg('svg', { class: 'donut', viewBox: '0 0 136 136', 'aria-hidden': 'true' }, slices.map(([share, color]) => {
    const sweep = Math.max(0.5, share * 360 - gap);
    const from = start + gap / 2;
    start += share * 360;
    const shape = sweep >= 359.9 ? svg('circle', { cx: 68, cy: 68, r: 56 })
      : svg('path', { d: `M${point(from)}A56,56 0 ${sweep > 180 ? 1 : 0} 1 ${point(from + sweep)}` });
    shape.style.stroke = color;
    return shape;
  }));
}
