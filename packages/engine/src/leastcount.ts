/**
 * LEAST COUNT: the second game in DANKA CLUB (an independent game, nothing shared with Danka's rules).
 *
 * The group's rules document ("DANKA CLUB – LEAST COUNT, Complete Game Rules") plus Rc's answers (Dec 2026):
 * - 2–6 players, 7 cards each, one 52-card deck + 2 Jokers (54 cards). A = 1, 2–9 face value, 10/J/Q/K = 10, Joker = 0.
 * - A turn: drop one card or several of the same rank (any suits), then pick ONE card: the closed deck or the TOP card
 *   of the open pile (the card the previous player left on top; never your own drop).
 * - Number joker: at the start of every round one card is turned face up under the closed deck; every card of its rank
 *   is worth 0 points for that round (a printed Joker turned up makes the Aces the number joker).
 * - Dropping card(s) of the same rank as the open card on top: no pickup that turn.
 * - LOCAL RULE 1: dropping EXACTLY three of a kind always picks from the closed deck, even if they match the open card.
 * - UNDER: declared at the start of your turn, before you drop, only with 10 points or less.
 * - LOCAL RULE 2: the caller must be strictly lower than every other player. Success: caller 0, others their totals.
 *   Otherwise (someone lower, or a tie): caller 40, the lowest other player(s) 0, the rest their totals.
 * - Scores carry over; reaching the elimination limit (100/200/300/400, chosen before the start) knocks a player out.
 *   The last player left wins the tournament.
 *
 * Pure TypeScript, no I/O. The server shuffles (crypto) and calls these functions; phones only see `lcViewFor`.
 */
import { cardCode, freshDeck, shuffle } from './cards';
import { BOT_PREFIX, GameError, isBotUid } from './common';

/* ================= cards ================= */

export const JOKERS = ['X1', 'X2'] as const;
export const isJoker = (c: string): boolean => c[0] === 'X';
/** Rank of a card code: 'A', '2'…'9', 'T', 'J', 'Q', 'K', or 'X' for a Joker. Suits never matter in Least Count. */
export const lcRank = (c: string): string => (isJoker(c) ? 'X' : c.slice(0, -1));
const POINTS: Record<string, number> = { A: 1, T: 10, J: 10, Q: 10, K: 10, X: 0 };
/** §3 Card values: Ace 1, 2–9 face value, 10/J/Q/K 10, Joker 0. */
export function lcPoints(c: string): number {
  const r = lcRank(c);
  return POINTS[r] ?? Number(r);
}
/** The rank that is this round's number joker when `card` is turned up under the deck (a printed Joker → Aces). */
export const jokerRankOf = (card: string | null): string | null => (card === null ? null : isJoker(card) ? 'A' : lcRank(card));
/** A card's value this round: printed Jokers and every card of the number joker's rank are 0. */
export function lcValue(c: string, jokerRank: string | null): number {
  return jokerRank !== null && lcRank(c) === jokerRank ? 0 : lcPoints(c);
}
export const handTotal = (hand: readonly string[], jokerRank: string | null = null): number => hand.reduce((a, c) => a + lcValue(c, jokerRank), 0);
/** A fresh 54-card deck: the 52 cards plus two Jokers. */
export function lcDeck(): string[] {
  return [...freshDeck().map(cardCode), ...JOKERS];
}
const VALID = new Set(lcDeck());

/* ================= rules ================= */

export interface LcRules {
  minPlayers: number;
  maxPlayers: number;
  cardsEach: number;
  /** UNDER may be declared with this many points or fewer. */
  declareMax: number;
  /** A wrong UNDER (someone lower, or a tie) scores this. */
  wrongPenalty: number;
  /** Elimination limits the admin can choose before the tournament starts. */
  limits: number[];
  defaultLimit: number;
  /** Turn timer, when the admin switches it on. */
  turnSeconds: number;
}

export const LC_RULES: LcRules = {
  minPlayers: 2,
  maxPlayers: 6,
  cardsEach: 7,
  declareMax: 10,
  wrongPenalty: 40,
  limits: [100, 200, 300, 400],
  defaultLimit: 200,
  turnSeconds: 30,
};

export const LC_DECK_SIZE = 54;

/* ================= state ================= */

export type LcPhase = 'lobby' | 'playing' | 'reveal' | 'ended';
export type LcStep = 'discard' | 'pick';

export interface LcPlayer {
  uid: string;
  name: string;
  /** The picture they chose (a number; the app has the pictures). Computer players have none. */
  avatar?: number;
  connected: boolean;
  hand: string[];
  /** Cumulative tournament score. */
  total: number;
  /** Reached the elimination limit. */
  out: boolean;
  outRound: number | null;
  /** Left the tournament (or removed by the admin). Their seat stays for the scoreboard. */
  left: boolean;
  /** In this round (dealt in and not left since). */
  inRound: boolean;
}

