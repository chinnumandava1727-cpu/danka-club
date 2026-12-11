// Least Count's sounds and vibrations. Real recorded card sounds (Kenney "Casino Audio", CC0: public/sfx/cards),
// with the shared synthesised sounds as a fallback until they have loaded. Only this game uses this file.
import { loadSamples, play, playSample } from '../../lib/sound';
import { buzz } from '../../lib/haptics';

const BASE = '/sfx/cards/';
const FILES: Record<string, string> = {};
for (let i = 1; i <= 6; i++) FILES[`slide${i}`] = `${BASE}cardSlide${i}.mp3`;
for (let i = 1; i <= 4; i++) FILES[`place${i}`] = `${BASE}cardPlace${i}.mp3`;
for (let i = 1; i <= 3; i++) FILES[`shove${i}`] = `${BASE}cardShove${i}.mp3`;
FILES.fan1 = `${BASE}cardFan1.mp3`;
FILES.fan2 = `${BASE}cardFan2.mp3`;
FILES.shuffle = `${BASE}cardShuffle.mp3`;
FILES.box = `${BASE}cardTakeOutPackage1.mp3`;

export function loadLcSounds(): Promise<void> {
  return loadSamples(FILES);
}

/** Vibration patterns tuned for Least Count (ms on/off). The Capacitor build maps these to native haptics. */
export const LC_HAP = {
  select: 7,
  unselect: 4,
  dealt: 5,
  drop: [16, 30, 10],
  pick: 12,
  match: [12, 40, 12, 40, 30],
  under: [25, 50, 25, 50, 60],
  turn: [260, 120, 260],
  nudge: [160, 100, 160, 100, 160],
  win: [20, 40, 20, 40, 70, 40, 90],
  lose: [70, 60, 120],
  error: [40, 50, 40],
  tick: 8,
  hurry: [90, 70, 90],
  alarm: [45, 35, 45, 35, 45],
} as const;

/** -1 (left) … 1 (right) from a design x on the table, so a card dealt to the left seat sounds from the left. */
export const panOf = (x: number | undefined, W: number) => (x === undefined ? 0 : Math.max(-0.7, Math.min(0.7, (x / W) * 2 - 1)));

export const sfx = {
  /** One card dealt or flying across the table. */
  deal(pan = 0, delay = 0) {
    if (!playSample('slide', { takes: 6, vol: 0.5, pan, delay })) setTimeout(() => play('flick'), delay);
  },
  /** Cards dropped onto the table. */
  drop(n = 1) {
    if (!playSample('place', { takes: 4, vol: 0.95 })) play('land');
    for (let k = 1; k < n; k++) playSample('place', { takes: 4, vol: 0.7, delay: k * 90 });
  },
  /** A card picked up: off the deck (slide) or the open pile (shove). */
  pick(open: boolean, pan = 0) {
    if (!playSample(open ? 'shove' : 'slide', { takes: open ? 3 : 6, vol: 0.75, pan })) play('land');
  },
  /** A card landing in your hand. */
  land() {
    playSample('place', { takes: 4, vol: 0.45, rate: 1.15 }) || play('land');
  },
  /** Tapping a card in your hand. */
  select(on: boolean) {
    if (!playSample('slide', { takes: 6, vol: on ? 0.28 : 0.18, rate: 1.5 })) play('tick');
    buzz(on ? LC_HAP.select : LC_HAP.unselect);
  },
  shuffle() {
    if (!playSample('shuffle', { vol: 0.85 })) play('shuffle');
  },
  /** A new round: the deck comes out of its box. */
  round() {
    playSample('box', { vol: 0.7 });
  },
  fan() {
    playSample('fan', { takes: 2, vol: 0.6 });
  },
};

/** Your own move is drawn the moment you tap it; when the server confirms it, its animation is not played again. */
export const lcLocal = { dropAt: 0, pickAt: 0 };
export const recentLocal = (k: 'dropAt' | 'pickAt'): boolean => { const ok = Date.now() - lcLocal[k] < 6000; lcLocal[k] = 0; return ok; };
