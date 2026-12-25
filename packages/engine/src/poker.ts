/**
 * POKER: game 4 in DANKA CLUB. No-limit Texas Hold'em by the standard card-room rules (Rc, Dec 2026: "take the gaming
 * rules from the best top installed games"). Independent of every other game. Virtual chips only, no cash value.
 *
 * - 2–9 players. Two cards each, five shared cards (flop 3, turn 1, river 1), best five of seven wins.
 * - The dealer button moves one seat clockwise each hand; the next two post the small and big blind. Heads-up, the
 *   button posts the small blind, acts first before the flop and last after it.
 * - A raise must be at least as big as the last full bet or raise. An all-in for less doesn't reopen the betting to
 *   players who have already acted.
 * - All-in players can win only the part of the pot they matched: side pots. Equal hands split a pot; an odd chip goes
 *   to the first winner left of the button.
 * - When nobody can bet any more, the hands are turned face up and the rest of the board is dealt card by card.
 * - Ring game: anyone out of chips can take a free stack. Knockout: no new stacks, the blinds go up every few hands,
 *   the last player with chips wins.
 *
 * Pure TypeScript, no I/O. The server shuffles (crypto) and calls these functions; phones only see `pkViewFor`.
 */
import { cardCode, freshDeck, rankLabel } from './cards';
import { BOT_PREFIX, GameError, isBotUid } from './common';

/* ================= hand ranking ================= */

const RV: Record<string, number> = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
const rv = (c: string): number => RV[c[0]] ?? Number(c[0]);
export const PK_HANDS = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush', 'Royal flush'] as const;

/** Score of the best five of 5–7 cards: higher wins, equal ties. Category × 15^5 + the five ranks that matter. */
export function pkScore(cards: readonly string[]): number {
  const cnt = new Array<number>(15).fill(0);
  const suit: Record<string, number[]> = { s: [], h: [], d: [], c: [] };
  for (const c of cards) { const r = rv(c); cnt[r]++; suit[c[1]].push(r); }
  const enc = (cat: number, ks: number[]) => { let v = cat; for (let i = 0; i < 5; i++) v = v * 15 + (ks[i] ?? 0); return v; };
  const straight = (has: (r: number) => boolean): number => {
    for (let hi = 14; hi >= 5; hi--) { let ok = true; for (let k = 0; k < 5; k++) if (!has(hi - k === 1 ? 14 : hi - k)) { ok = false; break; } if (ok) return hi; }
    return 0;
  };
  let flush: number[] | null = null;
  for (const s of 'shdc') if (suit[s].length >= 5) flush = suit[s];
  if (flush) {
    const f = flush, sf = straight((r) => f.includes(r));
    if (sf) return enc(sf === 14 ? 9 : 8, [sf]);
  }
  let four = 0; const three: number[] = [], two: number[] = [], one: number[] = [];
  for (let r = 14; r >= 2; r--) { const n = cnt[r]; if (n === 4) four = r; else if (n === 3) three.push(r); else if (n === 2) two.push(r); else if (n === 1) one.push(r); }
  if (four) return enc(7, [four, Math.max(three[0] ?? 0, two[0] ?? 0, one[0] ?? 0)]);
  if (three.length && (three.length > 1 || two.length)) return enc(6, [three[0], Math.max(three[1] ?? 0, two[0] ?? 0)]);
  if (flush) return enc(5, flush.slice().sort((a, b) => b - a));
  const st = straight((r) => cnt[r] > 0);
  if (st) return enc(4, [st]);
  if (three.length) return enc(3, [three[0], ...one.slice(0, 2)]);
  if (two.length > 1) return enc(2, [two[0], two[1], Math.max(two[2] ?? 0, one[0] ?? 0)]);
  if (two.length) return enc(1, [two[0], ...one.slice(0, 3)]);
  return enc(0, one.slice(0, 5));
}
export const pkCategory = (score: number): number => Math.floor(score / 15 ** 5);

const plural = (r: number) => (r === 6 ? '6s' : `${{ 14: 'Aces', 13: 'Kings', 12: 'Queens', 11: 'Jacks' }[r] ?? `${r}s`}`);
/** "Two pair, Aces and 8s". */
export function pkDescribe(cards: readonly string[]): string {
  if (cards.length < 2) return '';
  if (cards.length < 5) return rv(cards[0]) === rv(cards[1]) ? `Pair of ${plural(rv(cards[0]))}` : `${rankLabel(Math.max(rv(cards[0]), rv(cards[1])))} high`;
  const s = pkScore(cards), cat = pkCategory(s);
  const k = (i: number) => Math.floor(s / 15 ** (4 - i)) % 15;
  switch (cat) {
    case 9: return 'Royal flush';
    case 8: return `Straight flush, ${rankLabel(k(0))} high`;
    case 7: return `Four ${plural(k(0))}`;
    case 6: return `Full house, ${plural(k(0))} over ${plural(k(1))}`;
    case 5: return `Flush, ${rankLabel(k(0))} high`;
    case 4: return `Straight, ${rankLabel(k(0))} high`;
    case 3: return `Three ${plural(k(0))}`;
    case 2: return `Two pair, ${plural(k(0))} and ${plural(k(1))}`;
    case 1: return `Pair of ${plural(k(0))}`;
    default: return `${rankLabel(k(0))} high`;
  }
}
/** The five cards that make the best hand (to light them up). */
export function pkBestFive(cards: readonly string[]): string[] {
  if (cards.length <= 5) return cards.slice();
  const target = pkScore(cards), n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n || (n === 6 && b === a + 1); b++) {
    const five = cards.filter((_, i) => (n === 6 ? i !== a : i !== a && i !== b));
    if (pkScore(five) === target) return five;
    if (n === 6) break;
  }
  return cards.slice(0, 5);
}

/* ================= rules ================= */