export interface LcHandResult {
  seat: number;
  cards: string[];
  points: number;
  /** What this round adds to the player's tournament score. */
  score: number;
  /** Has the lowest points this round. */
  lowest: boolean;
}

export interface LcResult {
  round: number;
  caller: number;
  callerPoints: number;
  success: boolean;
  /** Why a declaration failed: someone had fewer points, or someone tied the caller. */
  reason: 'lowest' | 'lower' | 'tie';
  lowestPoints: number;
  hands: LcHandResult[];
  /** Seats knocked out by this round. */
  out: number[];
  /** That round's number joker (the card under the deck) and the rank it made worth 0. */
  jokerCard: string | null;
  jokerRank: string | null;
  /** Fairness proof: the deck as dealt and the salt, matching the fingerprint published at the deal. */
  commit: string;
  deck: string;
  salt: string;
}

export interface LcLast {
  seat: number;
  cards: string[];
  /** Where the card came from: the closed deck, the open pile, or no pickup (matched the open card). */
  from: 'closed' | 'open' | 'none' | null;
  matched: boolean;
  triple: boolean;
  auto: boolean;
}

export interface LcState {
  v: 1;
  kind: 'leastcount';
  rules: LcRules;
  adminUid: string;
  createdAt: number;
  tableSize: number;
  limit: number;
  phase: LcPhase;
  round: number;
  dealer: number;
  turn: number;
  step: LcStep | null;
  /** Cards dropped this turn, face up, waiting to go on the open pile once the pickup is done. */
  pending: string[];
  /** LOCAL RULE 1: this turn's pickup must come from the closed deck. */
  mustClosed: boolean;
  /** Draw pile (top = last). */
  closed: string[];
  /** Open discard pile (top = last). */
  open: string[];
  /** This round's number joker: the card turned face up under the closed deck, and the rank it makes worth 0. */
  jokerCard: string | null;
  jokerRank: string | null;
  players: LcPlayer[];
  timerOn: boolean;
  deadline: { kind: 'turn'; at: number } | null;
  turnAt: number;
  callOff: boolean;
  /** This round's fingerprint (published at the deal) and the secret parts revealed after it. */
  commit: string | null;
  deckStr: string;
  salt: string;
  last: LcLast | null;
  result: LcResult | null;
  /** Every finished round: who called, and the score each seat got (null = not in that round). */
  history: { round: number; caller: number; success: boolean; scores: (number | null)[] }[];
  winners: number[] | null;
  reshuffles: number;
}

export type LcEvent =
  | { e: 'joined'; seat: number; name: string; rejoined: boolean }
  | { e: 'left'; seat: number; name: string; uid: string }
  | { e: 'size'; size: number }
  | { e: 'limit'; limit: number }
  | { e: 'timer'; on: boolean }
  | { e: 'call_off' }
  | { e: 'round'; round: number; dealer: number }
  | { e: 'deal'; order: number[]; cardsEach: number; open: string; joker: string; jokerRank: string }
  | { e: 'discard'; seat: number; cards: string[]; matched: boolean; triple: boolean; auto: boolean }
  | { e: 'pick'; seat: number; from: 'closed' | 'open'; card: string | null; auto: boolean }
  | { e: 'reshuffle'; count: number }
  | { e: 'declare'; seat: number; points: number }
  | { e: 'result'; caller: number; success: boolean; reason: LcResult['reason'] }
  | { e: 'out'; seat: number; total: number }
  | { e: 'ended'; winners: number[] }
  | { e: 'turn'; seat: number };

export type LcAction =
  | { type: 'declare' }
  | { type: 'discard'; cards: string[] }
  | { type: 'pick'; from: 'closed' | 'open' };

/* ================= helpers ================= */

const err = (code: string, message: string) => new GameError(code, message);
export const lcSeatOf = (st: LcState, uid: string): number => st.players.findIndex((p) => p.uid === uid);
/** Still in the tournament (not knocked out, not left). */
export const lcAlive = (p: LcPlayer): boolean => !p.out && !p.left;
export const lcAliveSeats = (st: LcState): number[] => st.players.flatMap((p, i) => (lcAlive(p) ? [i] : []));
const inRoundSeats = (st: LcState): number[] => st.players.flatMap((p, i) => (p.inRound ? [i] : []));

/** The next seat clockwise from `from` that passes `ok` (never `from` itself), or -1. */
function nextSeat(st: LcState, from: number, ok: (p: LcPlayer) => boolean): number {
  const n = st.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (((from + k) % n) + n) % n;
    if (i !== from && ok(st.players[i])) return i;
  }
  return -1;
}

