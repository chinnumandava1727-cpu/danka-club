import { settings } from './settings';

// Patterns: on-off durations in ms. The Capacitor build swaps this for native haptics.
export const HAP = {
  tick: 8,
  click: 18,
  // your turn: two long, strong pulses you feel in a pocket or a hand; then a reminder while you wait
  turn: [260, 120, 260],
  nudge: [160, 100, 160, 100, 160],
  // the whole table is waiting for you (deal, Well Cut, choice): long and hard to miss
  call: [400, 120, 400, 120, 600],
  thud: 42,
  land: 10,
  win: [20, 40, 20, 40, 70, 40, 90],
  wobble: [12, 30, 12, 30, 12],
  error: [40, 50, 40],
  rise: [10, 20, 14, 20, 20, 20, 32],
  low: 26,
  peek: 6,
  drum: [20, 60, 20, 60, 20, 60, 30, 60, 40],
} as const;

/** A tiny tick must not cut a long call short (a new vibration replaces the one that is running). */
let longUntil = 0;
export function buzz(p: number | readonly number[]): void {
  if (!settings.haptics) return;
  try {
    if (!navigator.vibrate) return;
    const arr = (Array.isArray(p) ? p : [p]).map((v, i) => (i % 2 === 0 ? Math.max(1, Math.round(v * settings.intensity)) : v));
    const ms = arr.reduce((a, b) => a + b, 0), t = performance.now();
    if (ms < 60 && t < longUntil) return;
    if (ms >= 400) longUntil = t + ms;
    navigator.vibrate(arr);
  } catch { /* not supported */ }
}