export type PkMode = 'ring' | 'knockout';
export const PK_RULES = {
  minPlayers: 2,
  maxPlayers: 9,
  turnSeconds: 25,
  /** Pause after a hand (longer after a showdown). */
  nextSeconds: 6,
  showdownSeconds: 9,
  /** All-in: time between the board cards. */
  boardMs: 2300,
  /** Small / big blind choices; a stack is 100 big blinds. */
  blinds: [[5, 10], [10, 20], [25, 50], [50, 100]] as readonly (readonly [number, number])[],
  stackBlinds: 100,
  /** Knockout: 50 big blinds to start, blinds up every this many hands. */
  knockoutBlinds: 50,
  levelHands: 8,
  levelFactor: [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 100],
  /** Turns missed in a row before a player is sat out. */
  missedTurns: 2,
} as const;
/** The deal animation runs before the first turn's clock starts. */
export const PK_DEAL_MS = 2200;

/* ================= state ================= */

export type PkPhase = 'lobby' | 'playing' | 'runout' | 'reveal' | 'ended';
export type PkStreet = 'preflop' | 'flop' | 'turn' | 'river';

export interface PkPlayer {
  key: number;
  uid: string;
  name: string;
  avatar: number;
  connected: boolean;
  chips: number;
  /** Chips taken in all (first stack + refills), so chips − bought = up or down. */
  bought: number;
  cards: string[];
  /** Dealt into this hand. */
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  /** Put in on this street / in the whole hand. */
  bet: number;
  total: number;
  acted: boolean;
  /** May still raise on this street (false after a short all-in when they had already acted). */
  canRaise: boolean;
  last: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin' | 'sb' | 'bb' | null;
  sitOut: boolean;
  missed: number;
  left: boolean;
  /** Knockout: finished in this place. */
  place: number | null;
  shown: boolean;
  hands: number;
  won: number;
}

export interface PkPotResult { amount: number; winners: number[]; share: Record<number, number>; name: string }
export interface PkResult {
  hand: number;
  /** showdown = hands compared; folds = everyone else folded. */
  by: 'showdown' | 'folds';
  pots: PkPotResult[];
  /** Won by each seat (after returning uncalled chips). */
  won: Record<number, number>;
  hands: { seat: number; cards: string[]; name: string; five: string[]; category: number }[];
  board: string[];
  top: number;
  category: number;
  commit: string;
  deck: string;
  salt: string;
}

export interface PkState {
  v: 1;
  kind: 'poker';
  adminUid: string;
  createdAt: number;
  tableSize: number;
  mode: PkMode;
  baseBlinds: [number, number];
  phase: PkPhase;
  hand: number;
  dealer: number;
  sb: number;
  bb: number;
  blinds: [number, number];
  street: PkStreet;
  board: string[];
  deck: string[];
  turn: number;
  /** Highest bet on this street, and the size of the last full bet or raise. */
  toMatch: number;
  minRaise: number;
  players: PkPlayer[];
  nextKey: number;
  deadline: { kind: 'turn' | 'board' | 'next'; at: number } | null;
  turnAt: number;
  callOff: boolean;
  commit: string | null;
  deckStr: string;
  salt: string;
  result: PkResult | null;
  winners: number[] | null;
  history: { hand: number; winners: string[]; amount: number; name: string }[];
}

