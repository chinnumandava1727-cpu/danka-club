/**
 * RUMMY: game 3 in DANKA CLUB. Standard 13-card Indian rummy, as played in the big Indian rummy apps (Rc, Dec 2026:
 * "take the gaming rules from the best top installed games"). Independent of every other game.
 *
 * - 2–6 players, 13 cards each, two 52-card packs + one printed Joker per pack (106 cards).
 * - After the deal one card is turned up: every card of that rank is a wild joker for the deal (a printed Joker turned
 *   up makes the Aces wild).
 * - A turn: draw one card (closed deck, or the open pile's top card), then discard one. A joker lying on the open pile
 *   can't be taken, except as the very first draw of the deal. The card just taken from the open pile can't go straight back.
 * - To finish: 14 cards in hand, put one on the finish slot and show 13 in groups: at least two sequences, at least one
 *   of them pure (no joker used), everything else in sequences or sets.
 * - Losers count their ungrouped cards: J Q K A and 10 = 10, 2–9 face value, jokers 0; no pure sequence = every card;
 *   a pure but no second sequence = everything outside the pure sequences. Never more than 80.
 * - Drop, only at the start of your turn: first drop 20, middle drop 40 (201 pool: 25 and 50). Wrong show: 80.
 *   Three missed turns in a row = middle drop.
 * - Points rummy: the winner takes every loser's points × the point value in (virtual) coins.
 *   Pool 101 / 201: points add up; reach the limit and you are out; the last player in wins.
 *
 * Pure TypeScript, no I/O. The server shuffles (crypto) and calls these functions; phones only see `rmViewFor`.
 */
import { shuffle } from './cards';
import { BOT_PREFIX, GameError, isBotUid } from './common';

/* ================= cards ================= */

/** Card id: rank + suit + pack, e.g. 'Ks0', 'Th1'. Printed Jokers: 'XX0', 'XX1'. Ids are unique across both packs. */
export type RmCard = string;
const RANKS = 'A23456789TJQK';
const SUITS = 'shdc';
export const rmIsPrinted = (c: RmCard): boolean => c[0] === 'X';
export const rmRank = (c: RmCard): string => c[0];
export const rmSuit = (c: RmCard): string => c[1];
/** 1 (Ace) … 13 (King). */
const no = (c: RmCard): number => RANKS.indexOf(c[0]) + 1;
export const rmWildRank = (turned: RmCard | null): string | null => (turned === null ? null : rmIsPrinted(turned) ? 'A' : rmRank(turned));
export const rmIsJoker = (c: RmCard, wild: string | null): boolean => rmIsPrinted(c) || (wild !== null && rmRank(c) === wild);
/** Points of a card left ungrouped: jokers 0, A K Q J 10 = 10, the rest face value. */
export const rmPoints = (c: RmCard, wild: string | null): number => (rmIsJoker(c, wild) ? 0 : 'ATJQK'.includes(c[0]) ? 10 : Number(c[0]));

export function rmDeck(): RmCard[] {
  const d: RmCard[] = [];
  for (const p of [0, 1]) {
    for (const s of SUITS) for (const r of RANKS) d.push(`${r}${s}${p}`);
    d.push(`XX${p}`);
  }
  return d;
}
export const RM_DECK_SIZE = 106;
const VALID = new Set(rmDeck());

/* ================= groups ================= */

export type RmKind = 'pure' | 'seq' | 'set';

/** What a group of cards is worth: a pure sequence, a sequence helped by jokers, a set, or nothing (null). */
export function rmGroupKind(cards: readonly RmCard[], wild: string | null): RmKind | null {
  const n = cards.length;
  if (n < 3 || n > 13) return null;
  // pure: consecutive cards of one suit, every card as itself (a wild-joker card may stand as its own value)
  if (cards.every((c) => !rmIsPrinted(c)) && cards.every((c) => rmSuit(c) === rmSuit(cards[0]))) {
    if (consecutive(cards.map(no), 0)) return 'pure';
  }
  const jokers = cards.filter((c) => rmIsJoker(c, wild)).length;
  const real = cards.filter((c) => !rmIsJoker(c, wild));
  if (!real.length) return 'seq'; // all jokers stand for any sequence
  if (real.every((c) => rmSuit(c) === rmSuit(real[0])) && consecutive(real.map(no), jokers)) return 'seq';
  if (n <= 4 && real.every((c) => rmRank(c) === rmRank(real[0])) && new Set(real.map(rmSuit)).size === real.length) return 'set';
  // a wild-joker card used as its own value inside a joker-helped sequence or a set
  return null;
}

/** Do these ranks, plus `free` jokers, make one run? Ace is low (A 2 3) or high (Q K A), never both. */
function consecutive(ranks: number[], free: number): boolean {
  const run = (rs: number[]) => {
    const s = rs.slice().sort((a, b) => a - b);
    for (let i = 1; i < s.length; i++) if (s[i] === s[i - 1]) return false;
    const span = s[s.length - 1] - s[0] + 1;
    return span - s.length <= free && s.length + free <= 13;
  };
  return run(ranks) || (ranks.includes(1) && run(ranks.map((r) => (r === 1 ? 14 : r))));
}

export interface RmCheck {
  ok: boolean;
  kinds: (RmKind | null)[];
  /** Why the show is wrong, for the player. */
  why: string;
  /** Points if these groups were counted now. */
  points: number;
}

/** Counts a grouping by the losing player's rules: jokers 0, max 80. */
function countGroups(groups: readonly (readonly RmCard[])[], kinds: (RmKind | null)[], wild: string | null, max = 80): number {
  const pure = kinds.filter((k) => k === 'pure').length;
  const seq = kinds.filter((k) => k === 'pure' || k === 'seq').length;
  let pts = 0;
  groups.forEach((g, i) => {
    const k = kinds[i];
    const safe = pure === 0 ? false : seq < 2 ? k === 'pure' : k !== null;
    if (!safe) pts += g.reduce((a, c) => a + rmPoints(c, wild), 0);
  });
  return Math.min(max, pts);
}

/** Is this a correct 13-card show? */
export function rmCheckShow(groups: readonly (readonly RmCard[])[], wild: string | null): RmCheck {
  const gs = groups.filter((g) => g.length);
  const kinds = gs.map((g) => rmGroupKind(g, wild));
  const total = gs.reduce((a, g) => a + g.length, 0);
  const pure = kinds.filter((k) => k === 'pure').length;
  const seq = kinds.filter((k) => k === 'pure' || k === 'seq').length;
  const points = countGroups(gs, kinds, wild);
  const why = pure < 1 ? 'You need one pure sequence (no joker)'
    : seq < 2 ? 'You need a second sequence'
    : kinds.includes(null) ? 'One group is not a sequence or a set'
    : total !== 13 ? 'A show needs exactly 13 cards' : '';
  return { ok: why === '', kinds, why, points };
}