const openTop = (st: LcState): string | null => st.open[st.open.length - 1] ?? null;
/** A closed-deck card can be drawn: the deck has cards, or the open pile (minus its top) can be reshuffled into it. */
const closedAvailable = (st: LcState): boolean => st.closed.length > 0 || st.open.length > 1;

function requireAdmin(st: LcState, uid: string): void {
  if (uid !== st.adminUid) throw err('not_admin', 'Only the admin can do that.');
}

/* ================= room ================= */

export function lcCreate(o: { rules?: LcRules; admin: { uid: string; name: string }; now: number; tableSize?: number; limit?: number }): LcState {
  const rules = o.rules ?? LC_RULES;
  const size = Math.max(rules.minPlayers, Math.min(rules.maxPlayers, Math.floor(o.tableSize ?? rules.maxPlayers) || rules.maxPlayers));
  const limit = rules.limits.includes(Number(o.limit)) ? Number(o.limit) : rules.defaultLimit;
  const st: LcState = {
    v: 1, kind: 'leastcount', rules, adminUid: o.admin.uid, createdAt: o.now, tableSize: size, limit,
    phase: 'lobby', round: 0, dealer: 0, turn: -1, step: null, pending: [], mustClosed: false,
    closed: [], open: [], jokerCard: null, jokerRank: null, players: [], timerOn: false, deadline: null, turnAt: o.now, callOff: false,
    commit: null, deckStr: '', salt: '', last: null, result: null, history: [], winners: null, reshuffles: 0,
  };
  lcJoin(st, o.admin.uid, o.admin.name, o.now);
  return st;
}

/** Take a seat, or come back to yours. New players join only in the waiting room, before the tournament starts. */
export function lcJoin(st: LcState, uid: string, name: string, _now: number): { seat: number; events: LcEvent[] } {
  const seat = lcSeatOf(st, uid);
  if (seat >= 0) {
    const p = st.players[seat];
    if (p.left) throw err('left_tournament', 'You left this Least Count tournament, so your seat is closed.');
    p.connected = true;
    if (!isBotUid(uid)) p.name = name.trim().slice(0, 24) || p.name;
    return { seat, events: [{ e: 'joined', seat, name: p.name, rejoined: true }] };
  }
  if (st.phase === 'ended') throw err('room_closed', 'This Least Count tournament is over.');
  if (st.phase !== 'lobby') throw err('in_progress', 'This Least Count tournament has already started. New players can join the next one.');
  if (st.players.length >= st.tableSize) throw err('room_full', 'This table is full.');
  st.players.push({ uid, name: name.trim().slice(0, 24) || 'Player', connected: true, hand: [], total: 0, out: false, outRound: null, left: false, inRound: false });
  const at = st.players.length - 1;
  return { seat: at, events: [{ e: 'joined', seat: at, name: st.players[at].name, rejoined: false }] };
}

export function lcSetConnected(st: LcState, uid: string, on: boolean): void {
  const p = st.players[lcSeatOf(st, uid)];
  if (p) p.connected = on;
}

export function lcSetSize(st: LcState, uid: string, size: number): LcEvent[] {
  requireAdmin(st, uid);
  if (st.phase !== 'lobby') throw err('in_progress', 'The table size is set before the tournament starts.');
  const s = Math.floor(Number(size));
  if (!(s >= Math.max(st.rules.minPlayers, st.players.length) && s <= st.rules.maxPlayers)) throw err('bad_size', `Choose ${Math.max(st.rules.minPlayers, st.players.length)} to ${st.rules.maxPlayers} players.`);
  st.tableSize = s;
  return [{ e: 'size', size: s }];
}

/** §10 The elimination limit is chosen before the tournament starts. */
export function lcSetLimit(st: LcState, uid: string, limit: number): LcEvent[] {
  requireAdmin(st, uid);
  if (st.phase !== 'lobby') throw err('in_progress', 'The elimination limit is chosen before the tournament starts.');
  if (!st.rules.limits.includes(Number(limit))) throw err('bad_limit', `Choose ${st.rules.limits.join(', ')} points.`);
  st.limit = Number(limit);
  return [{ e: 'limit', limit: st.limit }];
}

export function lcSetTimer(st: LcState, uid: string, on: boolean, now: number): LcEvent[] {
  requireAdmin(st, uid);
  st.timerOn = !!on;
  st.deadline = st.timerOn && st.phase === 'playing' ? { kind: 'turn', at: now + st.rules.turnSeconds * 1000 } : null;
  return [{ e: 'timer', on: st.timerOn }];
}

/** The admin ends the tournament. During a round it ends when that round's UNDER is settled. */
export function lcCallOff(st: LcState, uid: string, _now: number): LcEvent[] {
  requireAdmin(st, uid);
  if (st.phase === 'ended') return [];
  if (st.phase === 'playing') {
    st.callOff = true;
    return [{ e: 'call_off' }];
  }
  st.callOff = true;
  if (st.phase === 'lobby') {
    st.phase = 'ended';
    st.winners = [];
    return [{ e: 'ended', winners: [] }];
  }
  return finish(st);
}

