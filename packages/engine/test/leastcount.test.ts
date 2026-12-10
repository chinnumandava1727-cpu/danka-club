import { describe, expect, it } from 'vitest';
import {
  GameError, LC_DECK_SIZE, LC_RULES, type LcState, handTotal, lcAct, lcCallOff, lcCreate, lcDeck, lcJoin, lcLeave, lcNewBot, lcNextBotTask,
  lcOnDeadline, lcPoints, lcRank, lcValue, lcRemovePlayer, lcRunBot, lcSetLimit, lcSetSize, lcSetTimer, lcStartRound, lcViewFor, shuffle,
} from '../src';

const T0 = 1_000_000;

function room(n: number, o: { limit?: number } = {}): LcState {
  const st = lcCreate({ admin: { uid: 'u0', name: 'Rc' }, now: T0, limit: o.limit });
  for (let i = 1; i < n; i++) lcJoin(st, `u${i}`, `P${i}`, T0);
  return st;
}
const start = (st: LcState, deck = lcDeck()) => lcStartRound(st, st.adminUid, deck, 'salt', 'commit', T0);
const uid = (st: LcState, seat: number) => st.players[seat].uid;
const code = (e: unknown) => (e instanceof GameError ? e.code : String(e));
function fails(fn: () => unknown): string {
  try { fn(); } catch (e) { return code(e); }
  return 'no error';
}
/** Every one of the 54 cards is in exactly one place: a hand, the closed deck, the open pile, the pending drop or the number joker under the deck. */
function conserved(st: LcState) {
  const all = [...st.players.flatMap((p) => p.hand), ...st.closed, ...st.open, ...st.pending, ...(st.jokerCard ? [st.jokerCard] : [])];
  expect(all.length).toBe(LC_DECK_SIZE);
  expect(new Set(all).size).toBe(LC_DECK_SIZE);
}
/** Put a round in a known position: the given hands, open pile, number joker (none by default) and whose turn it is. */
function setup(st: LcState, hands: string[][], open: string[], turn = 0, joker: string | null = null) {
  start(st);
  st.jokerCard = joker;
  st.jokerRank = joker === null ? null : joker[0] === 'X' ? 'A' : lcRank(joker);
  const used = new Set([...hands.flat(), ...open, ...(joker ? [joker] : [])]);
  hands.forEach((h, i) => { st.players[i].hand = h.slice(); });
  st.open = open.slice();
  st.closed = lcDeck().filter((c) => !used.has(c));
  st.turn = turn;
  st.step = 'discard';
  st.last = null;
  conserved(st);
}

describe('Least Count cards', () => {
  it('values: Ace 1, 2–9 face value, 10/J/Q/K 10, Joker 0', () => {
    expect(lcPoints('As')).toBe(1);
    expect(lcPoints('2h')).toBe(2);
    expect(lcPoints('9c')).toBe(9);
    for (const c of ['Td', 'Js', 'Qh', 'Kc']) expect(lcPoints(c)).toBe(10);
    expect(lcPoints('X1')).toBe(0);
    expect(lcPoints('X2')).toBe(0);
    expect(handTotal(['As', '9c', 'Kd', 'X1'])).toBe(20);
  });
  it('one deck of 52 plus two Jokers, every card different', () => {
    const d = lcDeck();
    expect(d.length).toBe(54);
    expect(new Set(d).size).toBe(54);
    expect(d.filter((c) => c[0] === 'X')).toEqual(['X1', 'X2']);
  });
  it('rank ignores the suit', () => {
    expect(lcRank('7h')).toBe(lcRank('7s'));
    expect(lcRank('Th')).toBe('T');
    expect(lcRank('X2')).toBe('X');
  });
});