/**
 * The best way to group a hand: fewest points, and for equal points fewest loose cards. With `throwOne`, one card may
 * be thrown away (the discard) and its id is returned. Exact search over card subsets (bit masks), a few milliseconds.
 */
export function rmBest(hand: readonly RmCard[], wild: string | null, throwOne = false): { groups: RmCard[][]; loose: RmCard[]; points: number; thrown: RmCard | null; complete: boolean } {
  const isJ = (c: RmCard) => rmIsJoker(c, wild);
  // Jokers go last, so every group is anchored on its lowest real card
  const cs = hand.slice().sort((a, b) => Number(isJ(a)) - Number(isJ(b)) || SUITS.indexOf(a[1]) - SUITS.indexOf(b[1]) || no(a) - no(b));
  const n = cs.length;
  const full = (1 << n) - 1;
  const val = cs.map((c) => rmPoints(c, wild));
  const jk = cs.flatMap((c, i) => (isJ(c) ? [i] : []));
  type G = { m: number; pure: boolean; seq: boolean };
  const seen = new Map<number, G>();
  const put = (idx: number[]) => {
    let m = 0;
    for (const i of idx) m |= 1 << i;
    if (seen.has(m)) return;
    const k = rmGroupKind(idx.map((i) => cs[i]), wild);
    if (k) seen.set(m, { m, pure: k === 'pure', seq: k !== 'set' });
  };
  // every run of 3–5 (longer runs split into these) and every set of 3–4, with jokers filling at most two places
  const at = new Map<string, number[]>();
  cs.forEach((c, i) => { if (!rmIsPrinted(c)) { const k = c.slice(0, 2); at.set(k, [...(at.get(k) ?? []), i]); } });
  const fill = (slots: (number[] | null)[], maxJ: number) => {
    // each slot: a real card's possible indexes; null or skipping it = a joker
    const walk = (s: number, used: number[], needJ: number) => {
      if (needJ > maxJ) return;
      if (s === slots.length) {
        const free = jk.filter((j) => !used.includes(j));
        if (needJ === 0) return void put(used);
        if (needJ > free.length || !used.length) return;
        // jokers are interchangeable except as their own value: use printed ones / the last ones first
        put([...used, ...free.slice(free.length - needJ)]);
        if (free.length > needJ) put([...used, ...free.slice(0, needJ)]);
        return;
      }
      for (const i of slots[s] ?? []) if (!used.includes(i)) walk(s + 1, [...used, i], needJ);
      walk(s + 1, used, needJ + 1);
    };
    walk(0, [], 0);
  };
  const J = Math.min(2, jk.length);
  for (const s of SUITS) for (let len = 3; len <= 5; len++) for (let r = 1; r + len - 1 <= 14; r++) {
    const slots = Array.from({ length: len }, (_, k) => at.get(`${RANKS[(r + k - 1) % 13]}${s}`) ?? null);
    if (slots.filter(Boolean).length + J >= len) fill(slots, J);
  }
  for (const r of RANKS) {
    const suits = [...SUITS].map((s) => at.get(`${r}${s}`) ?? null).filter((x): x is number[] => !!x);
    if (!suits.length || suits.length + J < 3) continue;
    for (let len = 3; len <= 4; len++) {
      // choose which suits take part
      for (let pick = 1; pick < 1 << suits.length; pick++) {
        const take = suits.filter((_, i) => pick & (1 << i));
        if (take.length > len || len - take.length > J) continue;
        const slots: (number[] | null)[] = [...take, ...Array.from({ length: len - take.length }, () => null)];
        fill(slots, J);
      }
    }
  }
  const byLow: G[][] = Array.from({ length: n }, () => []);
  for (const g of seen.values()) byLow[31 - Math.clz32(g.m & -g.m)].push(g);

  /** cost of leaving cards loose: 32 per point + 1 per card (a loose joker costs only the 1) */
  const memo = new Map<number, number>();
  const choice = new Map<number, number>();
  const INF = 1e9;
  // state: remaining mask, pure (0/1), sequences (0..2), thrown (0/1). `only` = 1: count only pure groups
  const run = (only: boolean): { cost: number; groups: number[]; thrown: number } => {
    memo.clear(); choice.clear();
    const key = (m: number, p: number, s: number, t: number) => ((m * 2 + p) * 3 + s) * 2 + t;
    const go = (m: number, p: number, s: number, t: number): number => {
      if (m === 0) return p >= 1 && (only || s >= 2) ? 0 : INF;
      const k = key(m, p, s, t);
      const hit = memo.get(k);
      if (hit !== undefined) return hit;
      const low = 31 - Math.clz32(m & -m);
      let best = go(m & ~(1 << low), p, s, t) + val[low] * 32 + 1;
      let ch = -1;
      if (t) { const c = go(m & ~(1 << low), p, s, 0); if (c < best) { best = c; ch = -2; } }
      for (const g of byLow[low]) {
        if ((g.m & m) !== g.m || (only && !g.pure)) continue;
        const c = go(m & ~g.m, p | Number(g.pure), Math.min(2, s + Number(g.seq)), t);
        if (c < best) { best = c; ch = g.m; }
      }
      best = Math.min(best, INF);
      memo.set(k, best); choice.set(k, ch);
      return best;
    };
    const cost = go(full, 0, 0, throwOne ? 1 : 0);
    const groups: number[] = [];
    let thrown = -1;
    if (cost < INF) {
      let m = full, p = 0, s = 0, t = throwOne ? 1 : 0;
      while (m) {
        const low = 31 - Math.clz32(m & -m), ch = choice.get(key(m, p, s, t))!;
        if (ch === -1) m &= ~(1 << low);
        else if (ch === -2) { thrown = low; t = 0; m &= ~(1 << low); }
        else { const g = seen.get(ch)!; groups.push(ch); m &= ~ch; p |= Number(g.pure); s = Math.min(2, s + Number(g.seq)); }
      }
    }
    return { cost, groups, thrown };
  };
  const cards = (m: number) => cs.filter((_, i) => m & (1 << i));
  const all = run(false), pureOnly = run(true);
  const best = all.cost <= pureOnly.cost ? all : pureOnly;
  if (best.cost >= INF) {
    // no pure sequence at all: everything counts; throw the dearest card
    let thrown: number = -1;
    if (throwOne) thrown = val.reduce((a, v, i) => (v > (val[a] ?? -1) ? i : a), 0);
    const loose = cs.filter((_, i) => i !== thrown);
    return { groups: [], loose, points: Math.min(80, loose.reduce((a, c) => a + rmPoints(c, wild), 0)), thrown: thrown < 0 ? null : cs[thrown], complete: false };
  }
  const groups = best.groups.map(cards);
  let used = 0;
  for (const g of best.groups) used |= g;
  if (best.thrown >= 0) used |= 1 << best.thrown;
  let loose = cards(full & ~used);
  let thrown = best.thrown >= 0 ? cs[best.thrown] : null;
  // spare jokers join a group that isn't a pure sequence (or a pure one, if another pure sequence remains)
  if (loose.length && loose.every(isJ)) {
    const kinds = groups.map((g) => rmGroupKind(g, wild));
    const hostAt = kinds.findIndex((k) => k === 'seq');
    const at2 = hostAt >= 0 ? hostAt : kinds.filter((k) => k === 'pure').length > 1 ? kinds.indexOf('pure') : -1;
    if (at2 >= 0) { groups[at2] = [...groups[at2], ...loose]; loose = []; }
  }
  if (throwOne && !thrown) { thrown = loose.pop() ?? null; }
  const points = Math.min(80, loose.reduce((a, c) => a + rmPoints(c, wild), 0));
  const complete = loose.length === 0 && rmCheckShow(groups, wild).ok;
  return { groups, loose, points, thrown, complete };
}

