// Sounds, announcer and vibration for Rummy and Poker. Card slides are recordings (Kenney, CC0, public/sfx/cards); chips,
// slaps, crowds and fanfares are DANKA CLUB's own set (public/sfx/kit, made by scripts/art/sfx.py). Danka and Least Count
// don't use this file.
import { loadSamples, play, playSample } from '../lib/sound';
import { settings } from '../lib/settings';
import { frame } from '../lib/tableFrame';

const K = '/sfx/kit/', C = '/sfx/cards/';
const FILES: Record<string, string> = {};
for (let i = 1; i <= 6; i++) FILES[`k-slide${i}`] = `${C}cardSlide${i}.mp3`;
for (let i = 1; i <= 4; i++) FILES[`k-place${i}`] = `${C}cardPlace${i}.mp3`;
for (let i = 1; i <= 3; i++) { FILES[`k-shove${i}`] = `${C}cardShove${i}.mp3`; FILES[`k-slap${i}`] = `${K}slap${i}.mp3`; FILES[`k-chip${i}`] = `${K}chip${i}.mp3`; }
FILES['k-shuffle'] = `${C}cardShuffle.mp3`;
FILES['k-fan1'] = `${C}cardFan1.mp3`;
FILES['k-fan2'] = `${C}cardFan2.mp3`;
for (const n of ['chipall', 'chipwin', 'check', 'fold', 'drop', 'finish', 'fanfare', 'smallwin', 'crowd', 'aww', 'fire', 'coins', 'heart', 'joker', 'micon', 'micoff', 'turn', 'street', 'tick']) FILES[`k-${n}`] = `${K}${n}.mp3`;

for (const n of ['coin1', 'coin2']) FILES[`k-${n}`] = `${K}${n}.mp3`;

let loading: Promise<void> | null = null;
export const loadKitSounds = (): Promise<void> => (loading ??= loadSamples(FILES));

type Opt = { vol?: number; rate?: number; delay?: number; pan?: number; takes?: number };
const s = (name: string, o: Opt = {}) => playSample(`k-${name}`, o);
/** −0.7 (left) … 0.7 (right) from a design x on the table: a player on your left sounds from the left. */
export const panOf = (x: number | undefined): number => (x === undefined ? 0 : Math.max(-0.7, Math.min(0.7, (x / frame.W) * 2 - 1)));

export const snd = {
  /** One card leaving the dealer's hand. */
  deal: (pan = 0, delay = 0) => { s('slide', { takes: 6, vol: 0.5, pan, delay }) || setTimeout(() => play('flick'), delay); },
  /**
   * A card thrown down, timed so the snap lands with the card: `ms` = when it touches the table. A recorded card
   * landing with a slap on top.
   */
  slap: (ms = 0, pan = 0, vol = 1) => { s('slap', { takes: 3, vol: 0.85 * vol, pan, delay: Math.max(0, ms - 42) }) || setTimeout(() => play('land'), ms); s('place', { takes: 4, vol: 0.7 * vol, pan, delay: Math.max(0, ms - 8) }); },
  draw: (open: boolean, pan = 0) => { s(open ? 'shove' : 'slide', { takes: open ? 3 : 6, vol: 0.8, pan }) || play('flick'); },
  land: (delay = 0, pan = 0) => { s('place', { takes: 4, vol: 0.5, rate: 1.12, pan, delay }); },
  lift: (on: boolean) => { s('slide', { takes: 6, vol: on ? 0.26 : 0.16, rate: 1.55 }) || play('tick'); },
  fan: () => { s('fan', { takes: 2, vol: 0.6 }); },
  shuffle: (delay = 0) => { s('shuffle', { vol: 0.85, delay }) || play('shuffle'); },
  street: (delay = 0) => { s('street', { vol: 0.8, delay }); },
  chips: (delay = 0, pan = 0, vol = 1) => { s('coin', { takes: 2, vol: 0.8 * vol, pan, delay }) || play('clink', 2); },
  allin: (pan = 0) => { s('chipall', { vol: 1, pan }) || play('cascade'); },
  collect: (delay = 0) => { s('chipwin', { vol: 0.35, rate: 1.25, delay }); },
  payout: (delay = 0, pan = 0) => { s('chipwin', { vol: 0.95, delay, pan }) || play('cascade'); },
  knock: (pan = 0) => { s('check', { vol: 0.95, pan }) || play('knock'); },
  fold: (pan = 0, vol = 0.9) => { s('fold', { vol, pan }) || play('slide'); },
  drop: (pan = 0) => { s('drop', { vol: 1, pan }) || play('thud'); },
  finish: () => { s('finish', { vol: 1 }) || play('stop'); },
  joker: (delay = 0) => { s('joker', { vol: 0.7, delay }) || play('chime'); },
  heart: (delay = 0) => { s('heart', { vol: 0.8, delay }); },
  turn: () => { s('turn', { vol: 0.8 }) || play('chime'); },
  tick: () => { s('tick', { vol: 0.9 }) || play('tick'); },
  mic: (on: boolean) => { s(on ? 'micon' : 'micoff', { vol: 0.6 }) || play('tick'); },
  /** The win: impact, dhol fanfare, friends cheering, crackers, coins. */
  celebrate: (big: boolean) => {
    if (big) { s('fanfare', { vol: 0.95 }) || play('fanfare', true); s('crowd', { vol: 0.85, delay: 250 }); s('fire', { vol: 0.75, delay: 120 }); s('coins', { vol: 0.45, delay: 1100 }); s('fire', { vol: 0.5, delay: 2100, rate: 0.92 }); }
    else { s('smallwin', { vol: 0.6 }) || play('fanfare', false); s('crowd', { vol: 0.3, delay: 250 }); }
  },
  aww: (delay = 0) => { s('aww', { vol: 0.75, delay }) || play('lose'); },
};