export type PkEvent =
  | { e: 'joined'; seat: number; name: string; rejoined: boolean }
  | { e: 'left'; seat: number; name: string; uid: string }
  | { e: 'admin'; seat: number }
  | { e: 'setup' }
  | { e: 'call_off' }
  | { e: 'hand'; hand: number; dealer: number; sb: number; bb: number; order: number[]; blinds: [number, number]; levelUp: boolean }
  | { e: 'act'; seat: number; act: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'; put: number; bet: number; auto: boolean }
  | { e: 'collect'; pot: number }
  | { e: 'street'; street: PkStreet; cards: string[] }
  | { e: 'turn'; seat: number }
  | { e: 'faceup'; hands: { seat: number; cards: string[] }[] }
  | { e: 'refund'; seat: number; amount: number }
  | { e: 'result'; by: 'showdown' | 'folds'; top: number; category: number }
  | { e: 'show'; seat: number; cards: string[] }
  | { e: 'refill'; seat: number; chips: number }
  | { e: 'sitout'; seat: number; on: boolean; auto: boolean }
  | { e: 'bust'; seat: number; place: number }
  | { e: 'ended'; winners: number[] };

export type PkAction =
  | { type: 'fold' } | { type: 'check' } | { type: 'call' }
  /** Bet or raise so that your chips on this street total `to`. */
  | { type: 'raise'; to: number }
  | { type: 'allin' }
  /** Between hands: show your folded or unseen cards; take a new free stack (ring game). */
  | { type: 'show' } | { type: 'refill' }
  | { type: 'sitout'; on: boolean };

/* ================= helpers ================= */

const err = (code: string, message: string) => new GameError(code, message);
export const pkSeatOf = (st: PkState, uid: string): number => st.players.findIndex((p) => p.uid === uid);
const requireAdmin = (st: PkState, uid: string) => { if (uid !== st.adminUid) throw err('not_admin', 'Only the host can do that.'); };
const live = (p: PkPlayer) => p.inHand && !p.folded;
const seatsWhere = (st: PkState, ok: (p: PkPlayer) => boolean) => st.players.flatMap((p, i) => (ok(p) ? [i] : []));
function nextSeat(st: PkState, from: number, ok: (p: PkPlayer) => boolean): number {
  const n = st.players.length;
  for (let k = 1; k <= n; k++) { const i = (((from + k) % n) + n) % n; if (ok(st.players[i])) return i; }
  return -1;
}
const canPlay = (p: PkPlayer) => !p.left && !p.sitOut && p.chips > 0;
export const pkPot = (st: PkState): number => st.players.reduce((a, p) => a + p.total, 0);
const stackFor = (st: PkState) => st.baseBlinds[1] * (st.mode === 'knockout' ? PK_RULES.knockoutBlinds : PK_RULES.stackBlinds);
export function pkLevel(st: Pick<PkState, 'mode' | 'baseBlinds'>, hand: number): [number, number] {
  if (st.mode !== 'knockout') return [st.baseBlinds[0], st.baseBlinds[1]];
  const f = PK_RULES.levelFactor, k = f[Math.min(f.length - 1, Math.floor((Math.max(1, hand) - 1) / PK_RULES.levelHands))];
  const sb = Math.max(1, Math.round(st.baseBlinds[0] * k));
  return [sb, sb * 2];
}

/* ================= room ================= */

export function pkCreate(o: { admin: { uid: string; name: string; avatar?: number }; now: number; tableSize?: number; mode?: string; blind?: number }): PkState {
  const b = PK_RULES.blinds.find((x) => x[1] === Number(o.blind)) ?? PK_RULES.blinds[0];
  const st: PkState = {
    v: 1, kind: 'poker', adminUid: o.admin.uid, createdAt: o.now, tableSize: Math.max(2, Math.min(9, Math.floor(o.tableSize ?? 9) || 9)),
    mode: o.mode === 'knockout' ? 'knockout' : 'ring', baseBlinds: [b[0], b[1]], phase: 'lobby', hand: 0, dealer: -1, sb: -1, bb: -1, blinds: [b[0], b[1]],
    street: 'preflop', board: [], deck: [], turn: -1, toMatch: 0, minRaise: b[1], players: [], nextKey: 1, deadline: null, turnAt: o.now, callOff: false,
    commit: null, deckStr: '', salt: '', result: null, winners: null, history: [],
  };
  pkJoin(st, o.admin.uid, o.admin.name, o.admin.avatar ?? 0, o.now);
  return st;
}

export const pkJoinable = (st: PkState): boolean =>
  st.phase !== 'ended' && (st.phase === 'lobby' || st.mode === 'ring') && st.players.filter((p) => !p.left).length < st.tableSize;

export function pkJoin(st: PkState, uid: string, name: string, avatar: number, _now: number): { seat: number; events: PkEvent[] } {
  const clean = name.trim().slice(0, 24) || 'Player';
  const av = Number.isInteger(avatar) && avatar >= 0 && avatar < 64 ? avatar : 0;
  const seat = pkSeatOf(st, uid);
  if (seat >= 0) {
    const p = st.players[seat];
    if (p.left) throw err('left_match', 'You left this poker table, so your seat is closed.');
    p.connected = true;
    const ev: PkEvent[] = [{ e: 'joined', seat, name: p.name, rejoined: true }];
    if (!isBotUid(uid)) { p.name = clean; p.avatar = av; }
    if (p.sitOut && p.missed >= PK_RULES.missedTurns) { p.sitOut = false; ev.push({ e: 'sitout', seat, on: false, auto: true }); }
    p.missed = 0;
    return { seat, events: ev };
  }
  if (st.phase === 'ended') throw err('room_closed', 'This poker table is over.');
  if (st.phase !== 'lobby' && st.mode !== 'ring') throw err('in_progress', 'This knockout has already started. You can join the next one.');
  if (!pkJoinable(st)) throw err('room_full', 'This table is full.');
  const chips = stackFor(st);
  const p: PkPlayer = {
    key: st.nextKey++, uid, name: clean, avatar: av, connected: true, chips, bought: chips, cards: [], inHand: false, folded: false, allIn: false, bet: 0, total: 0,
    acted: false, canRaise: true, last: null, sitOut: false, missed: 0, left: false, place: null, shown: false, hands: 0, won: 0,
  };
  // take over the seat of someone who left (their chips are gone from play), but never in the middle of a hand they were in
  const free = st.phase === 'lobby' ? -1 : st.players.findIndex((x) => x.left && !x.inHand);
  if (free >= 0) { st.players[free] = p; return { seat: free, events: [{ e: 'joined', seat: free, name: clean, rejoined: false }] }; }
  if (st.players.length >= PK_RULES.maxPlayers) throw err('room_full', 'This table is full for now. Try again after this hand.');
  st.players.push(p);
  return { seat: st.players.length - 1, events: [{ e: 'joined', seat: st.players.length - 1, name: clean, rejoined: false }] };
}

export function pkSetConnected(st: PkState, uid: string, on: boolean): void {
  const p = st.players[pkSeatOf(st, uid)];
  if (p) p.connected = on;
}

export function pkSetup(st: PkState, uid: string, o: { size?: number; mode?: string; blind?: number }): PkEvent[] {
  requireAdmin(st, uid);
  if (st.phase !== 'lobby') throw err('in_progress', 'The table is set up before the first hand.');
  if (o.size !== undefined) {
    const s = Math.floor(Number(o.size)), min = Math.max(2, st.players.length);
    if (!(s >= min && s <= PK_RULES.maxPlayers)) throw err('bad_size', `Choose ${min} to ${PK_RULES.maxPlayers} players.`);
    st.tableSize = s;
  }
  if (o.mode !== undefined) {
    if (o.mode !== 'ring' && o.mode !== 'knockout') throw err('bad_mode', 'Choose Ring game or Knockout.');
    st.mode = o.mode;
  }
  if (o.blind !== undefined) {
    const b = PK_RULES.blinds.find((x) => x[1] === Number(o.blind));
    if (!b) throw err('bad_blinds', 'Choose one of the blinds.');
    st.baseBlinds = [b[0], b[1]];
  }
  st.blinds = [st.baseBlinds[0], st.baseBlinds[1]];
  for (const p of st.players) p.chips = p.bought = stackFor(st);
  return [{ e: 'setup' }];
}

/** The table is over and the host wants another: same room code, same people, fresh chips, back to the waiting room. */
export function pkAgain(st: PkState, uid: string, now: number): PkEvent[] {
  requireAdmin(st, uid);
  if (st.phase !== 'ended') throw err('in_progress', 'This game is not over yet.');
  const chips = stackFor(st);
  st.players = st.players.filter((p) => !p.left).map((p) => ({
    ...p, chips, bought: chips, cards: [], inHand: false, folded: false, allIn: false, bet: 0, total: 0, acted: false, canRaise: true, last: null, sitOut: false, missed: 0,
    place: null, shown: false, hands: 0, won: 0,
  }));
  Object.assign(st, {
    phase: 'lobby', createdAt: now, hand: 0, dealer: -1, sb: -1, bb: -1, blinds: [st.baseBlinds[0], st.baseBlinds[1]], street: 'preflop', board: [], deck: [], turn: -1, toMatch: 0,
    minRaise: st.baseBlinds[1], deadline: null, callOff: false, commit: null, deckStr: '', salt: '', result: null, winners: null, history: [],
  } satisfies Partial<PkState>);
  return [{ e: 'setup' }];
}

export function pkCallOff(st: PkState, uid: string): PkEvent[] {
  requireAdmin(st, uid);
  if (st.phase === 'ended' || st.callOff) return [];
  st.callOff = true;
  if (st.phase === 'playing' || st.phase === 'runout') return [{ e: 'call_off' }];
  return finish(st);
}

export function pkLeave(st: PkState, uid: string, now: number): PkEvent[] {
  const seat = pkSeatOf(st, uid);
  return seat < 0 ? [] : dropOut(st, seat, now);
}
export function pkRemovePlayer(st: PkState, uid: string, seat: number, now: number): PkEvent[] {
  requireAdmin(st, uid);
  const p = st.players[seat];
  if (!p) throw err('no_player', 'That seat is empty.');
  if (p.uid === st.adminUid) throw err('admin_stays', 'The host can’t be removed.');
  return dropOut(st, seat, now);
}

function dropOut(st: PkState, seat: number, now: number): PkEvent[] {
  const p = st.players[seat];
  if (p.left) return [];
  const ev: PkEvent[] = [{ e: 'left', seat, name: p.name, uid: p.uid }];
  if (st.phase === 'lobby') st.players.splice(seat, 1);
  else { p.left = true; p.connected = false; }
  if (p.uid === st.adminUid) {
    const heir = st.players.findIndex((x) => !x.left && !isBotUid(x.uid));
    if (heir >= 0) { st.adminUid = st.players[heir].uid; ev.push({ e: 'admin', seat: heir }); }
  }
  if (st.phase === 'playing' && live(p) && !p.allIn) {
    p.folded = true;
    p.last = 'fold';
    ev.push({ e: 'act', seat, act: 'fold', put: 0, bet: p.bet, auto: true });
    if (seatsWhere(st, live).length < 2) return ev.concat(byFolds(st, now));
    if (st.turn === seat) ev.push(...proceed(st, now));
    else if (bettingDone(st)) ev.push(...closeStreet(st, now));
  } else if (st.phase === 'reveal' && st.mode === 'knockout' && seatsWhere(st, (x) => !x.left && x.chips > 0).length < 2) ev.push(...finish(st));
  return ev;
}

/* ================= a hand ================= */

export function pkCanStart(st: PkState, uid: string): boolean {
  if (uid !== st.adminUid || st.callOff) return false;
  return (st.phase === 'lobby' || st.phase === 'reveal') && seatsWhere(st, canPlay).length >= 2;
}
/** Between hands: is there a hand to deal? (Otherwise the table waits for someone to sit back in or take chips.) */
export const pkReady = (st: PkState): boolean => st.phase === 'reveal' && !st.callOff && seatsWhere(st, canPlay).length >= 2;

export function pkStartHand(st: PkState, uid: string | null, deck: string[], salt: string, commit: string, now: number): PkEvent[] {
  if (!pkCanStart(st, uid ?? st.adminUid)) {
    if (uid !== null && uid !== st.adminUid) throw err('not_admin', 'Only the host starts the game.');
    if (st.phase !== 'lobby' && st.phase !== 'reveal') throw err('bad_phase', 'A hand is already being played.');
    throw err('need_players', 'At least 2 players with chips are needed.');
  }
  if (deck.length !== 52 || new Set(deck).size !== 52) throw new Error('pkStartHand: bad deck');
  const prev = st.blinds[1];
  st.hand += 1;
  st.blinds = pkLevel(st, st.hand);
  st.phase = 'playing';
  st.street = 'preflop';
  st.board = [];
  st.result = null;
  st.commit = commit;
  st.salt = salt;
  st.deckStr = deck.join(' ');
  for (const p of st.players) {
    p.cards = []; p.inHand = canPlay(p); p.folded = false; p.allIn = false; p.bet = 0; p.total = 0; p.acted = false; p.canRaise = true; p.last = null; p.shown = false;
    if (p.inHand) p.hands += 1;
  }
  const inHand = (p: PkPlayer) => p.inHand;
  const n = seatsWhere(st, inHand).length;
  st.dealer = st.dealer < 0 ? seatsWhere(st, inHand)[0] : nextSeat(st, st.dealer, inHand);
  st.sb = n === 2 ? st.dealer : nextSeat(st, st.dealer, inHand);
  st.bb = nextSeat(st, st.sb, inHand);
  const order: number[] = [];
  for (let s = st.sb; order.length < n; s = nextSeat(st, s, inHand)) order.push(s);
  let k = 0;
  for (let r = 0; r < 2; r++) for (const s of order) st.players[s].cards.push(deck[k++]);
  st.deck = deck.slice(k);
  const [sb, bb] = st.blinds;
  put(st.players[st.sb], sb); st.players[st.sb].last = 'sb';
  put(st.players[st.bb], bb); st.players[st.bb].last = 'bb';
  st.toMatch = bb;
  st.minRaise = bb;
  const ev: PkEvent[] = [{ e: 'hand', hand: st.hand, dealer: st.dealer, sb: st.sb, bb: st.bb, order, blinds: st.blinds, levelUp: st.hand > 1 && bb > prev }];
  st.turn = st.bb;
  ev.push(...proceed(st, now, PK_DEAL_MS));
  return ev;
}

function put(p: PkPlayer, amount: number): number {
  const a = Math.max(0, Math.min(amount, p.chips));
  p.chips -= a; p.bet += a; p.total += a;
  if (p.chips === 0) p.allIn = true;
  return a;
}
const canAct = (p: PkPlayer) => live(p) && !p.allIn;
/** Everyone who can still act has acted and matched the bet. */
const bettingDone = (st: PkState): boolean => {
  const able = seatsWhere(st, canAct);
  if (able.some((s) => st.players[s].bet < st.toMatch)) return false;
  if (able.length <= 1 && seatsWhere(st, live).length > 1) return true; // nobody left to bet against
  return able.every((s) => st.players[s].acted);
};

function proceed(st: PkState, now: number, extra = 0): PkEvent[] {
  if (bettingDone(st)) return closeStreet(st, now, extra);
  st.turn = nextSeat(st, st.turn, (p) => canAct(p) && (!p.acted || p.bet < st.toMatch));
  st.turnAt = now + extra;
  st.deadline = { kind: 'turn', at: now + extra + PK_RULES.turnSeconds * 1000 };
  return [{ e: 'turn', seat: st.turn }];
}

/** What the player on turn may do. */
export function pkOptions(st: PkState, seat: number): { toCall: number; canCheck: boolean; minTo: number; maxTo: number; canRaise: boolean } | null {
  const p = st.players[seat];
  if (st.phase !== 'playing' || st.turn !== seat || !p) return null;
  const toCall = Math.min(p.chips, st.toMatch - p.bet);
  // raising past what every opponent could ever call is pointless: cap at the biggest opposing stack
  const others = seatsWhere(st, (x) => live(x) && x !== p).map((s) => st.players[s].bet + st.players[s].chips);
  const maxTo = Math.min(p.bet + p.chips, Math.max(st.toMatch, ...others));
  const canRaise = p.canRaise && p.chips > toCall && maxTo > st.toMatch;
  return { toCall, canCheck: toCall === 0, minTo: Math.min(maxTo, st.toMatch + st.minRaise), maxTo, canRaise };
}

export function pkAct(st: PkState, uid: string, a: PkAction, now: number, auto = false): PkEvent[] {
  const seat = pkSeatOf(st, uid);
  if (seat < 0) throw err('not_seated', 'You are not at this table.');
  const p = st.players[seat];
  if (p.left) throw err('left_match', 'You left this table.');
  if (a?.type === 'sitout') {
    const on = !!a.on;
    p.sitOut = on;
    if (!on) p.missed = 0;
    return [{ e: 'sitout', seat, on, auto: false }];
  }
  if (a?.type === 'refill') {
    if (st.mode !== 'ring') throw err('no_refill', 'No new stacks in a knockout.');
    if (p.chips > 0 || (live(p) && (st.phase === 'playing' || st.phase === 'runout'))) throw err('has_chips', 'You can take a new stack when you are out of chips.');
    const c = stackFor(st);
    p.chips = c; p.bought += c; p.sitOut = false; p.allIn = false;
    return [{ e: 'refill', seat, chips: c }];
  }
  if (a?.type === 'show') {
    if (st.phase !== 'reveal' || p.cards.length !== 2 || p.shown) throw err('cant_show', 'You can show your cards after the hand.');
    p.shown = true;
    return [{ e: 'show', seat, cards: p.cards.slice() }];
  }
  if (st.phase !== 'playing') throw err('bad_phase', 'Wait for the next hand.');
  if (seat !== st.turn) throw err('not_your_turn', 'Wait for your turn.');
  const o = pkOptions(st, seat)!;
  if (!auto) p.missed = 0;
  const ev: PkEvent[] = [];
  const act = (kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin', amount: number) => {
    p.acted = true;
    p.last = kind;
    ev.push({ e: 'act', seat, act: kind, put: amount, bet: p.bet, auto });
  };
  switch (a?.type) {
    case 'fold':
      p.folded = true;
      act('fold', 0);
      if (seatsWhere(st, live).length === 1) return ev.concat(byFolds(st, now));
      break;
    case 'check':
      if (!o.canCheck) throw err('cant_check', `There is a bet of ${o.toCall} to call.`);
      act('check', 0);
      break;
    case 'call': {
      if (o.canCheck) throw err('nothing_to_call', 'Nothing to call: you can check.');
      const x = put(p, st.toMatch - p.bet);
      act(p.allIn ? 'allin' : 'call', x);
      break;
    }
    case 'allin':
    case 'raise': {
      const all = p.bet + p.chips;
      let to = a.type === 'allin' ? all : Math.floor(Number(a.to));
      if (!Number.isFinite(to)) throw err('bad_amount', 'Choose how much to raise.');
      if (a.type === 'allin' && all <= st.toMatch) { const x = put(p, p.chips); act('allin', x); break; }
      if (!o.canRaise) {
        if (a.type === 'allin' && !o.canCheck) { const x = put(p, st.toMatch - p.bet); act(p.allIn ? 'allin' : 'call', x); break; }
        throw err('cant_raise', p.canRaise ? 'Nobody left to raise against.' : 'You can only call or fold: the last all-in was less than a full raise.');
      }
      to = Math.min(to, o.maxTo);
      if (to < o.minTo) throw err('raise_too_small', `The smallest raise is to ${o.minTo}.`);
      const opening = st.toMatch === 0, size = to - st.toMatch, full = size >= st.minRaise;
      const x = put(p, to - p.bet);
      for (const q of st.players) if (q !== p && canAct(q)) {
        if (full) { q.acted = false; q.canRaise = true; }
        else if (q.acted) q.canRaise = false; // a short all-in doesn't reopen the betting
      }
      if (full) st.minRaise = size;
      st.toMatch = to;
      act(p.allIn ? 'allin' : opening ? 'bet' : 'raise', x);
      break;
    }
    default:
      throw err('bad_action', 'Unknown move.');
  }
  return ev.concat(proceed(st, now));
}

/** Chips nobody could match go back to the player who put them in. */
function refundUncalled(st: PkState): PkEvent[] {
  const bets = st.players.map((p, i) => ({ i, t: p.inHand ? p.total : 0 })).sort((a, b) => b.t - a.t);
  const extra = bets[0].t - (bets[1]?.t ?? 0);
  const p = st.players[bets[0].i];
  if (extra <= 0) return [];
  p.total -= extra; p.bet = Math.max(0, p.bet - extra); p.chips += extra;
  if (p.chips > 0) p.allIn = false;
  return [{ e: 'refund', seat: bets[0].i, amount: extra }];
}

const NEXT: Record<PkStreet, PkStreet | null> = { preflop: 'flop', flop: 'turn', turn: 'river', river: null };

/** The betting round is over: next street, a face-up run-out when nobody can bet, or the showdown. */
function closeStreet(st: PkState, now: number, extra = 0): PkEvent[] {
  const ev: PkEvent[] = [];
  const noMore = seatsWhere(st, canAct).length <= 1;
  if (noMore || st.street === 'river') ev.push(...refundUncalled(st));
  if (st.players.some((p) => p.bet > 0)) ev.push({ e: 'collect', pot: pkPot(st) });
  for (const p of st.players) { p.bet = 0; p.acted = false; p.canRaise = true; if (p.last !== 'fold' && p.last !== 'allin') p.last = null; }
  st.toMatch = 0;
  st.minRaise = st.blinds[1];
  if (st.street === 'river') return ev.concat(showdown(st, now));
  if (noMore) {
    st.phase = 'runout';
    st.turn = -1;
    ev.push({ e: 'faceup', hands: seatsWhere(st, live).map((s) => ({ seat: s, cards: st.players[s].cards.slice() })) });
    st.deadline = { kind: 'board', at: now + extra + PK_RULES.boardMs };
    return ev;
  }
  ev.push(dealStreet(st));
  st.turn = st.dealer;
  return ev.concat(proceed(st, now, 700));
}

function dealStreet(st: PkState): PkEvent {
  const s = NEXT[st.street]!;
  st.deck.shift(); // burn a card, as a dealer does
  const cards = st.deck.splice(0, s === 'flop' ? 3 : 1);
  st.board.push(...cards);
  st.street = s;
  return { e: 'street', street: s, cards };
}

/** All-in: the next board card(s), then the showdown after the river. */
export function pkOnBoard(st: PkState, now: number): PkEvent[] {
  if (st.phase !== 'runout' || st.deadline?.kind !== 'board' || now < st.deadline.at) return [];
  if (st.street === 'river') return showdown(st, now);
  const ev = [dealStreet(st)];
  st.deadline = { kind: 'board', at: now + PK_RULES.boardMs };
  return ev;
}

/** The main pot and side pots, from what each player put in. */
export function pkPots(st: PkState): { amount: number; seats: number[] }[] {
  const levels = [...new Set(seatsWhere(st, live).map((s) => st.players[s].total))].filter((x) => x > 0).sort((a, b) => a - b);
  const pots: { amount: number; seats: number[] }[] = [];
  let prev = 0;
  for (const l of levels) {
    const amount = st.players.reduce((a, p) => a + Math.max(0, Math.min(p.total, l) - prev), 0);
    if (amount > 0) pots.push({ amount, seats: seatsWhere(st, (p) => live(p) && p.total >= l) });
    prev = l;
  }
  // chips folded above the last live level belong to the last pot
  const rest = st.players.reduce((a, p) => a + Math.max(0, p.total - prev), 0);
  if (rest > 0 && pots.length) pots[pots.length - 1].amount += rest;
  return pots;
}

function showdown(st: PkState, now: number): PkEvent[] {
  const seats = seatsWhere(st, live);
  const hands = seats.map((s) => {
    const all = [...st.players[s].cards, ...st.board], score = pkScore(all);
    return { seat: s, score, cards: st.players[s].cards.slice(), name: pkDescribe(all), five: pkBestFive(all), category: pkCategory(score) };
  });
  const won: Record<number, number> = {};
  const pots: PkPotResult[] = pkPots(st).map((pot) => {
    const inPot = hands.filter((h) => pot.seats.includes(h.seat));
    const best = Math.max(...inPot.map((h) => h.score));
    const winners = inPot.filter((h) => h.score === best).map((h) => h.seat);
    // odd chips go one each to the first winners left of the button
    const n = st.players.length, order = winners.slice().sort((a, b) => ((a - st.dealer - 1 + n * 2) % n) - ((b - st.dealer - 1 + n * 2) % n));
    const base = Math.floor(pot.amount / winners.length);
    let odd = pot.amount - base * winners.length;
    const share: Record<number, number> = {};
    for (const s of order) { share[s] = base + (odd-- > 0 ? 1 : 0); won[s] = (won[s] ?? 0) + share[s]; }
    return { amount: pot.amount, winners, share, name: inPot.find((h) => h.score === best)!.name };
  });
  return endHand(st, now, 'showdown', pots, won, hands.sort((a, b) => b.score - a.score).map(({ score: _s, ...h }) => h));
}

function byFolds(st: PkState, now: number): PkEvent[] {
  const ev = refundUncalled(st);
  if (st.players.some((p) => p.bet > 0)) ev.push({ e: 'collect', pot: pkPot(st) });
  const w = seatsWhere(st, live)[0];
  const amount = pkPot(st);
  return ev.concat(endHand(st, now, 'folds', [{ amount, winners: [w], share: { [w]: amount }, name: '' }], { [w]: amount }, []));
}

function endHand(st: PkState, now: number, by: 'showdown' | 'folds', pots: PkPotResult[], won: Record<number, number>, hands: PkResult['hands']): PkEvent[] {
  for (const [s, x] of Object.entries(won)) { st.players[Number(s)].chips += x; st.players[Number(s)].won += 1; }
  const top = Number(Object.entries(won).sort((a, b) => b[1] - a[1])[0][0]);
  const category = hands.find((h) => h.seat === top)?.category ?? -1;
  st.result = { hand: st.hand, by, pots, won, hands, board: st.board.slice(), top, category, commit: st.commit ?? '', deck: st.deckStr, salt: st.salt };
  st.history.push({ hand: st.hand, winners: Object.keys(won).map((s) => st.players[Number(s)].name), amount: pots.reduce((a, p) => a + p.amount, 0), name: hands.find((h) => h.seat === top)?.name ?? 'Everyone folded' });
  if (st.history.length > 40) st.history.shift();
  const ev: PkEvent[] = [{ e: 'result', by, top, category }];
  // chips are paid out: nothing is left in the middle
  const totals = st.players.map((p) => p.total);
  for (const p of st.players) { p.total = 0; p.bet = 0; p.allIn = false; if (by === 'showdown' && live(p)) p.shown = true; }
  st.phase = 'reveal';
  st.turn = -1;
  st.toMatch = 0;
  st.deadline = { kind: 'next', at: now + (by === 'showdown' ? PK_RULES.showdownSeconds : PK_RULES.nextSeconds) * 1000 };
  if (st.mode === 'knockout') {
    const inGame = seatsWhere(st, (p) => !p.left && p.chips > 0).length;
    // several knocked out at once: whoever started the hand with more chips finishes higher
    const bust = seatsWhere(st, (p) => p.inHand && p.chips === 0 && p.place === null).sort((a, b) => totals[b] - totals[a]);
    bust.forEach((s, i) => { st.players[s].place = inGame + 1 + i; ev.push({ e: 'bust', seat: s, place: inGame + 1 + i }); });
    // nobody makes people watch computer players finish: once the last person is out, the biggest stack takes it
    const people = st.players.filter((p) => !p.left && !isBotUid(p.uid));
    if (inGame < 2 || (people.length > 0 && people.every((p) => p.chips === 0))) return ev.concat(finish(st));
  }
  if (st.callOff) ev.push(...finish(st));
  return ev;
}

function finish(st: PkState): PkEvent[] {
  let winners: number[] = [];
  if (st.hand > 0) {
    const pool = seatsWhere(st, (p) => !p.left);
    const val = (i: number) => (st.mode === 'ring' ? st.players[i].chips - st.players[i].bought : st.players[i].chips);
    const best = Math.max(...pool.map(val));
    winners = pool.filter((i) => val(i) === best);
    if (st.mode === 'ring' && best <= 0) winners = [];
    if (st.mode === 'knockout') pool.filter((i) => st.players[i].place === null).sort((a, b) => val(b) - val(a)).forEach((i, k, all) => { st.players[i].place = 1 + all.findIndex((j) => val(j) === val(i)); });
  }
  st.phase = 'ended';
  st.winners = winners;
  st.turn = -1;
  st.deadline = null;
  return [{ e: 'ended', winners }];
}

/** The turn clock ran out: check if possible, otherwise fold. Two in a row and the player is sat out. */
export function pkOnTurnTimeout(st: PkState, now: number): PkEvent[] {
  if (st.phase !== 'playing' || st.deadline?.kind !== 'turn' || now < st.deadline.at || st.turn < 0) return [];
  const seat = st.turn, p = st.players[seat];
  p.missed += 1;
  const o = pkOptions(st, seat)!;
  const ev: PkEvent[] = [];
  if (p.missed >= PK_RULES.missedTurns && !p.sitOut) { p.sitOut = true; ev.push({ e: 'sitout', seat, on: true, auto: true }); }
  return ev.concat(pkAct(st, p.uid, { type: o.canCheck ? 'check' : 'fold' }, now, true));
}

/** Everyone was away and someone is back: a full clock again. */
export function pkResume(st: PkState, now: number): void {
  st.turnAt = now;
  if (st.phase === 'playing') st.deadline = { kind: 'turn', at: now + PK_RULES.turnSeconds * 1000 };
  else if (st.phase === 'runout') st.deadline = { kind: 'board', at: now + PK_RULES.boardMs };
  else if (st.phase === 'reveal') st.deadline = { kind: 'next', at: now + PK_RULES.nextSeconds * 1000 };
}

/* ================= what each phone sees ================= */

export interface PkSeatView {
  key: number; name: string; avatar: number; bot: boolean; connected: boolean; isAdmin: boolean; chips: number; net: number;
  inHand: boolean; folded: boolean; allIn: boolean; bet: number; total: number; last: PkPlayer['last']; sitOut: boolean; left: boolean; place: number | null; hands: number; won: number;
  /** Face up for everyone (all-in, showdown, or shown by choice); otherwise null. */
  cards: string[] | null;
}

export interface PkView {
  kind: 'poker';
  you: number;
  isAdmin: boolean;
  phase: PkPhase;
  mode: PkMode;
  tableSize: number;
  baseBlinds: [number, number];
  blinds: [number, number];
  nextLevelIn: number | null;
  stack: number;
  hand: number;
  dealer: number;
  sb: number;
  bb: number;
  street: PkStreet;
  board: string[];
  pot: number;
  /** Pots already collected in the middle (bets still in front of players not included). */
  collected: number;
  pots: { amount: number; seats: number[] }[];
  turn: number;
  toMatch: number;
  deadline: PkState['deadline'];
  turnMs: number;
  callOff: boolean;
  players: PkSeatView[];
  cards: string[];
  handName: string;
  result: PkResult | null;
  winners: number[] | null;
  history: PkState['history'];
  commit: string | null;
  options: {
    act: ReturnType<typeof pkOptions>;
    start: boolean; show: boolean; refill: boolean;
  };
}

export function pkViewFor(st: PkState, uid: string): PkView {
  const you = pkSeatOf(st, uid);
  const me = st.players[you];
  const faceUp = (p: PkPlayer) => p.inHand && p.cards.length === 2 && ((st.phase === 'runout' && !p.folded) || ((st.phase === 'reveal' || st.phase === 'ended') && p.shown));
  const bets = st.players.reduce((a, p) => a + p.bet, 0);
  const pot = pkPot(st);
  return {
    kind: 'poker', you, isAdmin: uid === st.adminUid, phase: st.phase, mode: st.mode, tableSize: st.tableSize, baseBlinds: st.baseBlinds, blinds: st.blinds,
    nextLevelIn: st.mode === 'knockout' && st.hand > 0 ? PK_RULES.levelHands - ((st.hand - 1) % PK_RULES.levelHands) : null,
    stack: stackFor(st), hand: st.hand, dealer: st.dealer, sb: st.sb, bb: st.bb, street: st.street, board: st.board.slice(), pot, collected: pot - bets,
    pots: (st.phase === 'playing' || st.phase === 'runout') && st.players.some((p) => live(p) && p.allIn) ? pkPots(st) : [],
    turn: st.turn, toMatch: st.toMatch, deadline: st.deadline, turnMs: PK_RULES.turnSeconds * 1000, callOff: st.callOff,
    players: st.players.map((p) => ({
      key: p.key, name: p.name, avatar: p.avatar, bot: isBotUid(p.uid), connected: p.connected, isAdmin: p.uid === st.adminUid, chips: p.chips, net: p.chips + p.total - p.bought,
      inHand: p.inHand, folded: p.folded, allIn: p.allIn, bet: p.bet, total: p.total, last: p.last, sitOut: p.sitOut, left: p.left, place: p.place, hands: p.hands, won: p.won,
      cards: faceUp(p) ? p.cards.slice() : null,
    })),
    cards: me && me.inHand && st.phase !== 'lobby' ? me.cards.slice() : [],
    handName: me && live(me) && st.phase !== 'lobby' ? pkDescribe([...me.cards, ...st.board]) : '',
    // the deck is never sent: it would show the cards of players who folded
    result: st.result ? { ...st.result, deck: '', salt: '' } : null,
    winners: st.winners, history: st.history.slice(-12), commit: st.commit,
    options: {
      act: pkOptions(st, you), start: pkCanStart(st, uid),
      show: st.phase === 'reveal' && !!me && me.inHand && me.cards.length === 2 && !me.shown,
      refill: st.mode === 'ring' && !!me && !me.left && me.chips === 0 && st.phase !== 'ended' && !(live(me) && (st.phase === 'playing' || st.phase === 'runout')),
    },
  };
}

/* ================= computer players ================= */

const PK_BOTS: [string, number][] = [['Arjun', 6], ['Lakshmi', 1], ['Ravi', 0], ['Anjali', 5], ['Harpreet', 8], ['Suresh', 2], ['Divya', 7], ['Prasad', 4], ['Meena', 9]];
export function pkNewBot(st: PkState): { uid: string; name: string; avatar: number } {
  const used = new Set(st.players.filter((p) => !p.left).map((p) => p.name));
  const [name, avatar] = PK_BOTS.find(([n, a]) => !used.has(n) && !st.players.some((p) => !p.left && p.avatar === a)) ?? PK_BOTS.find(([n]) => !used.has(n)) ?? [`Player ${st.nextKey}`, st.nextKey % 10];
  return { uid: `${BOT_PREFIX}${st.nextKey}`, name, avatar };
}

/** Chance to win against `foes` random hands, by playing the rest of the board out `n` times. Own cards + board only. */
export function pkEquity(cards: readonly string[], board: readonly string[], foes: number, n = 90, rand: () => number = Math.random): number {
  const known = new Set([...cards, ...board]);
  const deck = freshDeck().map(cardCode).filter((c) => !known.has(c));
  let win = 0;
  const need = 5 - board.length + foes * 2;
  for (let t = 0; t < n; t++) {
    for (let i = 0; i < need; i++) { const j = i + Math.floor(rand() * (deck.length - i)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    let k = 0;
    const b = board.slice();
    while (b.length < 5) b.push(deck[k++]);
    const mine = pkScore([...cards, ...b]);
    let beat = 1;
    for (let f = 0; f < foes; f++) { const s = pkScore([deck[k++], deck[k++], ...b]); if (s > mine) { beat = 0; break; } if (s === mine) beat = 0.5; }
    win += beat;
  }
  return win / n;
}

/** A computer player's move, from its own two cards, the board and the betting. Each has its own temperament. */
export function pkBotMove(st: PkState, seat: number, rand: () => number = Math.random): PkAction {
  const p = st.players[seat], o = pkOptions(st, seat)!;
  const foes = Math.min(4, seatsWhere(st, live).length - 1);
  const eq = pkEquity(p.cards, st.board, foes, 80, rand);
  const fair = 1 / (foes + 1);
  const loose = 0.85 + ((p.key * 37) % 10) / 28; // 0.85 … 1.17
  const wild = 0.5 + ((p.key * 53) % 10) / 12; // how often it bets and bluffs
  const pot = pkPot(st), bb = st.blinds[1];
  const strength = eq / fair; // 1 = an average hand here
  const raiseTo = (frac: number): PkAction => {
    const to = Math.round((st.toMatch + Math.max(st.minRaise, (pot + o.toCall) * frac)) / bb) * bb;
    if (to >= o.maxTo * 0.8) return p.bet + p.chips <= o.maxTo ? { type: 'allin' } : { type: 'raise', to: o.maxTo };
    return { type: 'raise', to: Math.max(o.minTo, to) };
  };
  const price = o.toCall / (pot + o.toCall);
  const raisedAlready = st.toMatch > bb * 8 && st.street === 'preflop';
  if (o.canCheck) {
    if (o.canRaise && strength * loose > 1.45 && rand() < 0.75 * wild + 0.15) return raiseTo(0.45 + rand() * 0.4);
    if (o.canRaise && rand() < 0.09 * wild) return raiseTo(0.4 + rand() * 0.2); // a bluff
    return { type: 'check' };
  }
  const big = o.toCall > p.chips * 0.45;
  if (o.canRaise && !raisedAlready && eq > (big ? 0.72 : 0.5 + fair * 0.25) && rand() < 0.6 * wild + 0.1) return raiseTo(0.55 + rand() * 0.5);
  if (eq * loose > price + (big ? 0.12 : 0.02) + (st.street === 'preflop' ? 0.02 : 0)) return { type: 'call' };
  if (st.street === 'preflop' && o.toCall <= bb && rand() < 0.45 * loose) return { type: 'call' };
  if (o.canRaise && !big && rand() < 0.035 * wild) return raiseTo(0.6);
  return { type: 'fold' };
}

export function pkNextBotTask(st: PkState, now: number, rand: () => number = Math.random, pace = 1): { uid: string; at: number } | null {
  if (st.phase === 'reveal' && st.mode === 'ring') {
    // a computer player out of chips takes a new stack a moment after the hand
    const broke = st.players.find((p) => isBotUid(p.uid) && !p.left && p.chips === 0);
    if (broke) return { uid: broke.uid, at: now + 1500 * pace };
  }
  if (st.phase !== 'playing' || st.turn < 0) return null;
  const p = st.players[st.turn];
  if (!isBotUid(p.uid)) return null;
  const think = 900 + rand() * 1300 + (st.toMatch > st.blinds[1] * 6 ? 700 : 0);
  return { uid: p.uid, at: Math.max(now, st.turnAt + think * pace) };
}

export function pkRunBot(st: PkState, uid: string, now: number, rand: () => number = Math.random): PkEvent[] {
  const seat = pkSeatOf(st, uid);
  if (seat < 0) return [];
  if (st.phase === 'reveal' && st.mode === 'ring' && st.players[seat].chips === 0) return pkAct(st, uid, { type: 'refill' }, now);
  if (st.phase !== 'playing' || st.turn !== seat) return [];
  return pkAct(st, uid, pkBotMove(st, seat, rand), now);
}

export const pkDeck = (): string[] => freshDeck().map(cardCode);