/** Order a group for display: sequences in order with jokers in their gaps, sets by suit. */
export function rmTidy(cards: readonly RmCard[], wild: string | null): RmCard[] {
  const k = rmGroupKind(cards, wild);
  const bySuit = (a: RmCard, b: RmCard) => SUITS.indexOf(a[1]) - SUITS.indexOf(b[1]);
  if (k === 'set') return [...cards.filter((c) => !rmIsJoker(c, wild)).sort(bySuit), ...cards.filter((c) => rmIsJoker(c, wild))];
  const real = (k === 'pure' ? cards.slice() : cards.filter((c) => !rmIsJoker(c, wild))).slice();
  const jok = k === 'pure' ? [] : cards.filter((c) => rmIsJoker(c, wild));
  if (k === null) return [...jok, ...real.sort((a, b) => bySuit(a, b) || no(a) - no(b))];
  let rs = real.map((c) => ({ c, r: no(c) }));
  const high = rs.some((x) => x.r === 1) && rs.some((x) => x.r > 7);
  if (high) rs = rs.map((x) => (x.r === 1 ? { ...x, r: 14 } : x));
  rs.sort((a, b) => a.r - b.r);
  const out: RmCard[] = [];
  rs.forEach((x, i) => {
    if (i) for (let g = rs[i - 1].r + 1; g < x.r; g++) { const j = jok.pop(); if (j) out.push(j); }
    out.push(x.c);
  });
  return [...out, ...jok];
}

/* ================= rules ================= */

export type RmMode = 'points' | 'pool101' | 'pool201';
export const RM_MODES: RmMode[] = ['points', 'pool101', 'pool201'];

export const RM_RULES = {
  minPlayers: 2,
  maxPlayers: 6,
  cardsEach: 13,
  maxPoints: 80,
  turnSeconds: 35,
  /** Pause between deals, so everyone can read the result. */
  nextSeconds: 14,
  missedTurns: 3,
  /** Points rummy: coins each player starts with (virtual, no cash value) and the point values the host can choose. */
  startCoins: 1000,
  pointValues: [1, 2, 5, 10],
} as const;
export const rmLimit = (m: RmMode): number => (m === 'pool101' ? 101 : m === 'pool201' ? 201 : 0);
export const rmDropPoints = (m: RmMode, middle: boolean): number => (m === 'pool201' ? (middle ? 50 : 25) : middle ? 40 : 20);

/* ================= state ================= */

export type RmPhase = 'lobby' | 'playing' | 'reveal' | 'ended';
export type RmStep = 'draw' | 'discard';
export type RmOutcome = 'won' | 'lost' | 'drop' | 'middle' | 'wrong' | 'left';

export interface RmPlayer {
  /** Stable public number for this player (never changes, unlike the seat in the waiting room). */
  key: number;
  uid: string;
  name: string;
  avatar: number;
  connected: boolean;
  hand: RmCard[];
  /** Dealt into this deal and still playing it. */
  inDeal: boolean;
  /** Dealt into this deal (dropped and wrong shows included). */
  dealt: boolean;
  /** Turns taken in this deal (0 = a drop now is a first drop). */
  turns: number;
  missed: number;
  outcome: RmOutcome | null;
  points: number;
  /** Pool: points so far. */
  total: number;
  out: boolean;
  outDeal: number | null;
  left: boolean;
  /** Points rummy: coins now, and coins taken in all (start + refills). */
  coins: number;
  bought: number;
  wins: number;
}

export interface RmHandResult {
  seat: number;
  outcome: RmOutcome;
  groups: RmCard[][];
  loose: RmCard[];
  points: number;
  /** Points rummy: coins won or lost. Pool: null. */
  coins: number | null;
}

export interface RmResult {
  deal: number;
  winner: number;
  /** show = a correct show; last = everyone else dropped, left or made a wrong show. */
  by: 'show' | 'last';
  turned: RmCard;
  wild: string;
  hands: RmHandResult[];
  out: number[];
  commit: string;
  deck: string;
  salt: string;
}

export interface RmState {
  v: 1;
  kind: 'rummy';
  adminUid: string;
  createdAt: number;
  tableSize: number;
  mode: RmMode;
  pointValue: number;
  phase: RmPhase;
  deal: number;
  dealer: number;
  turn: number;
  step: RmStep | null;
  /** The card this player just took from the open pile (can't be discarded straight back). */
  took: RmCard | null;
  /** The card just drawn (discarded for them if the timer runs out). */
  drawn: RmCard | null;
  /** Nobody has drawn yet in this deal: an open joker may be taken. */
  fresh: boolean;
  closed: RmCard[];
  open: RmCard[];
  turned: RmCard | null;
  wild: string | null;
  /** Cards of players who dropped or showed wrong: out of play until the closed deck runs out. */
  dead: RmCard[];
  players: RmPlayer[];
  nextKey: number;
  deadline: { kind: 'turn' | 'next'; at: number } | null;
  turnAt: number;
  callOff: boolean;
  commit: string | null;
  deckStr: string;
  salt: string;
  result: RmResult | null;
  history: { deal: number; winner: number; points: (number | null)[] }[];
  winners: number[] | null;
}