describe('room and setup', () => {
  it('2–6 players; the admin sets size and limit only before the start', () => {
    const st = room(2);
    expect(fails(() => lcSetSize(st, 'u0', 7))).toBe('bad_size');
    expect(fails(() => lcSetSize(st, 'u1', 4))).toBe('not_admin');
    lcSetSize(st, 'u0', 3);
    lcJoin(st, 'u2', 'P2', T0);
    expect(fails(() => lcJoin(st, 'u3', 'P3', T0))).toBe('room_full');
    expect(fails(() => lcSetLimit(st, 'u0', 150))).toBe('bad_limit');
    for (const l of [100, 200, 300, 400]) { lcSetLimit(st, 'u0', l); expect(st.limit).toBe(l); }
    start(st);
    expect(fails(() => lcSetLimit(st, 'u0', 100))).toBe('in_progress');
    expect(fails(() => lcJoin(st, 'late', 'Late', T0))).toBe('in_progress');
    // players already seated can always come back
    expect(lcJoin(st, 'u1', 'P1', T0).seat).toBe(1);
  });
  it('one player cannot start; only the admin starts', () => {
    const st = room(1);
    expect(fails(() => start(st))).toBe('need_players');
    lcJoin(st, 'u1', 'P1', T0);
    expect(fails(() => lcStartRound(st, 'u1', lcDeck(), 's', 'c', T0))).toBe('not_admin');
  });
  it('deals 7 cards each, one face-up card starts the open pile, the rest is the closed deck', () => {
    const st = room(6);
    const ev = start(st, shuffle(lcDeck()));
    for (const p of st.players) expect(p.hand.length).toBe(7);
    expect(st.open.length).toBe(1);
    expect(st.jokerCard).not.toBeNull();
    expect(st.closed.length).toBe(54 - 42 - 1 - 1);
    conserved(st);
    const deal = ev.find((e) => e.e === 'deal');
    // the player clockwise from the dealer (the admin, seat 0) is dealt first and plays first; the dealer is last
    expect(deal && deal.e === 'deal' && deal.order).toEqual([1, 2, 3, 4, 5, 0]);
    expect(st.turn).toBe(1);
  });
  it('rejects a bad deck from the server', () => {
    const st = room(2);
    const d = lcDeck(); d[5] = d[6];
    expect(() => start(st, d)).toThrow();
  });
});

describe('privacy: nobody sees another player’s cards before a declaration', () => {
  it('a view carries only your own cards; others only as counts', () => {
    const st = room(3);
    start(st, shuffle(lcDeck()));
    const v = lcViewFor(st, 'u1');
    expect(v.hand).toEqual(st.players[1].hand);
    expect(v.result).toBeNull();
    const json = JSON.stringify(v);
    for (const c of st.players[0].hand) expect(json.includes(`"${c}"`) && v.openTop !== c).toBe(false);
    for (const c of st.players[2].hand) expect(json.includes(`"${c}"`) && v.openTop !== c).toBe(false);
    expect(v.players.map((p) => p.cardCount)).toEqual([7, 7, 7]);
  });
  it('closed-deck pickups are not announced; open pickups are (they were face up)', () => {
    const st = room(2);
    setup(st, [['9h', '2c'], ['Kd', '5s']], ['4d'], 0);
    lcAct(st, 'u0', { type: 'discard', cards: ['9h'] }, T0);
    const ev = lcAct(st, 'u0', { type: 'pick', from: 'closed' }, T0);
    const pick = ev.find((e) => e.e === 'pick');
    expect(pick && pick.e === 'pick' && pick.card).toBeNull();
  });
});