/**
 * Leave the room. In the waiting room the seat is freed. During the tournament the player is out for good:
 * their cards go under the open pile, their score stays on the scoreboard, and play carries on without them.
 * The admin can't leave (they call the tournament off instead).
 */
export function lcLeave(st: LcState, uid: string, now: number): LcEvent[] {
  const seat = lcSeatOf(st, uid);
  if (seat < 0) return [];
  if (uid === st.adminUid && st.phase !== 'ended') throw err('admin_stays', 'You are the admin: call off the tournament instead.');
  return dropOut(st, seat, now);
}

/** The admin removes a player (or a computer player): in the waiting room the seat is freed, later they are out for good. */
export function lcRemovePlayer(st: LcState, uid: string, seat: number, now: number): LcEvent[] {
  requireAdmin(st, uid);
  const p = st.players[seat];
  if (!p) throw err('no_player', 'That seat is empty.');
  if (p.uid === st.adminUid) throw err('admin_stays', 'The admin can’t be removed.');
  return dropOut(st, seat, now);
}

function dropOut(st: LcState, seat: number, now: number): LcEvent[] {
  const p = st.players[seat];
  const ev: LcEvent[] = [{ e: 'left', seat, name: p.name, uid: p.uid }];
  if (st.phase === 'lobby' || st.phase === 'ended') {
    if (st.phase === 'lobby') {
      st.players.splice(seat, 1);
      st.dealer = 0;
    } else p.left = true;
    return ev;
  }
  if (p.left) return [];
  p.left = true;
  p.connected = false;
  if (st.phase === 'playing' && p.inRound) {
    p.inRound = false;
    const wasTurn = st.turn === seat;
    // their cards (and any they just dropped) go face down under the open pile, so every card stays in play
    st.open.unshift(...p.hand, ...(wasTurn ? st.pending : []));
    p.hand = [];
    if (wasTurn) { st.pending = []; st.mustClosed = false; }
    if (inRoundSeats(st).length < 2 || lcAliveSeats(st).length < 2) {
      // nobody left to play against: the round can't be settled, the tournament ends
      return ev.concat(finish(st));
    }
    if (wasTurn) ev.push(...advance(st, now));
    return ev;
  }
  if (lcAliveSeats(st).length < 2) ev.push(...finish(st));
  return ev;
}

/* ================= rounds ================= */

/** A fresh deck is needed: the admin is starting the first round, or the next one after a reveal. */
export function lcCanStart(st: LcState, uid: string): boolean {
  if (uid !== st.adminUid) return false;
  if (st.phase === 'lobby') return st.players.length >= st.rules.minPlayers;
  return st.phase === 'reveal' && lcAliveSeats(st).length >= 2 && !st.callOff;
}

/**
 * §2 Deal a round from a deck the server shuffled (crypto) and fingerprinted. Seven cards each, one at a time,
 * starting with the player clockwise from the dealer and ending with the dealer; then one card face up starts the
 * open pile and the rest is the closed deck. The player clockwise from the dealer plays first.
 */
export function lcStartRound(st: LcState, uid: string, deck: string[], salt: string, commit: string, now: number): LcEvent[] {
  if (!lcCanStart(st, uid)) {
    if (uid !== st.adminUid) throw err('not_admin', 'Only the admin starts the rounds.');
    if (st.phase === 'lobby') throw err('need_players', `At least ${st.rules.minPlayers} players are needed.`);
    throw err('bad_phase', 'A round is already being played.');
  }
  if (deck.length !== LC_DECK_SIZE || new Set(deck).size !== LC_DECK_SIZE || !deck.every((c) => VALID.has(c))) throw new Error('lcStartRound: bad deck');
  const ev: LcEvent[] = [];
  if (st.phase === 'lobby') {
    st.round = 0;
    st.dealer = Math.max(0, lcSeatOf(st, st.adminUid));
    st.history = [];
  } else {
    st.dealer = nextSeat(st, st.dealer, lcAlive);
  }
  if (!lcAlive(st.players[st.dealer])) st.dealer = nextSeat(st, st.dealer, lcAlive);
  st.round += 1;
  st.phase = 'playing';
  st.result = null;
  st.last = null;
  st.pending = [];
  st.mustClosed = false;
  st.reshuffles = 0;
  st.commit = commit;
  st.salt = salt;
  st.deckStr = deck.join(' ');
  for (const p of st.players) { p.hand = []; p.inRound = lcAlive(p); }
  const order: number[] = [];
  for (let s = nextSeat(st, st.dealer, (p) => p.inRound); order.length < inRoundSeats(st).length; s = nextSeat(st, s, (p) => p.inRound)) order.push(s);
  const d = deck.slice();
  // deal from the top of the shuffled deck (index 0 first), one card per player per pass
  let k = 0;
  for (let r = 0; r < st.rules.cardsEach; r++) for (const s of order) st.players[s].hand.push(d[k++]);
  // the number joker: turned face up and laid under the closed deck for the whole round
  st.jokerCard = d[k++];
  st.jokerRank = jokerRankOf(st.jokerCard);
  st.open = [d[k++]];
  st.closed = d.slice(k).reverse(); // top of the closed deck = last element
  ev.push({ e: 'round', round: st.round, dealer: st.dealer });
  ev.push({ e: 'deal', order, cardsEach: st.rules.cardsEach, open: st.open[0], joker: st.jokerCard, jokerRank: st.jokerRank! });
  st.turn = order[0];
  st.step = 'discard';
  st.turnAt = now;
  st.deadline = st.timerOn ? { kind: 'turn', at: now + st.rules.turnSeconds * 1000 } : null;
  ev.push({ e: 'turn', seat: st.turn });
  return ev;
}