export type RmEvent =
  | { e: 'joined'; seat: number; name: string; rejoined: boolean }
  | { e: 'left'; seat: number; name: string; uid: string }
  | { e: 'admin'; seat: number }
  | { e: 'setup' }
  | { e: 'call_off' }
  | { e: 'deal'; deal: number; dealer: number; order: number[]; open: RmCard; turned: RmCard; wild: string }
  | { e: 'turn'; seat: number }
  | { e: 'draw'; seat: number; from: 'closed' | 'open'; card: RmCard | null; auto: boolean }
  | { e: 'discard'; seat: number; card: RmCard; auto: boolean }
  | { e: 'missed'; seat: number; count: number }
  | { e: 'drop'; seat: number; middle: boolean; points: number; auto: boolean }
  | { e: 'show'; seat: number; card: RmCard; ok: boolean; why: string }
  | { e: 'reshuffle'; count: number }
  | { e: 'result'; winner: number; by: 'show' | 'last' }
  | { e: 'refill'; seat: number; coins: number }
  | { e: 'out'; seat: number; total: number }
  | { e: 'ended'; winners: number[] };

export type RmAction =
  | { type: 'draw'; from: 'closed' | 'open' }
  | { type: 'discard'; card: RmCard }
  | { type: 'drop' }
  /** Put `card` on the finish slot and show the other 13 in groups. */
  | { type: 'show'; card: RmCard; groups: RmCard[][] };

/* ================= helpers ================= */

const err = (code: string, message: string) => new GameError(code, message);
export const rmSeatOf = (st: RmState, uid: string): number => st.players.findIndex((p) => p.uid === uid);
/** Still in the match (not knocked out of the pool, not left). */
const alive = (p: RmPlayer): boolean => !p.out && !p.left;
const aliveSeats = (st: RmState): number[] => st.players.flatMap((p, i) => (alive(p) ? [i] : []));
const dealSeats = (st: RmState): number[] => st.players.flatMap((p, i) => (p.inDeal ? [i] : []));
function nextSeat(st: RmState, from: number, ok: (p: RmPlayer) => boolean): number {
  const n = st.players.length;
  for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (ok(st.players[i])) return i; }
  return -1;
}
const openTop = (st: RmState): RmCard | null => st.open[st.open.length - 1] ?? null;
const turnDeadline = (now: number, extra = 0) => ({ kind: 'turn' as const, at: now + RM_RULES.turnSeconds * 1000 + extra });
/** The deal animation (13 cards each) runs before the first turn's clock starts. */
export const RM_DEAL_MS = 5200;
function requireAdmin(st: RmState, uid: string): void {
  if (uid !== st.adminUid) throw err('not_admin', 'Only the host can do that.');
}

/* ================= room ================= */

export function rmCreate(o: { admin: { uid: string; name: string; avatar?: number }; now: number; tableSize?: number; mode?: string; pointValue?: number }): RmState {
  const st: RmState = {
    v: 1, kind: 'rummy', adminUid: o.admin.uid, createdAt: o.now,
    tableSize: Math.max(RM_RULES.minPlayers, Math.min(RM_RULES.maxPlayers, Math.floor(o.tableSize ?? 6) || 6)),
    mode: RM_MODES.includes(o.mode as RmMode) ? (o.mode as RmMode) : 'points',
    pointValue: (RM_RULES.pointValues as readonly number[]).includes(Number(o.pointValue)) ? Number(o.pointValue) : 1,
    phase: 'lobby', deal: 0, dealer: 0, turn: -1, step: null, took: null, drawn: null, fresh: false, closed: [], open: [], turned: null, wild: null, dead: [],
    players: [], nextKey: 1, deadline: null, turnAt: o.now, callOff: false, commit: null, deckStr: '', salt: '', result: null, history: [], winners: null,
  };
  rmJoin(st, o.admin.uid, o.admin.name, o.admin.avatar ?? 0, o.now);
  return st;
}

/** Can someone new sit down now? Points rummy: any time (they play from the next deal). Pool: only before it starts. */
export const rmJoinable = (st: RmState): boolean =>
  st.phase !== 'ended' && (st.phase === 'lobby' || st.mode === 'points') && st.players.filter((p) => !p.left).length < st.tableSize && st.players.length < 12;

export function rmJoin(st: RmState, uid: string, name: string, avatar: number, _now: number): { seat: number; events: RmEvent[] } {
  const clean = name.trim().slice(0, 24) || 'Player';
  const av = Number.isInteger(avatar) && avatar >= 0 && avatar < 64 ? avatar : 0;
  const seat = rmSeatOf(st, uid);
  if (seat >= 0) {
    const p = st.players[seat];
    if (p.left) throw err('left_match', 'You left this rummy table, so your seat is closed.');
    p.connected = true;
    p.missed = 0;
    if (!isBotUid(uid)) { p.name = clean; p.avatar = av; }
    return { seat, events: [{ e: 'joined', seat, name: p.name, rejoined: true }] };
  }
  if (st.phase === 'ended') throw err('room_closed', 'This rummy table is over.');
  if (st.phase !== 'lobby' && st.mode !== 'points') throw err('in_progress', 'This pool has already started. You can join the next one.');
  if (!rmJoinable(st)) throw err('room_full', 'This table is full.');
  st.players.push({
    key: st.nextKey++, uid, name: clean, avatar: av, connected: true, hand: [], inDeal: false, dealt: false, turns: 0, missed: 0, outcome: null, points: 0,
    total: 0, out: false, outDeal: null, left: false, coins: RM_RULES.startCoins * st.pointValue, bought: RM_RULES.startCoins * st.pointValue, wins: 0,
  });
  return { seat: st.players.length - 1, events: [{ e: 'joined', seat: st.players.length - 1, name: clean, rejoined: false }] };
}

export function rmSetConnected(st: RmState, uid: string, on: boolean): void {
  const p = st.players[rmSeatOf(st, uid)];
  if (p) p.connected = on;
}

