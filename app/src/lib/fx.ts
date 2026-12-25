// Imperative animation layer: chips, flying cards, throwables and bursts drawn above the table.
import { settings } from './settings';
import { toLocal } from './tableFrame';

const layer = () => document.getElementById('fx')!;

export interface Pt { x: number; y: number }

export function centerOf(el: Element | null): Pt | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return toLocal(r.left + r.width / 2, r.top + r.height / 2);
}

// A game marks its seat parts with data-fx="av" / data-fx="minis" (Danka's table uses the .av / .minis classes).
export const seatAvatar = (seat: number) => document.querySelector(`[data-seat="${seat}"] [data-fx="av"], [data-seat="${seat}"] .av`);
export const seatMinis = (seat: number) => document.querySelector(`[data-seat="${seat}"] [data-fx="minis"], [data-seat="${seat}"] .minis`) ?? seatAvatar(seat);
export const potEl = () => document.querySelector('.pot');
export const deckEl = () => document.getElementById('deck');

interface FlyOpts { delay?: number; arc?: number; spin?: number; s0?: number; s1?: number; keep?: boolean }

export function fly(cls: string, html: string, from: Pt | null, to: Pt | null, dur: number, o: FlyOpts = {}): Promise<void> {
  if (!from || !to) return Promise.resolve();
  const el = document.createElement('div');
  el.className = `fly ${cls}`;
  if (html) el.innerHTML = html;
  layer().appendChild(el);
  const w = el.offsetWidth, h = el.offsetHeight;
  const dx = from.x - w / 2, dy = from.y - h / 2, tx = to.x - w / 2, ty = to.y - h / 2;
  const lift = settings.reduce ? 0 : o.arc ?? 40;
  const rot = o.spin ?? 0, s0 = o.s0 ?? 1, s1 = o.s1 ?? 1, opt = { duration: settings.reduce ? 120 : dur, delay: o.delay ?? 0, easing: 'cubic-bezier(.32,.66,.36,1)', fill: 'both' as const };
  // where it is at time t: straight across the table, up and down on an arc, a little larger when it is higher
  const at = (t: number, up: number, grow: number) => `translate(${dx + (tx - dx) * t}px,${dy + (ty - dy) * t - up * 4 * t * (1 - t)}px) rotate(${rot * t}deg) scale(${(s0 + (s1 - s0) * t) * (1 + grow * 4 * t * (1 - t))})`;
  const T = [0, 0.2, 0.4, 0.6, 0.8, 1];
  const kf = settings.reduce
    ? [{ transform: at(1, 0, 0), opacity: 0 }, { transform: at(1, 0, 0), opacity: 1 }]
    : T.map((t) => ({ transform: at(t, lift, 0.12) }));
  let sh: HTMLElement | null = null;
  if (!settings.reduce && dur >= 200 && /card|cf/.test(cls + html)) {
    sh = document.createElement('div');
    sh.className = 'stage-shadow';
    sh.style.width = `${w * 1.25}px`; sh.style.height = `${h * 1.2}px`; sh.style.margin = `${-h * 0.06}px 0 0 ${-w * 0.09}px`;
    layer().insertBefore(sh, el);
    sh.animate(T.map((t) => { const k = 4 * t * (1 - t); return { transform: `translate(${10 * k}px,${(lift * 0.3 + 12) * k}px) ${at(t, 0, 0.16)}`, opacity: 0.85 - 0.45 * k }; }), opt);
  }
  const an = el.animate(kf, opt);
  return an.finished.then(() => { sh?.remove(); if (!o.keep) el.remove(); }).catch(() => { sh?.remove(); el.remove(); });
}

export function chip(from: Pt | null, to: Pt | null, delay = 0) {
  return fly('chip', '', from, to, 420, { delay, arc: 30 });
}

export function burst(at: Pt | null, colors: string[], n = 14) {
  if (!at || settings.reduce) return;
  for (let k = 0; k < n; k++) {
    const b = document.createElement('div');
    b.className = 'burst';
    b.style.background = colors[k % colors.length];
    b.style.left = `${at.x - 4}px`;
    b.style.top = `${at.y - 4}px`;
    layer().appendChild(b);
    const ang = Math.random() * Math.PI * 2, dist = 24 + Math.random() * 34;
    b.animate(
      [{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(ang) * dist}px,${Math.sin(ang) * dist}px) scale(.3)`, opacity: 0 }],
      { duration: 600 + Math.random() * 300, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' },
    ).finished.then(() => b.remove());
  }
}

export function pulse(el: Element | null) {
  el?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18) rotate(-6deg)' }, { transform: 'scale(1)' }], { duration: 380 });
}

export function shuffleDeck() {
  if (settings.reduce) return;
  const ks = document.querySelectorAll('#deck .dk');
  if (ks.length < 3) return;
  ks[0].animate([{ transform: 'translate(-3px,3px)' }, { transform: 'translate(-26px,0) rotate(-12deg)' }, { transform: 'translate(-3px,3px)' }, { transform: 'translate(-22px,0) rotate(-8deg)' }, { transform: 'translate(-3px,3px)' }], { duration: 1300, easing: 'ease-in-out' });
  ks[2].animate([{ transform: 'none' }, { transform: 'translate(26px,0) rotate(12deg)' }, { transform: 'none' }, { transform: 'translate(22px,0) rotate(8deg)' }, { transform: 'none' }], { duration: 1300, easing: 'ease-in-out' });
}