describe('turns, drops and pickups', () => {
  it('a normal turn: drop one card, pick one, the turn passes clockwise', () => {
    const st = room(3);
    setup(st, [['9h', '2c', '5d'], ['Kd', '5s'], ['3c', '3d']], ['4d'], 0);
    lcAct(st, 'u0', { type: 'discard', cards: ['9h'] }, T0);
    expect(st.step).toBe('pick');
    expect(lcViewFor(st, 'u0').options.pick).toEqual({ closed: true, open: true });
    lcAct(st, 'u0', { type: 'pick', from: 'open' }, T0);
    expect(st.players[0].hand.sort()).toEqual(['2c', '4d', '5d'].sort());
    expect(st.open).toEqual(['9h']); // my drop is now the open card for the next player
    expect(st.turn).toBe(1);
    conserved(st);
  });
  it('several cards of the same rank, any suits, go together; mixed ranks are refused', () => {
    const st = room(2);
    setup(st, [['7h', '7s', '7c', '7d', 'Ks'], ['2d']], ['4d'], 0);
    expect(fails(() => lcAct(st, 'u0', { type: 'discard', cards: ['7h', 'Ks'] }, T0))).toBe('mixed_ranks');
    lcAct(st, 'u0', { type: 'discard', cards: ['7h', '7s'] }, T0);
    lcAct(st, 'u0', { type: 'pick', from: 'closed' }, T0);
    expect(st.players[0].hand.length).toBe(4);
    expect(st.open.slice(-2)).toEqual(['7h', '7s']);
    conserved(st);
  });
  it('four of a kind can be dropped together and follows the normal pickup', () => {
    const st = room(2);
    setup(st, [['As', 'Ah', 'Ad', 'Ac', 'Ks'], ['2d']], ['4d'], 0);
    lcAct(st, 'u0', { type: 'discard', cards: ['As', 'Ah', 'Ad', 'Ac'] }, T0);
    expect(st.step).toBe('pick');
    expect(st.mustClosed).toBe(false);
    lcAct(st, 'u0', { type: 'pick', from: 'open' }, T0);
    expect(st.players[0].hand.sort()).toEqual(['4d', 'Ks']);
  });
  it('the server refuses cards you do not hold, duplicates, and an empty drop', () => {
    const st = room(2);
    setup(st, [['9h', '2c'], ['Kd', '5s']], ['4d'], 0);
    expect(fails(() => lcAct(st, 'u0', { type: 'discard', cards: ['Kd'] }, T0))).toBe('not_your_card');
    expect(fails(() => lcAct(st, 'u0', { type: 'discard', cards: ['9h', '9h'] }, T0))).toBe('bad_cards');
    expect(fails(() => lcAct(st, 'u0', { type: 'discard', cards: [] }, T0))).toBe('no_cards');
    expect(fails(() => lcAct(st, 'u0', { type: 'discard', cards: ['ZZ'] }, T0))).toBe('not_your_card');
  });
  it('only the player on turn can move; one drop and one pickup per turn', () => {
    const st = room(2);
    setup(st, [['9h', '2c'], ['Kd', '5s']], ['4d'], 0);
    expect(fails(() => lcAct(st, 'u1', { type: 'discard', cards: ['Kd'] }, T0))).toBe('not_your_turn');
    expect(fails(() => lcAct(st, 'u0', { type: 'pick', from: 'closed' }, T0))).toBe('drop_first');
    lcAct(st, 'u0', { type: 'discard', cards: ['9h'] }, T0);
    expect(fails(() => lcAct(st, 'u0', { type: 'discard', cards: ['2c'] }, T0))).toBe('pick_now');
    lcAct(st, 'u0', { type: 'pick', from: 'closed' }, T0);
    // the turn has passed: a second pickup is impossible
    expect(fails(() => lcAct(st, 'u0', { type: 'pick', from: 'closed' }, T0))).toBe('not_your_turn');
  });
  it('the open pickup is only the top card: the card the previous player left, never your own drop', () => {
    const st = room(2);
    setup(st, [['9h', '2c'], ['Kd', '5s']], ['8c', '4d'], 0);
    lcAct(st, 'u0', { type: 'discard', cards: ['9h'] }, T0);
    lcAct(st, 'u0', { type: 'pick', from: 'open' }, T0);
    expect(st.players[0].hand).toContain('4d');
    expect(st.players[0].hand).not.toContain('8c');
    expect(st.players[0].hand).not.toContain('9h');
  });
});