export function rmSetup(st: RmState, uid: string, o: { size?: number; mode?: string; pointValue?: number }): RmEvent[] {
  requireAdmin(st, uid);
  if (st.phase !== 'lobby') throw err('in_progress', 'The table is set up before the first deal.');
  if (o.size !== undefined) {
    const s = Math.floor(Number(o.size)), min = Math.max(RM_RULES.minPlayers, st.players.length);
    if (!(s >= min && s <= RM_RULES.maxPlayers)) throw err('bad_size', `Choose ${min} to ${RM_RULES.maxPlayers} players.`);
    st.tableSize = s;
  }
  if (o.mode !== undefined) {
    if (!RM_MODES.includes(o.mode as RmMode)) throw err('bad_mode', 'Choose Points, Pool 101 or Pool 201.');
    st.mode = o.mode as RmMode;
  }
  if (o.pointValue !== undefined) {
    if (!(RM_RULES.pointValues as readonly number[]).includes(Number(o.pointValue))) throw err('bad_value', 'Choose one of the point values.');
    st.pointValue = Number(o.pointValue);
    for (const p of st.players) p.coins = p.bought = RM_RULES.startCoins * st.pointValue;
  }
  return [{ e: 'setup' }];
}

/** The host ends the match. During a deal it ends when that deal is settled. */
/** The match is over and the host wants another: same room code, same people, fresh scores, back to the waiting room. */
export function rmAgain(st: RmState, uid: string, now: number): RmEvent[] {
  requireAdmin(st, uid);
  if (st.phase !== 'ended') throw err('in_progress', 'This game is not over yet.');
  const coins = RM_RULES.startCoins * st.pointValue;
  st.players = st.players.filter((p) => !p.left).map((p) => ({ ...p, hand: [], inDeal: false, dealt: false, turns: 0, missed: 0, outcome: null, points: 0, total: 0, out: false, outDeal: null, coins, bought: coins, wins: 0 }));
  Object.assign(st, {
    phase: 'lobby', createdAt: now, deal: 0, dealer: 0, turn: -1, step: null, took: null, drawn: null, fresh: false, closed: [], open: [], turned: null, wild: null, dead: [],
    deadline: null, callOff: false, commit: null, deckStr: '', salt: '', result: null, history: [], winners: null,
  } satisfies Partial<RmState>);
  return [{ e: 'setup' }];
}

export function rmCallOff(st: RmState, uid: string): RmEvent[] {
  requireAdmin(st, uid);
  if (st.phase === 'ended' || st.callOff) return [];
  st.callOff = true;
  if (st.phase === 'playing') return [{ e: 'call_off' }];
  if (st.phase === 'lobby') { st.phase = 'ended'; st.winners = []; st.deadline = null; return [{ e: 'ended', winners: [] }]; }
  return finish(st);
}

/** Leave for good. During a deal it counts as a drop. If the host leaves, the next person at the table becomes the host. */
export function rmLeave(st: RmState, uid: string, now: number): RmEvent[] {
  const seat = rmSeatOf(st, uid);
  return seat < 0 ? [] : dropOut(st, seat, now);
}
export function rmRemovePlayer(st: RmState, uid: string, seat: number, now: number): RmEvent[] {
  requireAdmin(st, uid);
  const p = st.players[seat];
  if (!p) throw err('no_player', 'That seat is empty.');
  if (p.uid === st.adminUid) throw err('admin_stays', 'The host can’t be removed.');
  return dropOut(st, seat, now);
}

function dropOut(st: RmState, seat: number, now: number): RmEvent[] {
  const p = st.players[seat];
  if (p.left) return [];
  const ev: RmEvent[] = [{ e: 'left', seat, name: p.name, uid: p.uid }];
  if (st.phase === 'lobby') {
    st.players.splice(seat, 1);
    st.dealer = 0;
  } else {
    p.left = true;
    p.connected = false;
  }
  if (p.uid === st.adminUid) {
    const heir = st.players.findIndex((x) => !x.left && !isBotUid(x.uid));
    if (heir >= 0) { st.adminUid = st.players[heir].uid; ev.push({ e: 'admin', seat: heir }); }
  }
  if (st.phase === 'playing' && p.inDeal) ev.push(...exitDeal(st, seat, 'left', now));
  else if (st.phase === 'reveal' && aliveSeats(st).length < 2) ev.push(...finish(st));
  return ev;
}

/* ================= a deal ================= */

export function rmCanStart(st: RmState, uid: string): boolean {
  if (uid !== st.adminUid || st.callOff) return false;
  if (st.phase === 'lobby') return st.players.length >= RM_RULES.minPlayers;
  return st.phase === 'reveal' && aliveSeats(st).length >= 2;
}

/** Deal from a deck the server shuffled (crypto) and fingerprinted. `uid` null = the between-deals clock ran out. */
export function rmStartDeal(st: RmState, uid: string | null, deck: RmCard[], salt: string, commit: string, now: number): RmEvent[] {
  if (!rmCanStart(st, uid ?? st.adminUid)) {
    if (uid !== null && uid !== st.adminUid) throw err('not_admin', 'Only the host starts the game.');
    if (st.phase === 'lobby') throw err('need_players', `At least ${RM_RULES.minPlayers} players are needed.`);
    throw err('bad_phase', 'A deal is already being played.');
  }
  if (deck.length !== RM_DECK_SIZE || new Set(deck).size !== RM_DECK_SIZE || !deck.every((c) => VALID.has(c))) throw new Error('rmStartDeal: bad deck');
  const ev: RmEvent[] = [];
  st.dealer = st.deal === 0 ? st.players.length - 1 : nextSeat(st, st.dealer, alive);
  st.deal += 1;
  st.phase = 'playing';
  st.result = null;
  st.took = st.drawn = null;
  st.fresh = true;
  st.dead = [];
  st.commit = commit;
  st.salt = salt;
  st.deckStr = deck.join(' ');
  for (const [i, p] of st.players.entries()) {
    p.hand = [];
    p.inDeal = p.dealt = alive(p);
    p.turns = 0;
    p.missed = 0;
    p.outcome = null;
    p.points = 0;
    const need = RM_RULES.maxPoints * st.pointValue;
    if (st.mode === 'points' && p.dealt && p.coins < need) {
      const add = RM_RULES.startCoins * st.pointValue;
      p.coins += add; p.bought += add;
      ev.push({ e: 'refill', seat: i, coins: add });
    }
  }
  const order: number[] = [];
  for (let s = nextSeat(st, st.dealer, (p) => p.inDeal); order.length < dealSeats(st).length; s = nextSeat(st, s, (p) => p.inDeal)) order.push(s);
  let k = 0;
  for (let r = 0; r < RM_RULES.cardsEach; r++) for (const s of order) st.players[s].hand.push(deck[k++]);
  st.turned = deck[k++];
  st.wild = rmWildRank(st.turned);
  st.open = [deck[k++]];
  st.closed = deck.slice(k).reverse();
  st.turn = order[0];
  st.step = 'draw';
  st.turnAt = now;
  st.deadline = turnDeadline(now, RM_DEAL_MS);
  ev.push({ e: 'deal', deal: st.deal, dealer: st.dealer, order, open: st.open[0], turned: st.turned, wild: st.wild! });
  ev.push({ e: 'turn', seat: st.turn });
  return ev;
}