/** Everything a player can do on their turn. All checks happen here, on the server: phones only send intentions. */
export function lcAct(st: LcState, uid: string, action: LcAction, now: number, auto = false): LcEvent[] {
  if (st.phase !== 'playing') throw err('bad_phase', 'No round is being played.');
  const seat = lcSeatOf(st, uid);
  if (seat < 0) throw err('not_seated', 'You are not at this table.');
  if (seat !== st.turn) throw err('not_your_turn', 'Wait for your turn.');
  const me = st.players[seat];
  switch (action?.type) {
    case 'declare': {
      if (st.step !== 'discard') throw err('declare_first', 'UNDER is declared at the start of your turn, before you drop a card.');
      const pts = handTotal(me.hand, st.jokerRank);
      if (pts > st.rules.declareMax) throw err('over_declare', `You can declare UNDER only with ${st.rules.declareMax} points or less. You have ${pts}.`);
      return [{ e: 'declare', seat, points: pts } as LcEvent].concat(settle(st, seat));
    }
    case 'discard': {
      if (st.step !== 'discard') throw err('pick_now', st.mustClosed ? 'You dropped three of a kind: pick a card from the closed deck.' : 'Now pick one card: the closed deck or the open card.');
      const cards = Array.isArray(action.cards) ? action.cards.map(String) : [];
      if (!cards.length) throw err('no_cards', 'Choose a card to drop.');
      if (new Set(cards).size !== cards.length) throw err('bad_cards', 'You chose the same card twice.');
      if (!cards.every((c) => me.hand.includes(c))) throw err('not_your_card', 'You can only drop cards in your hand.');
      const rank = lcRank(cards[0]);
      if (!cards.every((c) => lcRank(c) === rank)) throw err('mixed_ranks', 'Cards dropped together must all be the same rank.');
      me.hand = me.hand.filter((c) => !cards.includes(c));
      st.pending = cards;
      st.turnAt = now; // the pickup pause for computer players counts from the drop
      const top = openTop(st);
      const triple = cards.length === 3;
      const matched = !!top && lcRank(top) === rank;
      const ev: LcEvent[] = [{ e: 'discard', seat, cards, matched, triple, auto }];
      if (triple) {
        // LOCAL RULE 1: exactly three of a kind → compulsory pickup from the closed deck, even if they match the open card
        if (closedAvailable(st)) {
          st.step = 'pick';
          st.mustClosed = true;
          st.last = { seat, cards, from: null, matched, triple, auto };
          return ev;
        }
        st.last = { seat, cards, from: 'none', matched, triple, auto };
        return ev.concat(endTurn(st, now));
      }
      if (matched) {
        // same rank as the open card on top: no pickup this turn
        st.last = { seat, cards, from: 'none', matched, triple, auto };
        return ev.concat(endTurn(st, now));
      }
      st.step = 'pick';
      st.mustClosed = false;
      st.last = { seat, cards, from: null, matched, triple, auto };
      return ev;
    }
    case 'pick': {
      if (st.step !== 'pick') throw err('drop_first', 'Drop a card first, then pick one.');
      const from = action.from === 'open' ? 'open' : action.from === 'closed' ? 'closed' : null;
      if (!from) throw err('bad_pick', 'Pick from the closed deck or the open card.');
      if (from === 'open' && st.mustClosed) throw err('must_closed', 'You dropped three of a kind, so you must pick from the closed deck.');
      const ev: LcEvent[] = [];
      let card: string;
      if (from === 'open') {
        const top = st.open.pop();
        if (!top) throw err('empty_open', 'The open pile is empty. Pick from the closed deck.');
        card = top;
      } else {
        if (!st.closed.length) {
          if (st.open.length <= 1) throw err('empty_closed', 'The closed deck is empty. Take the open card.');
          ev.push(reshuffle(st));
        }
        card = st.closed.pop()!;
      }
      me.hand.push(card);
      ev.push({ e: 'pick', seat, from, card: from === 'open' ? card : null, auto });
      if (st.last) st.last.from = from;
      return ev.concat(endTurn(st, now));
    }
    default:
      throw err('bad_action', 'Unknown move.');
  }
}