describe('matching the open card: no pickup', () => {
  it('dropping one card of the open card’s rank ends the turn with no pickup', () => {
    const st = room(2);
    setup(st, [['4h', '9c'], ['Kd']], ['4d'], 0);
    const ev = lcAct(st, 'u0', { type: 'discard', cards: ['4h'] }, T0);
    expect(ev.find((e) => e.e === 'discard')).toMatchObject({ matched: true, triple: false });
    expect(st.players[0].hand).toEqual(['9c']);
    expect(st.turn).toBe(1);
    expect(st.last?.from).toBe('none');
    conserved(st);
  });
  it('a matching pair also skips the pickup', () => {
    const st = room(2);
    setup(st, [['4h', '4s', '9c'], ['Kd']], ['4d'], 0);
    lcAct(st, 'u0', { type: 'discard', cards: ['4h', '4s'] }, T0);
    expect(st.players[0].hand).toEqual(['9c']);
    expect(st.turn).toBe(1);
  });
  it('a hand emptied by matching drops can only declare UNDER (0 points)', () => {
    const st = room(2);
    setup(st, [['4h'], ['Kd', 'Ks']], ['4d'], 0);
    lcAct(st, 'u0', { type: 'discard', cards: ['4h'] }, T0);
    lcAct(st, 'u1', { type: 'discard', cards: ['Kd'] }, T0);
    lcAct(st, 'u1', { type: 'pick', from: 'closed' }, T0);
    const v = lcViewFor(st, 'u0');
    expect(v.options.discard).toBe(false);
    expect(v.options.declare).toBe(true);
  });
});

describe('LOCAL RULE 1: exactly three of a kind must pick from the closed deck', () => {
  it('the pickup is compulsory and from the closed deck only', () => {
    const st = room(2);
    setup(st, [['8h', '8s', '8c', '2d'], ['Kd']], ['5c'], 0);
    lcAct(st, 'u0', { type: 'discard', cards: ['8h', '8s', '8c'] }, T0);
    expect(st.step).toBe('pick');
    expect(st.mustClosed).toBe(true);
    expect(lcViewFor(st, 'u0').options.pick).toEqual({ closed: true, open: false });
    expect(fails(() => lcAct(st, 'u0', { type: 'pick', from: 'open' }, T0))).toBe('must_closed');
    // the turn can't be finished without picking: the next player can't move yet
    expect(fails(() => lcAct(st, 'u1', { type: 'discard', cards: ['Kd'] }, T0))).toBe('not_your_turn');
    lcAct(st, 'u0', { type: 'pick', from: 'closed' }, T0);
    expect(st.players[0].hand.length).toBe(2);
    expect(st.turn).toBe(1);
    conserved(st);
  });
  it('applies even when the three match the open card', () => {
    const st = room(2);
    setup(st, [['8h', '8s', '8c', '2d'], ['Kd']], ['8d'], 0);
    const ev = lcAct(st, 'u0', { type: 'discard', cards: ['8h', '8s', '8c'] }, T0);
    expect(ev.find((e) => e.e === 'discard')).toMatchObject({ matched: true, triple: true });
    expect(st.step).toBe('pick');
    expect(st.turn).toBe(0);
    expect(fails(() => lcAct(st, 'u0', { type: 'pick', from: 'open' }, T0))).toBe('must_closed');
    lcAct(st, 'u0', { type: 'pick', from: 'closed' }, T0);
    expect(st.players[0].hand.length).toBe(2);
  });
  it('the timer cannot skip it either: an automatic pickup comes from the closed deck', () => {
    const st = room(2);
    setup(st, [['8h', '8s', '8c', '2d'], ['Kd']], ['5c'], 0);
    lcSetTimer(st, 'u0', true, T0);
    lcAct(st, 'u0', { type: 'discard', cards: ['8h', '8s', '8c'] }, T0);
    const ev = lcOnDeadline(st, T0 + 31_000);
    expect(ev.find((e) => e.e === 'pick')).toMatchObject({ from: 'closed', auto: true });
    expect(st.players[0].hand.length).toBe(2);
  });
});