/** May the player on turn take the open pile's top card? */
export function rmOpenAllowed(st: RmState): boolean {
  const top = openTop(st);
  return !!top && (st.fresh || !rmIsJoker(top, st.wild));
}

export function rmAct(st: RmState, uid: string, a: RmAction, now: number, auto = false): RmEvent[] {
  if (st.phase !== 'playing') throw err('bad_phase', 'No deal is being played.');
  const seat = rmSeatOf(st, uid);
  if (seat < 0) throw err('not_seated', 'You are not at this table.');
  if (seat !== st.turn) throw err('not_your_turn', 'Wait for your turn.');
  const me = st.players[seat];
  if (!auto) me.missed = 0;
  switch (a?.type) {
    case 'draw': {
      if (st.step !== 'draw') throw err('discard_now', 'You have drawn already. Discard a card.');
      const ev: RmEvent[] = [];
      let card: RmCard;
      if (a.from === 'open') {
        if (!st.open.length) throw err('empty_open', 'The open pile is empty.');
        if (!rmOpenAllowed(st)) throw err('open_joker', 'A joker on the open pile can’t be picked up.');
        card = st.open.pop()!;
        st.took = card;
      } else if (a.from === 'closed') {
        if (!st.closed.length) {
          const top = st.open.pop();
          st.closed = shuffle([...st.open, ...st.dead]);
          st.open = top ? [top] : [];
          st.dead = [];
          if (!st.closed.length) throw err('empty_closed', 'The closed deck is empty. Take the open card.');
          ev.push({ e: 'reshuffle', count: st.closed.length });
        }
        card = st.closed.pop()!;
        st.took = null;
      } else throw err('bad_draw', 'Draw from the closed deck or the open pile.');
      me.hand.push(card);
      st.drawn = card;
      st.fresh = false;
      st.step = 'discard';
      st.turnAt = now;
      ev.push({ e: 'draw', seat, from: a.from, card: a.from === 'open' ? card : null, auto });
      return ev;
    }
    case 'discard': {
      if (st.step !== 'discard') throw err('draw_first', 'Draw a card first.');
      const card = String(a.card);
      if (!me.hand.includes(card)) throw err('not_your_card', 'You can only discard a card from your hand.');
      if (card === st.took) throw err('same_card', 'You just picked that card. Discard a different one.');
      me.hand = me.hand.filter((c) => c !== card);
      st.open.push(card);
      return [{ e: 'discard', seat, card, auto } as RmEvent].concat(advance(st, now));
    }
    case 'drop': {
      if (st.step !== 'draw') throw err('drop_early', 'You can drop only at the start of your turn, before drawing.');
      return exitDeal(st, seat, me.turns > 0 ? 'middle' : 'drop', now, auto);
    }
    case 'show': {
      if (st.step !== 'discard') throw err('draw_first', 'Draw a card first, then finish.');
      const card = String(a.card);
      const groups = Array.isArray(a.groups) ? a.groups.filter(Array.isArray).map((g) => g.map(String)).filter((g) => g.length) : [];
      const flat = groups.flat();
      if (!me.hand.includes(card)) throw err('not_your_card', 'Put a card from your hand on the finish slot.');
      const rest = me.hand.filter((c) => c !== card);
      if (flat.length !== 13 || new Set(flat).size !== 13 || !flat.every((c) => rest.includes(c))) throw err('bad_groups', 'Show all 13 cards that are left in your hand.');
      const chk = rmCheckShow(groups, st.wild);
      const ev: RmEvent[] = [{ e: 'show', seat, card, ok: chk.ok, why: chk.why }];
      me.hand = rest;
      if (!chk.ok) {
        st.open.push(card);
        return ev.concat(exitDeal(st, seat, 'wrong', now));
      }
      st.dead.push(card);
      return ev.concat(settle(st, seat, 'show', groups));
    }
    default:
      throw err('bad_action', 'Unknown move.');
  }
}

function advance(st: RmState, now: number): RmEvent[] {
  const cur = st.players[st.turn];
  if (cur) cur.turns += 1;
  st.turn = nextSeat(st, st.turn, (p) => p.inDeal);
  st.step = 'draw';
  st.took = st.drawn = null;
  st.turnAt = now;
  st.deadline = turnDeadline(now);
  return [{ e: 'turn', seat: st.turn }];
}

/** A player stops playing this deal: a drop, a wrong show, or leaving the table. */
function exitDeal(st: RmState, seat: number, how: 'drop' | 'middle' | 'wrong' | 'left', now: number, auto = false): RmEvent[] {
  const p = st.players[seat];
  const ev: RmEvent[] = [];
  p.outcome = how;
  p.points = how === 'wrong' ? RM_RULES.maxPoints : rmDropPoints(st.mode, how === 'middle' || (how === 'left' && p.turns > 0));
  if (how !== 'wrong') ev.push({ e: 'drop', seat, middle: p.points === rmDropPoints(st.mode, true), points: p.points, auto });
  p.inDeal = false;
  const wasTurn = st.turn === seat;
  if (how !== 'wrong') { st.dead.push(...p.hand); p.hand = []; }
  const left = dealSeats(st);
  if (left.length === 1) return ev.concat(settle(st, left[0], 'last', null));
  if (how === 'wrong') { st.dead.push(...p.hand); p.hand = []; }
  if (wasTurn) { p.turns -= 1; ev.push(...advance(st, now)); }
  return ev;
}

