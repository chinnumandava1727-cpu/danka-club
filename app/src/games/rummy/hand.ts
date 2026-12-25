// How your 13 or 14 cards are arranged on this phone. Only you see it; the server checks the groups when you show.
import { rmGroupKind, rmIsJoker, rmPoints, rmTidy, type RmKind } from '@danka/engine';

export type Groups = string[][];
export const CARD_W = 74, CARD_H = Math.round(CARD_W * 1.4), GAP = 13;
const SUITS = 'shdc', RANKS = 'A23456789TJQK';

/** SORT: jokers first, then each suit in order. */
export function sortBySuit(hand: readonly string[], wild: string | null): Groups {
  const jok = hand.filter((c) => rmIsJoker(c, wild));
  const rest = hand.filter((c) => !rmIsJoker(c, wild));
  const bySuit = [...SUITS].map((s) => rest.filter((c) => c[1] === s).sort((a, b) => RANKS.indexOf(a[0]) - RANKS.indexOf(b[0]))).filter((g) => g.length);
  // red and black suits side by side are easier to read
  const order = (g: string[]) => 'shcd'.indexOf(g[0][1]);
  bySuit.sort((a, b) => order(a) - order(b));
  return [...(jok.length ? [jok] : []), ...bySuit];
}

/** Keep the arrangement in step with the hand the server says you hold: gone cards leave, a new card waits on the right. */
export function reconcile(g: Groups, hand: readonly string[], wild: string | null): Groups {
  const have = new Set(hand), seen = new Set<string>();
  const kept = g.map((x) => x.filter((c) => have.has(c) && !seen.has(c) && seen.add(c))).filter((x) => x.length);
  const extra = hand.filter((c) => !seen.has(c));
  if (extra.length > 2) return sortBySuit(hand, wild); // a new deal, or a phone that lost its arrangement
  return limit([...kept, ...extra.map((c) => [c])], wild);
}

/** At most seven groups fit: the smallest unfinished ones are put together. */
export function limit(g: Groups, wild: string | null): Groups {
  const out = g.map((x) => x.slice());
  while (out.length > 7) {
    const loose = out.map((x, i) => ({ i, n: x.length, k: rmGroupKind(x, wild) })).filter((x) => !x.k).sort((a, b) => a.n - b.n);
    const [a, b] = loose.length > 1 ? [loose[0].i, loose[1].i].sort((x, y) => x - y) : [out.length - 2, out.length - 1];
    out[a].push(...out[b]);
    out.splice(b, 1);
  }
  return out;
}

/** GROUP: the chosen cards become their own group, where the first of them was. */
export function groupUp(g: Groups, sel: readonly string[], wild: string | null): Groups {
  const at = g.findIndex((x) => x.some((c) => sel.includes(c)));
  const rest = g.map((x) => x.filter((c) => !sel.includes(c)));
  rest.splice(Math.max(0, at), 0, rmTidy(sel, wild));
  return limit(rest.filter((x) => x.length), wild);
}

export interface Slot { card: string; g: number; i: number; x: number }
export interface Layout { slots: Slot[]; groups: { x: number; w: number; kind: RmKind | null; points: number; n: number }[]; step: number; width: number; left: number }
/** Where every card goes for a hand area `room` px wide; cards tighten up instead of running off the edge. */
export function layout(g: Groups, room: number, wild: string | null): Layout {
  const n = g.reduce((a, x) => a + x.length, 0), G = g.length;
  const fixed = G * CARD_W + GAP * Math.max(0, G - 1), inner = n - G;
  let step = inner > 0 ? Math.min(39, (room - fixed) / inner) : 39, gap = GAP;
  if (step < 21) { step = 21; gap = G > 1 ? (room - G * CARD_W - inner * step) / (G - 1) : 0; }
  const width = G * CARD_W + gap * Math.max(0, G - 1) + inner * step, left = (room - width) / 2;
  const slots: Slot[] = [], groups: Layout['groups'] = [];
  let x = left;
  g.forEach((cards, gi) => {
    const kind = rmGroupKind(cards, wild), w = CARD_W + (cards.length - 1) * step;
    groups.push({ x, w, kind, points: cards.reduce((a, c) => a + rmPoints(c, wild), 0), n: cards.length });
    cards.forEach((card, i) => slots.push({ card, g: gi, i, x: x + i * step }));
    x += w + gap;
  });
  return { slots, groups, step, width, left };
}

/** Dropping a dragged card at `x`: into a group at a place, or a new group in a gap or past the ends. */
export function dropAt(g: Groups, card: string, x: number, room: number, wild: string | null): Groups {
  const base = g.map((c) => c.filter((k) => k !== card)).filter((c) => c.length);
  const L = layout(base, room, wild);
  for (let gi = 0; gi < base.length; gi++) {
    const b = L.groups[gi];
    if (x < b.x - 4) { const out = base.slice(); out.splice(gi, 0, [card]); return limit(out, wild); }
    if (x <= b.x + b.w + 4) {
      const i = Math.max(0, Math.min(base[gi].length, Math.round((x - b.x - CARD_W * 0.28) / L.step + 0.2)));
      const out = base.map((c) => c.slice());
      out[gi].splice(i, 0, card);
      return out;
    }
  }
  return limit([...base, [card]], wild);
}
export const same = (a: Groups, b: Groups): boolean => a.length === b.length && a.every((x, i) => x.length === b[i].length && x.every((c, j) => c === b[i][j]));

const key = (code: string, deal: number) => `rm-hand:${code}:${deal}`;
export function saveHand(code: string, deal: number, g: Groups): void { try { sessionStorage.setItem(key(code, deal), JSON.stringify(g)); } catch { /* ignore */ } }
export function loadHand(code: string, deal: number): Groups { try { const g = JSON.parse(sessionStorage.getItem(key(code, deal)) || '[]'); return Array.isArray(g) ? g : []; } catch { return []; } }