/** The closed deck ran out: every open card except the top one is shuffled (crypto) into a new closed deck. */
function reshuffle(st: LcState): LcEvent {
  const top = st.open.pop()!;
  st.closed = shuffle(st.open);
  st.open = [top];
  st.reshuffles += 1;
  return { e: 'reshuffle', count: st.closed.length };
}

/** The dropped cards go on the open pile (the last one on top) and the turn passes clockwise. */
function endTurn(st: LcState, now: number): LcEvent[] {
  st.open.push(...st.pending);
  st.pending = [];
  st.mustClosed = false;
  return advance(st, now);
}

function advance(st: LcState, now: number): LcEvent[] {
  const next = nextSeat(st, st.turn, (p) => p.inRound);
  st.turn = next;
  st.step = 'discard';
  st.turnAt = now;
  st.deadline = st.timerOn ? { kind: 'turn', at: now + st.rules.turnSeconds * 1000 } : null;
  return [{ e: 'turn', seat: next }];
}

/**
 * §7/§8 UNDER: reveal every hand, then score. The caller must have strictly fewer points than EVERY other player
 * (callerScore < everyOtherPlayerScore). Success: caller 0, everyone else their hand total. Otherwise the caller
 * gets the 40-point penalty, the lowest other player(s) get 0, and the rest their hand totals.
 */
function settle(st: LcState, caller: number): LcEvent[] {
  const seats = inRoundSeats(st);
  const pts = new Map(seats.map((s) => [s, handTotal(st.players[s].hand, st.jokerRank)]));
  const callerPts = pts.get(caller)!;
  const others = seats.filter((s) => s !== caller);
  const otherMin = Math.min(...others.map((s) => pts.get(s)!));
  const success = others.every((s) => callerPts < pts.get(s)!);
  const reason: LcResult['reason'] = success ? 'lowest' : otherMin < callerPts ? 'lower' : 'tie';
  const lowestPoints = Math.min(callerPts, otherMin);
  const hands: LcHandResult[] = seats.map((s) => {
    const p = pts.get(s)!;
    const score = s === caller ? (success ? 0 : st.rules.wrongPenalty) : !success && p === otherMin ? 0 : p;
    return { seat: s, cards: st.players[s].hand.slice(), points: p, score, lowest: p === lowestPoints };
  });
  const ev: LcEvent[] = [{ e: 'result', caller, success, reason }];
  const out: number[] = [];
  for (const h of hands) {
    const p = st.players[h.seat];
    p.total += h.score;
    if (!p.out && p.total >= st.limit) { p.out = true; p.outRound = st.round; out.push(h.seat); ev.push({ e: 'out', seat: h.seat, total: p.total }); }
  }
  st.result = { round: st.round, caller, callerPoints: callerPts, success, reason, lowestPoints, hands, out, jokerCard: st.jokerCard, jokerRank: st.jokerRank, commit: st.commit ?? '', deck: st.deckStr, salt: st.salt };
  st.history.push({ round: st.round, caller, success, scores: st.players.map((_, i) => hands.find((h) => h.seat === i)?.score ?? null) });
  st.turn = -1;
  st.step = null;
  st.pending = [];
  st.mustClosed = false;
  st.deadline = null;
  for (const p of st.players) p.inRound = false;
  st.phase = 'reveal';
  if (lcAliveSeats(st).length <= 1 || st.callOff) ev.push(...finish(st));
  return ev;
}

/**
 * The tournament is over. The last player still in wins. If the final round knocked everyone out at once, or the
 * admin called it off, the lowest total among the players still in (or, if none, among the last round's players) wins;
 * equal lowest totals share the win.
 */
function finish(st: LcState): LcEvent[] {
  let pool = lcAliveSeats(st);
  if (!pool.length) {
    const last = st.history[st.history.length - 1];
    pool = last ? last.scores.flatMap((s, i) => (s === null || st.players[i].left ? [] : [i])) : [];
    if (!pool.length) pool = st.players.flatMap((p, i) => (p.left ? [] : [i]));
  }
  const best = Math.min(...pool.map((i) => st.players[i].total));
  const winners = pool.length === 1 ? pool : pool.filter((i) => st.players[i].total === best);
  st.winners = winners;
  st.phase = 'ended';
  st.turn = -1;
  st.step = null;
  st.deadline = null;
  for (const p of st.players) p.inRound = false;
  return [{ e: 'ended', winners }];
}