function settle(st: RmState, winner: number, by: 'show' | 'last', shown: RmCard[][] | null): RmEvent[] {
  const ev: RmEvent[] = [{ e: 'result', winner, by }];
  const w = st.players[winner];
  const hands: RmHandResult[] = [];
  let pot = 0;
  for (const [i, p] of st.players.entries()) {
    if (!p.dealt) continue;
    if (i === winner) continue;
    if (p.outcome === null) {
      const best = rmBest(p.hand, st.wild);
      p.outcome = 'lost';
      p.points = best.points;
      hands.push({ seat: i, outcome: 'lost', groups: best.groups.map((g) => rmTidy(g, st.wild)), loose: best.loose, points: p.points, coins: null });
    } else {
      const best = p.hand.length === 13 ? rmBest(p.hand, st.wild) : null;
      hands.push({ seat: i, outcome: p.outcome, groups: best ? best.groups.map((g) => rmTidy(g, st.wild)) : [], loose: best?.loose ?? [], points: p.points, coins: null });
    }
    if (st.mode === 'points') {
      const c = p.points * st.pointValue;
      p.coins -= c; pot += c;
      hands[hands.length - 1].coins = -c;
    } else p.total += p.points;
  }
  w.outcome = 'won';
  w.points = 0;
  w.wins += 1;
  if (st.mode === 'points') w.coins += pot;
  const wb = shown ? null : rmBest(w.hand.length > 13 ? w.hand.slice(0, 13) : w.hand, st.wild);
  hands.unshift({ seat: winner, outcome: 'won', groups: (shown ?? wb!.groups).map((g) => rmTidy(g, st.wild)), loose: wb?.loose ?? [], points: 0, coins: st.mode === 'points' ? pot : null });
  const out: number[] = [];
  const limit = rmLimit(st.mode);
  if (limit) for (const h of hands) {
    const p = st.players[h.seat];
    if (!p.out && !p.left && p.total >= limit) { p.out = true; p.outDeal = st.deal; out.push(h.seat); ev.push({ e: 'out', seat: h.seat, total: p.total }); }
  }
  hands.sort((a, b) => Number(b.seat === winner) - Number(a.seat === winner) || a.points - b.points);
  st.result = { deal: st.deal, winner, by, turned: st.turned!, wild: st.wild!, hands, out, commit: st.commit ?? '', deck: st.deckStr, salt: st.salt };
  st.history.push({ deal: st.deal, winner, points: st.players.map((p) => (p.dealt ? p.points : null)) });
  if (st.history.length > 200) st.history.shift();
  st.phase = 'reveal';
  st.turn = -1;
  st.step = null;
  st.took = st.drawn = null;
  for (const p of st.players) p.inDeal = false;
  st.deadline = { kind: 'next', at: 0 }; // the caller's clock: set by rmArm
  // nobody makes people watch computer players finish: once the last person is out, the lowest total takes it
  const people = st.players.filter((p) => !p.left && !isBotUid(p.uid));
  if (st.callOff || aliveSeats(st).length < 2 || (people.length > 0 && people.every((p) => p.out))) ev.push(...finish(st));
  return ev;
}

/** After any change: start the between-deals clock (needs the time, which `settle` doesn't have). */
export function rmArm(st: RmState, now: number): void {
  if (st.phase === 'reveal' && st.deadline?.kind === 'next' && st.deadline.at === 0) st.deadline.at = now + RM_RULES.nextSeconds * 1000;
}

/** The match is over: pool = the last player in (or the lowest total); points = whoever is up the most coins. */
function finish(st: RmState): RmEvent[] {
  let pool = aliveSeats(st);
  let winners: number[] = [];
  if (st.deal > 0) {
    if (st.mode === 'points') {
      pool = st.players.flatMap((p, i) => (p.left ? [] : [i]));
      const best = Math.max(...pool.map((i) => st.players[i].coins - st.players[i].bought));
      winners = pool.filter((i) => st.players[i].coins - st.players[i].bought === best);
      if (best <= 0 && pool.length > 1) winners = [];
    } else {
      if (!pool.length && st.result) pool = [st.result.winner];
      const best = Math.min(...pool.map((i) => st.players[i].total));
      winners = pool.filter((i) => st.players[i].total === best);
    }
  }
  st.phase = 'ended';
  st.winners = winners;
  st.turn = -1;
  st.step = null;
  st.deadline = null;
  for (const p of st.players) p.inDeal = false;
  return [{ e: 'ended', winners }];
}

/**
 * The turn clock ran out. Before drawing: the turn is missed (three in a row = middle drop). After drawing: the card
 * just drawn is discarded. Someone who has lost their connection is dropped after their missed turns too.
 */
export function rmOnTurnTimeout(st: RmState, now: number): RmEvent[] {
  if (st.phase !== 'playing' || st.deadline?.kind !== 'turn' || now < st.deadline.at || st.turn < 0) return [];
  const seat = st.turn, p = st.players[seat];
  p.missed += 1;
  const ev: RmEvent[] = [{ e: 'missed', seat, count: p.missed }];
  if (st.step === 'discard') {
    const card = st.drawn && st.drawn !== st.took && p.hand.includes(st.drawn) ? st.drawn : p.hand.filter((c) => c !== st.took).sort((a, b) => rmPoints(b, st.wild) - rmPoints(a, st.wild))[0];
    return ev.concat(rmAct(st, p.uid, { type: 'discard', card }, now, true));
  }
  if (p.missed >= RM_RULES.missedTurns) return ev.concat(exitDeal(st, seat, 'middle', now, true));
  return ev.concat(advance(st, now));
}

/** Everyone was away and someone is back: give the player on turn (or the next deal) a full clock again. */
export function rmResume(st: RmState, now: number): void {
  st.turnAt = now;
  if (st.phase === 'playing') st.deadline = turnDeadline(now);
  else if (st.phase === 'reveal') st.deadline = { kind: 'next', at: now + RM_RULES.nextSeconds * 1000 };
}

/* ================= what each phone sees ================= */

export interface RmSeatView {
  key: number; name: string; avatar: number; bot: boolean; connected: boolean; isAdmin: boolean; isDealer: boolean;
  inDeal: boolean; dealt: boolean; outcome: RmOutcome | null; points: number; cardCount: number; total: number; out: boolean; outDeal: number | null; left: boolean;
  coins: number; net: number; wins: number; missed: number;
}

export interface RmView {
  kind: 'rummy';
  you: number;
  isAdmin: boolean;
  phase: RmPhase;
  mode: RmMode;
  pointValue: number;
  limit: number;
  tableSize: number;
  deal: number;
  dealer: number;
  turn: number;
  step: RmStep | null;
  took: RmCard | null;
  drawn: RmCard | null;
  deadline: RmState['deadline'];
  turnMs: number;
  callOff: boolean;
  players: RmSeatView[];
  hand: RmCard[];
  openTop: RmCard | null;
  /** The last few open cards (public), newest last. */
  openRecent: RmCard[];
  openCount: number;
  closedCount: number;
  turned: RmCard | null;
  wild: string | null;
  result: RmResult | null;
  history: RmState['history'];
  winners: number[] | null;
  commit: string | null;
  options: { drawClosed: boolean; drawOpen: boolean; discard: boolean; drop: number | null; start: boolean };
}

