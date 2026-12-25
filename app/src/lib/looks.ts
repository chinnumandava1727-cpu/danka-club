// The table and card design a player picked. It is their own choice, kept on this phone and seen only by them, and it
// works in every game. Until they pick, each game keeps the look it was made with. Pictures: scripts/art/table.py, deck.py.
import { useSyncExternalStore } from 'react';
import { saveSettings, settings } from './settings';

export type LookId = 'midnight' | 'maroon' | 'lotus' | 'sunset' | 'onyx';
type Game = 'danka' | 'leastcount' | 'rummy' | 'poker';
export const TABLES: { id: LookId; name: string; note: string }[] = [
  { id: 'midnight', name: 'Midnight Star', note: 'Navy cloth, black leather, gold' },
  { id: 'maroon', name: 'Ruby Club', note: 'Ruby cloth, black lacquer' },
  { id: 'lotus', name: 'Neon Violet', note: 'Violet cloth, neon light' },
  { id: 'sunset', name: 'Copper Lounge', note: 'Copper cloth, warm wood' },
  { id: 'onyx', name: 'Black Diamond', note: 'Black cloth, ice-blue light' },
];
export const DECKS: { id: LookId; name: string; note: string }[] = [
  { id: 'midnight', name: 'Gold Lion', note: 'Lion, swan and fox in gold foil' },
  { id: 'maroon', name: 'Fine Line', note: 'One-line gold portraits' },
  { id: 'lotus', name: 'Crystal', note: 'Crystal chess pieces' },
  { id: 'sunset', name: 'Big Numbers', note: 'Extra large, easiest to read' },
  { id: 'onyx', name: 'Black Tie', note: 'Black cards, evening dress' },
];
const OWN: Record<Game, { table: LookId; deck: LookId }> = {
  danka: { table: 'midnight', deck: 'midnight' }, leastcount: { table: 'midnight', deck: 'midnight' },
  rummy: { table: 'lotus', deck: 'maroon' }, poker: { table: 'maroon', deck: 'midnight' },
};
const ok = (v: unknown): v is LookId => TABLES.some((t) => t.id === v);

let game: Game | null = null;
let now = { table: OWN.danka.table, deck: OWN.danka.deck };
const subs = new Set<() => void>();
const ready = new Map<string, Promise<void>>();

/** Load and decode a picture once. */
export function picture(src: string): Promise<void> {
  let p = ready.get(src);
  if (!p) {
    p = new Promise<void>((done) => {
      const i = new Image();
      i.onload = () => { (i.decode?.() ?? Promise.resolve()).then(() => done(), () => done()); };
      i.onerror = () => { ready.delete(src); done(); };
      i.src = src;
    });
    ready.set(src, p);
  }
  return p;
}
export const deckArt = (d: LookId = now.deck) => `/art/deck-${d}.webp`;
export const tableArt = (g: 'rummy' | 'poker', t: LookId = now.table) => `/art/${g}-${t}.webp`;
/** Danka's table is upright; Least Count shares Rummy's table. */
const roomArt = (g: Game | null, t: LookId) => `/art/${g === 'danka' ? 'danka' : g === 'poker' ? 'poker' : 'rummy'}-${t}.webp`;

/** Put the current look on the page. A new picture is shown only once it has loaded, so nothing flashes or goes blank. */
export function applyLook(g: Game | null = game): void {
  game = g;
  const own = OWN[g ?? 'danka'];
  const table = ok(settings.table) ? settings.table : own.table, deck = ok(settings.deck) ? settings.deck : own.deck;
  if (table !== now.table || deck !== now.deck) { now = { table, deck }; queueMicrotask(() => subs.forEach((f) => f())); } // after the render that may have called this
  if (!g) return;
  const root = document.documentElement;
  const mine = () => game === g && now.table === table && now.deck === deck;
  void picture(deckArt(deck)).then(() => { if (mine()) { root.style.setProperty('--deck', `url(${deckArt(deck)})`); root.classList.add('deck-on'); } });
  const src = roomArt(g, table);
  void picture(src).then(() => { if (mine()) { root.style.setProperty('--table-pic', `url(${src})`); root.dataset.table = table; } });
}
/** Open the Table & cards page from anywhere (App.tsx listens). */
export const openLooks = () => window.dispatchEvent(new Event('danka-looks'));
export const lookGame = () => game;
/** Fetch a game's table and deck early (its page is open), so the table appears at once. */
export function warmLook(g: Game): void {
  const table = ok(settings.table) ? settings.table : OWN[g].table, deck = ok(settings.deck) ? settings.deck : OWN[g].deck;
  void picture(deckArt(deck)); void picture(roomArt(g, table));
}
export function pickLook(p: { table?: LookId; deck?: LookId }): void { saveSettings(p); applyLook(); }

const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useLook = () => useSyncExternalStore(sub, () => now);