/* ================= timer ================= */

/**
 * The turn timer ran out (only when the admin switched it on): the server plays for the player. It drops their
 * highest-value card and picks from the closed deck. Nothing is decided for them beyond that minimal move.
 */
export function lcOnDeadline(st: LcState, now: number): LcEvent[] {
  if (st.phase !== 'playing' || !st.deadline || now < st.deadline.at || st.turn < 0) return [];
  const p = st.players[st.turn];
  let ev: LcEvent[] = [];
  if (st.step === 'discard') {
    if (!p.hand.length) return lcAct(st, p.uid, { type: 'declare' }, now, true);
    const worst = p.hand.reduce((a, c) => (lcValue(c, st.jokerRank) > lcValue(a, st.jokerRank) ? c : a), p.hand[0]);
    ev = lcAct(st, p.uid, { type: 'discard', cards: [worst] }, now, true);
  }
  if (st.phase === 'playing' && st.step === 'pick' && st.players[st.turn] === p) {
    ev = ev.concat(lcAct(st, p.uid, { type: 'pick', from: closedAvailable(st) ? 'closed' : 'open' }, now, true));
  }
  return ev;
}

/* ================= what each phone sees ================= */

export interface LcSeatView {
  name: string;
  /** The picture they chose, if their app sent one. */
  avatar?: number;
  bot: boolean;
  connected: boolean;
  isAdmin: boolean;
  isDealer: boolean;
  total: number;
  out: boolean;
  outRound: number | null;
  left: boolean;
  inRound: boolean;
  cardCount: number;
}

export interface LcView {
  kind: 'leastcount';
  you: number;
  isAdmin: boolean;
  phase: LcPhase;
  round: number;
  limit: number;
  tableSize: number;
  dealer: number;
  turn: number;
  step: LcStep | null;
  mustClosed: boolean;
  timerOn: boolean;
  deadline: LcState['deadline'];
  callOff: boolean;
  players: LcSeatView[];
  /** Your own cards only. Nobody else's cards are ever sent before a declaration. */
  hand: string[];
  points: number;
  openTop: string | null;
  openCount: number;
  /** The number joker under the closed deck (public), and the rank worth 0 this round. */
  jokerCard: string | null;
  jokerRank: string | null;
  closedCount: number;
  /** Cards the player on turn has just dropped (face up, public), waiting for their pickup. */
  pending: string[];
  last: LcLast | null;
  result: LcResult | null;
  history: LcState['history'];
  winners: number[] | null;
  commit: string | null;
  rules: Pick<LcRules, 'declareMax' | 'wrongPenalty' | 'cardsEach' | 'turnSeconds' | 'limits' | 'minPlayers' | 'maxPlayers'>;
  options: {
    declare: boolean;
    discard: boolean;
    pick: { closed: boolean; open: boolean } | null;
    start: boolean;
    leave: boolean;
  };
}

export function lcViewFor(st: LcState, uid: string): LcView {
  const you = lcSeatOf(st, uid);
  const me = st.players[you];
  const myTurn = st.phase === 'playing' && you >= 0 && st.turn === you;
  const points = me ? handTotal(me.hand, st.jokerRank) : 0;
  return {
    kind: 'leastcount',
    you,
    isAdmin: uid === st.adminUid,
    phase: st.phase,
    round: st.round,
    limit: st.limit,
    tableSize: st.tableSize,
    dealer: st.dealer,
    turn: st.turn,
    step: st.step,
    mustClosed: st.mustClosed,
    timerOn: st.timerOn,
    deadline: st.deadline,
    callOff: st.callOff,
    players: st.players.map((p, i) => ({
      name: p.name, avatar: p.avatar, bot: isBotUid(p.uid), connected: p.connected, isAdmin: p.uid === st.adminUid, isDealer: i === st.dealer && st.phase !== 'lobby',
      total: p.total, out: p.out, outRound: p.outRound, left: p.left, inRound: p.inRound, cardCount: p.hand.length,
    })),
    hand: me ? me.hand.slice() : [],
    points,
    openTop: openTop(st),
    openCount: st.open.length,
    jokerCard: st.jokerCard,
    jokerRank: st.jokerRank,
    closedCount: st.closed.length,
    pending: st.pending.slice(),
    last: st.last,
    result: st.result,
    history: st.history,
    winners: st.winners,
    commit: st.commit,
    rules: {
      declareMax: st.rules.declareMax, wrongPenalty: st.rules.wrongPenalty, cardsEach: st.rules.cardsEach, turnSeconds: st.rules.turnSeconds,
      limits: st.rules.limits, minPlayers: st.rules.minPlayers, maxPlayers: st.rules.maxPlayers,
    },
    options: {
      declare: myTurn && st.step === 'discard' && points <= st.rules.declareMax,
      discard: myTurn && st.step === 'discard' && !!me && me.hand.length > 0,
      pick: myTurn && st.step === 'pick' ? { closed: closedAvailable(st), open: !st.mustClosed && st.open.length > 0 } : null,
      start: lcCanStart(st, uid),
      leave: !!me && uid !== st.adminUid,
    },
  };
}