describe('UNDER declaration', () => {
  it('needs 10 points or less', () => {
    const st = room(2);
    setup(st, [['9h', '2c'], ['Kd']], ['4d'], 0);
    expect(lcViewFor(st, 'u0').options.declare).toBe(false);
    expect(fails(() => lcAct(st, 'u0', { type: 'declare' }, T0))).toBe('over_declare');
    st.players[0].hand = ['9h', 'As'];
    expect(lcViewFor(st, 'u0').options.declare).toBe(true);
  });
  it('must come before the drop on that turn', () => {
    const st = room(2);
    setup(st, [['5h', '2c', '3d'], ['Kd']], ['4d'], 0);
    lcAct(st, 'u0', { type: 'discard', cards: ['5h'] }, T0);
    expect(fails(() => lcAct(st, 'u0', { type: 'declare' }, T0))).toBe('declare_first');
  });
  it('only on your own turn', () => {
    const st = room(2);
    setup(st, [['5h'], ['As']], ['4d'], 0);
    expect(fails(() => lcAct(st, 'u1', { type: 'declare' }, T0))).toBe('not_your_turn');
  });
});

/** Give four players fixed hands worth the spec's example totals and let `caller` (seat 0) declare. */
function declareWith(totals: number[], limit = 200) {
  const st = room(totals.length, { limit });
  // build hands from the deck that add up exactly to each total
  const pool = lcDeck().filter((c) => c[0] !== 'X');
  const take = (v: number) => {
    const hand: string[] = [];
    let left = v;
    while (left > 0) {
      const want = Math.min(left, 10);
      const i = pool.findIndex((c) => lcPoints(c) === want);
      hand.push(pool.splice(i, 1)[0]);
      left -= want;
    }
    return hand;
  };
  const hands = totals.map(take);
  setup(st, hands, [pool.pop()!], 0);
  st.players[0].hand = hands[0];
  if (totals[0] > 10) st.rules = { ...st.rules, declareMax: 99 }; // the spec's example B has a 12-point caller
  const ev = lcAct(st, 'u0', { type: 'declare' }, T0);
  return { st, ev, scores: st.result!.hands.map((h) => h.score) };
}

describe('LOCAL RULE 2: the caller must be strictly lower than every other player', () => {
  it('A. successful UNDER: caller 0, others their totals (4 · 8 · 12 · 17)', () => {
    const { st, scores } = declareWith([4, 8, 12, 17]);
    expect(st.result!.success).toBe(true);
    expect(scores).toEqual([0, 8, 12, 17]);
    expect(st.players.map((p) => p.total)).toEqual([0, 8, 12, 17]);
    expect(st.phase).toBe('reveal');
  });
  it('B. wrong UNDER, someone lower: caller 40, lowest 0, others their totals (12 · 5 · 18 · 25)', () => {
    const { st, scores } = declareWith([12, 5, 18, 25]);
    expect(st.result!.success).toBe(false);
    expect(st.result!.reason).toBe('lower');
    expect(scores).toEqual([40, 0, 18, 25]);
  });
  it('C. a tie is a wrong UNDER: caller 40, the tied player 0 (5 · 5 · 12 · 18)', () => {
    const { st, scores } = declareWith([5, 5, 12, 18]);
    expect(st.result!.success).toBe(false);
    expect(st.result!.reason).toBe('tie');
    expect(scores).toEqual([40, 0, 12, 18]);
  });
  it('the penalty is a flat 40 whatever the difference (no 20 or 20-plus-difference)', () => {
    expect(declareWith([10, 1, 30, 30]).scores[0]).toBe(40);
    expect(declareWith([2, 1, 30, 30]).scores[0]).toBe(40);
  });
  it('every player tied on the lowest total scores 0 after a wrong UNDER', () => {
    const { scores } = declareWith([7, 3, 3, 20]);
    expect(scores).toEqual([40, 0, 0, 20]);
  });
  it('the reveal shows every hand and marks the lowest', () => {
    const { st } = declareWith([12, 5, 18, 25]);
    const v = lcViewFor(st, 'u2');
    expect(v.result!.hands.length).toBe(4);
    expect(v.result!.hands.filter((h) => h.lowest).map((h) => h.seat)).toEqual([1]);
    expect(v.result!.hands[0].cards).toEqual(st.players[0].hand);
  });
});