export function rmViewFor(st: RmState, uid: string): RmView {
  const you = rmSeatOf(st, uid);
  const me = st.players[you];
  const mine = st.phase === 'playing' && you >= 0 && st.turn === you;
  return {
    kind: 'rummy', you, isAdmin: uid === st.adminUid, phase: st.phase, mode: st.mode, pointValue: st.pointValue, limit: rmLimit(st.mode), tableSize: st.tableSize,
    deal: st.deal, dealer: st.dealer, turn: st.turn, step: st.step, took: mine ? st.took : null, drawn: mine ? st.drawn : null,
    deadline: st.deadline, turnMs: RM_RULES.turnSeconds * 1000, callOff: st.callOff,
    players: st.players.map((p, i) => ({
      key: p.key, name: p.name, avatar: p.avatar, bot: isBotUid(p.uid), connected: p.connected, isAdmin: p.uid === st.adminUid, isDealer: i === st.dealer && st.deal > 0,
      inDeal: p.inDeal, dealt: p.dealt, outcome: p.outcome, points: p.points, cardCount: p.inDeal ? p.hand.length : 0, total: p.total, out: p.out, outDeal: p.outDeal, left: p.left,
      coins: p.coins, net: p.coins - p.bought, wins: p.wins, missed: p.missed,
    })),
    hand: me && st.phase === 'playing' ? me.hand.slice() : [],
    openTop: openTop(st), openRecent: st.open.slice(-12), openCount: st.open.length, closedCount: st.closed.length, turned: st.turned, wild: st.wild,
    result: st.result, history: st.history.slice(-30), winners: st.winners, commit: st.commit,
    options: {
      drawClosed: mine && st.step === 'draw', drawOpen: mine && st.step === 'draw' && rmOpenAllowed(st), discard: mine && st.step === 'discard',
      drop: mine && st.step === 'draw' ? rmDropPoints(st.mode, me.turns > 0) : null, start: rmCanStart(st, uid),
    },
  };
}

/* ================= computer players ================= */

const RM_BOTS: [string, number][] = [['Lakshmi', 1], ['Ravi', 0], ['Anjali', 5], ['Suresh', 2], ['Kiran', 6], ['Meena', 9], ['Prasad', 4], ['Divya', 7]];
export function rmNewBot(st: RmState): { uid: string; name: string; avatar: number } {
  const used = new Set(st.players.map((p) => p.name));
  const [name, avatar] = RM_BOTS.find(([n, a]) => !used.has(n) && !st.players.some((p) => !p.left && p.avatar === a)) ?? RM_BOTS.find(([n]) => !used.has(n)) ?? [`Player ${st.nextKey}`, st.nextKey % 10];
  return { uid: `${BOT_PREFIX}${st.nextKey}`, name, avatar };
}

/** How promising a loose card is: neighbours in suit and same ranks still in hand. Used to choose what to throw. */
function keepScore(c: RmCard, others: readonly RmCard[], wild: string | null): number {
  if (rmIsJoker(c, wild)) return 100;
  let s = 0;
  for (const o of others) {
    if (o === c || rmIsJoker(o, wild)) continue;
    if (rmRank(o) === rmRank(c) && rmSuit(o) !== rmSuit(c)) s += 3;
    if (rmSuit(o) === rmSuit(c)) { let d = Math.abs(no(o) - no(c)); if (no(o) === 1 || no(c) === 1) d = Math.min(d, 13 - d); if (d === 1) s += 4; else if (d === 2) s += 2.4; }
  }
  return s;
}

/** A computer player's move: from its own cards, the open card and nothing else. */
export function rmBotMove(st: RmState, seat: number, rand: () => number = Math.random): RmAction {
  const me = st.players[seat], wild = st.wild;
  if (st.step === 'draw') {
    const now = rmBest(me.hand, wild);
    if (me.turns === 0) {
      // a hopeless first hand is dropped now and then, like a careful player would
      const jok = me.hand.filter((c) => rmIsJoker(c, wild)).length;
      const pairs = me.hand.reduce((a, c) => a + (keepScore(c, me.hand, wild) >= 4 ? 1 : 0), 0);
      if (now.points >= 80 && jok === 0 && pairs <= 5 && dealSeats(st).length > 2 && rand() < 0.6) return { type: 'drop' };
    }
    const top = openTop(st);
    if (top && rmOpenAllowed(st)) {
      if (rmIsJoker(top, wild)) return { type: 'draw', from: 'open' };
      const withIt = rmBest([...me.hand, top], wild, true);
      if (rand() > 0.25 && withIt.thrown !== top && withIt.points < now.points - 1 && withIt.groups.some((g) => g.includes(top))) return { type: 'draw', from: 'open' };
    }
    return { type: 'draw', from: 'closed' };
  }
  const b = rmBest(me.hand, wild, true);
  if (b.complete && b.thrown && b.thrown !== st.took) return { type: 'show', card: b.thrown, groups: b.groups };
  const grouped = new Set(b.groups.flat());
  const loose = me.hand.filter((c) => !grouped.has(c) && c !== st.took && !rmIsJoker(c, wild));
  const pool = loose.length ? loose : me.hand.filter((c) => c !== st.took && !rmIsJoker(c, wild));
  const from = pool.length ? pool : me.hand.filter((c) => c !== st.took);
  const rest = me.hand.filter((c) => !grouped.has(c));
  // now and then a human-like slip: a loose card that might have been useful
  if (loose.length > 2 && rand() < 0.3) return { type: 'discard', card: loose[Math.floor(rand() * loose.length)] };
  const card = from.reduce((a, c) => (rmPoints(c, wild) * 0.55 - keepScore(c, rest, wild) > rmPoints(a, wild) * 0.55 - keepScore(a, rest, wild) ? c : a), from[0]);
  return { type: 'discard', card };
}

export function rmNextBotTask(st: RmState, now: number, rand: () => number = Math.random, pace = 1): { uid: string; at: number } | null {
  if (st.phase !== 'playing' || st.turn < 0) return null;
  const p = st.players[st.turn];
  if (!p || !isBotUid(p.uid)) return null;
  const dealing = st.fresh && st.step === 'draw' && st.open.length === 1 && st.players.every((x) => x.turns === 0 && x.outcome === null);
  const pause = (st.step === 'draw' ? 800 + rand() * 900 : 900 + rand() * 1500) + (dealing ? RM_DEAL_MS : 0);
  return { uid: p.uid, at: Math.max(now, st.turnAt + pause * pace) };
}

export function rmRunBot(st: RmState, uid: string, now: number, rand: () => number = Math.random): RmEvent[] {
  const seat = rmSeatOf(st, uid);
  if (seat < 0 || st.phase !== 'playing' || st.turn !== seat) return [];
  return rmAct(st, uid, rmBotMove(st, seat, rand), now);
}