/* ================= computer players ================= */

const LC_BOT_NAMES = ['Chitti', 'Bujji', 'Pandu', 'Raju', 'Lucky', 'Sunny', 'Bablu', 'Gopi', 'Munna', 'Kittu'];

export function lcNewBot(st: LcState): { uid: string; name: string } {
  const used = new Set(st.players.map((p) => p.name));
  const base = LC_BOT_NAMES.find((n) => !used.has(`${n} (CPU)`)) ?? `Player ${st.players.length + 1}`;
  let k = 1;
  while (st.players.some((p) => p.uid === `${BOT_PREFIX}${k}`)) k++;
  return { uid: `${BOT_PREFIX}${k}`, name: `${base} (CPU)` };
}

/** Average points of an unseen card (the 54-card deck): what a closed-deck pickup costs on average. */
const AVG_CARD = 340 / 54;

/**
 * A computer player's move, from its own cards and what is public (the open card, everyone's card counts).
 * It never looks at another player's hand.
 */
export function lcBotMove(st: LcState, seat: number, rand: () => number = Math.random): LcAction {
  const me = st.players[seat];
  const hand = me.hand;
  const val = (c: string) => lcValue(c, st.jokerRank);
  const pts = handTotal(hand, st.jokerRank);
  if (st.step === 'pick') {
    const top = openTop(st);
    if (!st.mustClosed && top) {
      const v = val(top);
      const pairs = hand.some((c) => lcRank(c) === lcRank(top));
      if (v <= 3 || (pairs && v <= 6) || !closedAvailable(st)) return { type: 'pick', from: 'open' };
    }
    return { type: 'pick', from: 'closed' };
  }
  // UNDER: sure of it when very low; otherwise weigh it against how many cards the others still hold
  if (pts <= st.rules.declareMax) {
    const fewest = Math.min(...st.players.flatMap((p, i) => (i !== seat && p.inRound ? [p.hand.length] : [])));
    const guess = fewest * 2.6; // a rough low estimate of the best opponent's points
    if (pts <= 3 || pts < guess - rand() * 3) return { type: 'declare' };
  }
  if (!hand.length) return { type: 'declare' };
  // drop the group that lowers the hand most, counting what the pickup will probably add back
  const top = openTop(st);
  const groups = new Map<string, string[]>();
  for (const c of hand) groups.set(lcRank(c), [...(groups.get(lcRank(c)) ?? []), c]);
  let best: { cards: string[]; gain: number } | null = null;
  for (const [rank, cards] of groups) {
    const options = cards.length === 4 ? [cards, cards.slice(0, 3)] : [cards];
    for (const drop of options) {
      const removed = drop.reduce((a, c) => a + val(c), 0);
      const matched = !!top && lcRank(top) === rank && drop.length !== 3;
      const openGain = top && drop.length !== 3 ? val(top) : Infinity;
      const cost = matched ? 0 : Math.min(AVG_CARD, openGain);
      const gain = removed - cost + (rank === 'X' || rank === st.jokerRank ? -50 : 0) + drop.length * 0.01;
      if (!best || gain > best.gain) best = { cards: drop, gain };
    }
  }
  return { type: 'discard', cards: best!.cards };
}

export interface LcBotTask { uid: string; at: number }

/** When the next computer player moves: a human-like pause, longer at the start of a round while the cards fly. */
export function lcNextBotTask(st: LcState, now: number, rand: () => number = Math.random, pace = 1): LcBotTask | null {
  if (st.phase !== 'playing' || st.turn < 0) return null;
  const p = st.players[st.turn];
  if (!p || !isBotUid(p.uid)) return null;
  const firstMove = st.last === null;
  const pause = (st.step === 'pick' ? 650 + rand() * 700 : 1100 + rand() * 1300) + (firstMove ? 4300 : 0);
  return { uid: p.uid, at: Math.max(now, st.turnAt + pause * pace) };
}

export function lcRunBot(st: LcState, uid: string, now: number, rand: () => number = Math.random): LcEvent[] {
  const seat = lcSeatOf(st, uid);
  if (seat < 0 || st.phase !== 'playing' || st.turn !== seat) return [];
  return lcAct(st, uid, lcBotMove(st, seat, rand), now);
}