describe('tournament', () => {
  it('scores carry over; reaching the limit eliminates; the last player standing wins', () => {
    const st = room(3, { limit: 100 });
    st.players[1].total = 90;
    st.players[2].total = 60;
    setup(st, [['As'], ['Ks'], ['5h']], ['4d'], 0);
    lcAct(st, 'u0', { type: 'declare' }, T0);
    // seat 1: 90 + 10 = 100 → out (reaching counts); seat 2: 65 stays in
    expect(st.players[1].out).toBe(true);
    expect(st.players[2].out).toBe(false);
    expect(st.phase).toBe('reveal');
    // the next round deals only the players still in; the dealer moves clockwise to the next one still in
    start(st);
    expect(st.players[1].hand.length).toBe(0);
    expect(st.players[0].hand.length).toBe(7);
    expect(st.dealer).toBe(2);
    expect(st.turn).toBe(0);
    st.players[0].hand = ['Ks', 'Kh', 'Kd', 'Kc'];
    st.players[2].hand = ['As'];
    st.jokerCard = null; st.jokerRank = null;
    st.closed = lcDeck().filter((c) => !['Ks', 'Kh', 'Kd', 'Kc', 'As', ...st.open].includes(c));
    st.turn = 2;
    lcAct(st, 'u2', { type: 'declare' }, T0);
    expect(st.players[0].total).toBe(40);
    st.players[0].total = 95;
    start(st);
    st.players[0].hand = ['Ks'];
    st.players[2].hand = ['As'];
    st.jokerCard = null; st.jokerRank = null;
    st.turn = 2; st.step = 'discard';
    const ev = lcAct(st, 'u2', { type: 'declare' }, T0);
    expect(st.players[0].out).toBe(true);
    expect(st.phase).toBe('ended');
    expect(st.winners).toEqual([2]);
    expect(ev.at(-1)).toEqual({ e: 'ended', winners: [2] });
    expect(fails(() => start(st))).toBe('bad_phase');
  });
  it('if the last round knocks everyone out at once, the lowest total wins', () => {
    const st = room(2, { limit: 100 });
    st.players[0].total = 95;
    st.players[1].total = 70;
    setup(st, [['7h'], ['5c', 'Kd', 'Ks', 'Kh']], ['4d'], 0);
    lcAct(st, 'u0', { type: 'declare' }, T0); // 7 < 35: success, caller 0, other +35 → 105 out; caller stays → winner
    expect(st.winners).toEqual([0]);
    const s2 = room(2, { limit: 100 });
    s2.players[0].total = 95;
    s2.players[1].total = 98;
    setup(s2, [['7h'], ['5c']], ['4d'], 0);
    lcAct(s2, 'u0', { type: 'declare' }, T0); // wrong: caller +40 → 135 out, other 0 → 98 stays → winner
    expect(s2.winners).toEqual([1]);
  });
  it('the dealer rotates clockwise every round and the player after the dealer starts', () => {
    const st = room(3);
    start(st);
    expect([st.dealer, st.turn]).toEqual([0, 1]);
    st.players[1].hand = ['As']; st.jokerCard = null; st.jokerRank = null; st.turn = 1; st.step = 'discard';
    lcAct(st, 'u1', { type: 'declare' }, T0);
    start(st);
    expect([st.dealer, st.turn]).toEqual([1, 2]);
  });
  it('the admin can call it off: the round in play is settled first', () => {
    const st = room(3);
    setup(st, [['As'], ['Ks'], ['5h']], ['4d'], 0);
    lcCallOff(st, 'u0', T0);
    expect(st.phase).toBe('playing');
    lcAct(st, 'u0', { type: 'declare' }, T0);
    expect(st.phase).toBe('ended');
    expect(st.winners).toEqual([0]);
  });
});