/* ---------- the announcer ---------- */

/** What the announcer says. A recorded line is used when the file is listed in RECORDED; otherwise the phone's own voice. */
const LINES = {
  turn: 'Your turn', hurry: 'Hurry up!', allin: 'All in!', showdown: 'Showdown!', bigpot: 'What a pot!', twopair: 'Two pair!', trips: 'Three of a kind!', straight: 'It’s a straight!', flush: 'It’s a flush!',
  fullhouse: 'Full house!', quads: 'Four of a kind!', sflush: 'Straight flush!', royal: 'Royal flush! Unbelievable!', rummy: 'Rummy! What a finish!', wrong: 'Oh no! Wrong show!', dropped: 'Dropped!',
  youwin: 'You win!', champion: 'Champion of the table!', out: 'Knocked out!', deal: 'Cards are coming!', start: 'Let’s play!',
} as const;
export type Line = keyof typeof LINES;
/** Recorded announcer lines in public/sfx/voice (ElevenLabs, voice “Chiranth C”). */
const RECORDED: Line[] = Object.keys(LINES) as Line[];
let voicesReady: SpeechSynthesisVoice | null | undefined;
function pickVoice(): SpeechSynthesisVoice | null {
  if (voicesReady) return voicesReady;
  const all = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
  const score = (v: SpeechSynthesisVoice) => (/IN/.test(v.lang) ? 3 : /GB/.test(v.lang) ? 2 : 1) + (/natural|neural|google|premium|enhanced/i.test(v.name) ? 2 : 0) + (v.localService ? 0.5 : 0);
  voicesReady = all.sort((a, b) => score(b) - score(a))[0] ?? null;
  return voicesReady;
}
let lastSay = 0;
export function say(line: Line, delay = 0): void {
  if (!settings.sound || !settings.announcer) return;
  setTimeout(() => {
    if (RECORDED.includes(line) && s(`v-${line}`, { vol: 1 })) return;
    try {
      if (!('speechSynthesis' in window)) return;
      const now = Date.now();
      if (now - lastSay < 900) speechSynthesis.cancel(); // never queue up behind the action
      lastSay = now;
      const u = new SpeechSynthesisUtterance(LINES[line]);
      const v = pickVoice();
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = 1.08; u.pitch = line === 'wrong' || line === 'out' ? 0.85 : 1.08; u.volume = Math.min(1, settings.vol + 0.15);
      speechSynthesis.speak(u);
    } catch { /* no speech on this phone */ }
  }, delay);
}
for (const l of RECORDED) FILES[`k-v-${l}`] = `/sfx/voice/${l}.mp3`;

/** Vibration patterns (ms on / off). */
export const HAPK = {
  tap: 7, lift: 6, dealt: 5, slap: [18, 24, 10], draw: 12, chips: [8, 24, 8], allin: [30, 40, 30, 40, 90], knock: [22, 90, 22], drop: [40, 40, 24], turn: [240, 110, 240],
  finish: [60, 50, 110], win: [20, 40, 20, 40, 70, 40, 120, 60, 160], lose: [70, 60, 120], error: [40, 50, 40], alarm: [45, 35, 45],
} as const;