describe('number joker: one card under the closed deck makes its rank worth 0 for the round', () => {
  it('is turned up at the deal, before the open card, and every phone sees it', () => {
    const st = room(3);
    const deck = lcDeck();
    const ev = start(st, deck);
    // 21 cards dealt, then the number joker, then the open card
    expect(st.jokerCard).toBe(deck[21]);
    expect(st.open).toEqual([deck[22]]);
    expect(ev.find((e) => e.e === 'deal')).toMatchObject({ joker: deck[21] });
    for (const u of ['u0', 'u1', 'u2']) expect(lcViewFor(st, u).jokerCard).toBe(deck[21]);
    conserved(st);
  });
  it('cards of its rank count 0 (any suit); printed Jokers stay 0', () => {
    expect(lcValue('7h', '7')).toBe(0);
    expect(lcValue('7s', '7')).toBe(0);
    expect(lcValue('8s', '7')).toBe(8);
    expect(lcValue('Kd', 'K')).toBe(0);
    expect(lcValue('X1', '7')).toBe(0);
    expect(handTotal(['7h', '7c', 'Kd', 'As'], '7')).toBe(11);
  });
  it('a printed Joker turned up makes the Aces the number joker', () => {
    const st = room(2);
    const deck = lcDeck().filter((c) => c !== 'X1');
    deck.splice(14, 0, 'X1'); // 14 cards dealt, then the turned-up card
    start(st, deck);
    expect(st.jokerCard).toBe('X1');
    expect(st.jokerRank).toBe('A');
    expect(lcValue('Ah', st.jokerRank)).toBe(0);
  });
  it('the hand total, the UNDER limit and the scores all use it', () => {
    const st = room(2);
    setup(st, [['Ks', 'Kh', '3c'], ['Qd', '9c']], ['4d'], 0, 'Kd');
    const v = lcViewFor(st, 'u0');
    expect(v.points).toBe(3);
    expect(v.options.declare).toBe(true);
    lcAct(st, 'u0', { type: 'declare' }, T0);
    expect(st.result!.success).toBe(true);
    expect(st.result!.hands.map((h) => h.points)).toEqual([3, 19]);
    expect(st.result!.jokerCard).toBe('Kd');
    expect(st.players.map((p) => p.total)).toEqual([0, 19]);
  });
  it('a tie made by joker cards is still a wrong UNDER', () => {
    const st = room(2);
    setup(st, [['5h', '5s'], ['Qd', 'Js', '5c', '5d']], ['4d'], 0, 'Qh');
    // joker rank Q: player 1 has 0 + 10 + 5 + 5 = 20; player 0 has 10 → success
    lcAct(st, 'u0', { type: 'declare' }, T0);
    expect(st.result!.success).toBe(true);
    const s2 = room(2);
    setup(s2, [['5h', '4s'], ['Qd', 'Qs', '9c']], ['4d'], 0, 'Qh');
    lcAct(s2, 'u0', { type: 'declare' }, T0); // 9 vs 9 (Queens are 0)
    expect(s2.result!.reason).toBe('tie');
    expect(s2.result!.hands.map((h) => h.score)).toEqual([40, 0]);
  });
  it('stays under the deck all round: never drawn, never reshuffled', () => {
    const st = room(2);
    setup(st, [['9h', '2c'], ['Kd']], ['4d'], 0, '7s');
    st.open = [...st.closed, '4d'];
    st.closed = [];
    lcAct(st, 'u0', { type: 'discard', cards: ['9h'] }, T0);
    lcAct(st, 'u0', { type: 'pick', from: 'closed' }, T0);
    expect(st.jokerCard).toBe('7s');
    expect(st.closed).not.toContain('7s');
    conserved(st);
  });
  it('the timer drops the highest card by this round’s values (joker cards are 0)', () => {
    const st = room(2);
    setup(st, [['Kh', '9c'], ['2d']], ['4d'], 0, 'Ks');
    lcSetTimer(st, 'u0', true, T0);
    const ev = lcOnDeadline(st, T0 + 31_000);
    expect(ev.find((e) => e.e === 'discard')).toMatchObject({ cards: ['9c'] });
  });
});

describe('closed deck runs out', () => {
  it('the open pile except its top card is shuffled into a new closed deck', () => {
    const st = room(2);
    setup(st, [['9h', '2c'], ['Kd']], ['4d'], 0);
    st.open = [...st.closed, '4d'];
    st.closed = [];
    conserved(st);
    const ev = lcAct(st, 'u0', { type: 'discard', cards: ['9h'] }, T0).concat(lcAct(st, 'u0', { type: 'pick', from: 'closed' }, T0));
    expect(ev.some((e) => e.e === 'reshuffle')).toBe(true);
    expect(st.open).toEqual(['4d', '9h']);
    conserved(st);
  });
});

describe('leaving', () => {
  it('in the waiting room the seat is freed', () => {
    const st = room(3);
    lcLeave(st, 'u2', T0);
    expect(st.players.length).toBe(2);
    expect(fails(() => lcLeave(st, 'u0', T0))).toBe('admin_stays');
  });
  it('during a round the leaver’s cards go under the open pile and play carries on', () => {
    const st = room(3);
    start(st, shuffle(lcDeck()));
    const t = st.turn;
    lcLeave(st, uid(st, t), T0);
    expect(st.players[t].left).toBe(true);
    expect(st.players[t].hand.length).toBe(0);
    expect(st.turn).not.toBe(t);
    conserved(st);
    // a left player can't take the seat back
    expect(fails(() => lcJoin(st, uid(st, t), 'x', T0))).toBe('left_tournament');
  });
  it('when only one player is left the tournament ends', () => {
    const st = room(2);
    start(st, shuffle(lcDeck()));
    lcRemovePlayer(st, 'u0', 1, T0);
    expect(st.phase).toBe('ended');
    expect(st.winners).toEqual([0]);
  });
});

describe('computer players', () => {
  it('play whole tournaments by the rules without a stuck turn or a lost card', () => {
    for (let game = 0; game < 40; game++) {
      const n = 2 + (game % 5);
      const st = lcCreate({ admin: { uid: 'u0', name: 'Rc' }, now: T0, limit: LC_RULES.limits[game % 4] });
      for (let i = 1; i < n; i++) { const b = lcNewBot(st); lcJoin(st, b.uid, b.name, T0); }
      // the admin is played by a bot too, for the simulation
      st.players[0].uid = 'cpu:0'; st.adminUid = 'cpu:0';
      let now = T0, moves = 0;
      while (st.phase !== 'ended') {
        if (st.phase === 'lobby' || st.phase === 'reveal') { lcStartRound(st, 'cpu:0', shuffle(lcDeck()), 's', 'c', now); conserved(st); continue; }
        const task = lcNextBotTask(st, now);
        expect(task).not.toBeNull();
        now = task!.at;
        const before = st.players[st.turn].hand.length;
        const seat = st.turn, step = st.step;
        lcRunBot(st, task!.uid, now);
        if (st.phase === 'playing') {
          conserved(st);
          if (step === 'pick') expect(st.players[seat].hand.length).toBe(before + 1);
          for (const p of st.players) expect(p.hand.length).toBeLessThanOrEqual(7);
        }
        expect(++moves).toBeLessThan(200_000);
      }
      expect(st.winners!.length).toBeGreaterThan(0);
      for (const h of st.history) expect(h.scores.filter((s) => s !== null).length).toBeGreaterThanOrEqual(2);
    }
  });
});
