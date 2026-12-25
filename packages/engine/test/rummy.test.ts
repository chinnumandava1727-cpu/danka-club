import { describe, expect, it } from 'vitest';
import {
  RM_DECK_SIZE, RM_RULES, rmAct, rmAgain, rmArm, rmBest, rmBotMove, rmCallOff, rmCheckShow, rmCreate, rmDeck, rmGroupKind, rmJoin, rmLeave, rmNewBot, rmOnTurnTimeout,
  rmPoints, rmRunBot, rmSetup, rmStartDeal, rmTidy, rmViewFor, rmWildRank, type RmState,
} from '../src/rummy';
import { shuffle } from '../src/cards';

const g = (s: string) => s.split(' ');
/** A table with people a, b, c… and a stacked deck: hands in seat order, then the turned card, the open card, draws. */
function table(hands: string[], o: { mode?: string; turned?: string; open?: string; draws?: string } = {}): RmState {
  const st = rmCreate({ admin: { uid: 'a', name: 'A' }, now: 0, mode: o.mode });
  for (let i = 1; i < hands.length; i++) rmJoin(st, 'abcdef'[i], 'ABCDEF'[i], i, 0);
  const hs = hands.map(g), top: string[] = [];
  // dealer = last seat, so seat 0 is dealt first and plays first
  for (let r = 0; r < 13; r++) for (const h of hs) top.push(h[r]);
  top.push(o.turned ?? '2s1', o.open ?? '9c1', ...(o.draws ? g(o.draws) : []));
  const deck = [...top, ...rmDeck().filter((c) => !top.includes(c))];
  expect(new Set(deck).size).toBe(RM_DECK_SIZE);
  rmStartDeal(st, 'a', deck, 's', 'c', 0);
  return st;
}
const count = (st: RmState) => st.players.reduce((a, p) => a + p.hand.length, 0) + st.open.length + st.closed.length + st.dead.length + (st.turned ? 1 : 0);
const WIN = '3h0 4h0 5h0 6h0 7s0 8s0 9s0 Kh0 Kd0 Kc0 Qh0 Qd0 Qc0';
const JUNK = 'Ah0 3s0 5d0 7c0 9d0 Js0 Kc1 4d0 6c0 8h0 Td0 Qs0 Ac0';
const JUNK2 = 'Ah1 3s1 5d1 7c1 9d1 Js1 Kd1 4d1 6c1 8h1 Td1 Qs1 Ac1';

describe('rummy groups', () => {
  it('knows pure sequences, sequences with jokers and sets', () => {
    expect(rmGroupKind(g('4h0 5h0 6h1'), '2')).toBe('pure');
    expect(rmGroupKind(g('Ah0 2h0 3h0'), 'K')).toBe('pure');
    expect(rmGroupKind(g('Qh0 Kh0 Ah0'), '2')).toBe('pure');
    expect(rmGroupKind(g('Kh0 Ah0 2h0'), '9')).toBeNull();
    expect(rmGroupKind(g('4h0 XX0 6h1'), '2')).toBe('seq');
    expect(rmGroupKind(g('4h0 2c0 6h1'), '2')).toBe('seq');
    expect(rmGroupKind(g('4h0 5h0 7h0'), '2')).toBeNull();
    expect(rmGroupKind(g('Ks0 Kd0 Kh0'), '2')).toBe('set');
    expect(rmGroupKind(g('Ks0 Kd0 XX1'), '2')).toBe('set');
    expect(rmGroupKind(g('Ks0 Ks1 Kh0'), '2')).toBeNull();
    expect(rmGroupKind(g('Ks0 Kd0 Kh0 Kc0 XX0'), '2')).toBeNull();
    expect(rmGroupKind(g('4h0 5h0'), '2')).toBeNull();
  });
  it('a wild-joker card can stand as itself in a pure sequence', () => {
    expect(rmGroupKind(g('4h0 5h0 6h0'), '5')).toBe('pure');
    expect(rmGroupKind(g('5s0 5h0 5d0'), '5')).toBe('seq'); // three wild jokers stand for any sequence
  });
  it('counts points: A K Q J 10 = 10, jokers 0', () => {
    expect(['Ah0', 'Ks0', 'Td0', '7c0', 'XX0', '2s0'].map((c) => rmPoints(c, '2'))).toEqual([10, 10, 10, 7, 0, 0]);
    expect(rmWildRank('XX1')).toBe('A');
  });
  it('checks a show: a pure sequence, a second sequence, everything grouped', () => {
    expect(rmCheckShow([g('3h0 4h0 5h0 6h0'), g('7s0 8s0 9s0'), g('Kh0 Kd0 Kc0'), g('Qh0 Qd0 Qc0')], '2').ok).toBe(true);
    expect(rmCheckShow([g('3h0 XX0 5h0 6h0'), g('7s0 2d0 9s0'), g('Kh0 Kd0 Kc0'), g('Qh0 Qd0 Qc0')], '2')).toMatchObject({ ok: false, points: 80 });
    const one = rmCheckShow([g('3h0 4h0 5h0 6h0'), g('8d0 8s0 8c0'), g('Kh0 Kd0 Kc0'), g('9h0 9d0 9c0')], '2');
    expect(one.ok).toBe(false);
    expect(one.points).toBe(24 + 30 + 27 > 80 ? 80 : 81); // only the pure sequence is safe without a second one
  });
  it('tidies a group with the joker in the gap', () => {
    expect(rmTidy(g('6h1 XX0 4h0'), '2')).toEqual(g('4h0 XX0 6h1'));
    expect(rmTidy(g('Ah0 Kh0 Qh0'), '2')).toEqual(g('Qh0 Kh0 Ah0'));
  });
});

describe('best grouping', () => {
  it('finds a complete hand and the card to throw', () => {
    const b = rmBest(g(`${WIN} 5c1`), '2', true);
    expect(b.complete).toBe(true);
    expect(b.points).toBe(0);
    expect(b.thrown).toBe('5c1');
    expect(rmCheckShow(b.groups, '2').ok).toBe(true);
  });
  it('counts everything (max 80) without a pure sequence, and only pure ones without a second sequence', () => {
    expect(rmBest(g(JUNK), '2').points).toBe(80);
    expect(rmBest(g('3h0 4h0 5h0 8d0 8s0 8c0 Kh0 Kd0 3c0 4s0 6d0 9c0 Ts0'), '2').points).toBe(24 + 20 + 3 + 4 + 6 + 9 + 10);
  });
  it('is never worse than any grouping a player could show (random hands)', () => {
    for (let i = 0; i < 150; i++) {
      const d = shuffle(rmDeck()), wild = rmWildRank(d[30])!, h = d.slice(0, 13), b = rmBest(h, wild);
      const back = [...b.groups.flat(), ...b.loose].sort();
      expect(back).toEqual(h.slice().sort());
      expect(rmCheckShow([...b.groups, ...b.loose.map((c) => [c])], wild).points).toBe(b.points);
    }
  });
});

describe('a deal', () => {
  it('deals 13 each from 106 cards and hides everyone else’s cards', () => {
    const st = table([JUNK, JUNK2, WIN]);
    expect(st.players.map((p) => p.hand.length)).toEqual([13, 13, 13]);
    expect(count(st)).toBe(106);
    const v = JSON.stringify(rmViewFor(st, 'a'));
    expect(v).not.toContain('Kh0');
    expect(rmViewFor(st, 'a').hand).toEqual(g(JUNK));
  });
  it('draw then discard; not the card just taken from the open pile', () => {
    const st = table([JUNK, JUNK2]);
    expect(() => rmAct(st, 'b', { type: 'draw', from: 'closed' }, 1)).toThrow('Wait for your turn');
    expect(() => rmAct(st, 'a', { type: 'discard', card: 'Ah0' }, 1)).toThrow('Draw a card first');
    rmAct(st, 'a', { type: 'draw', from: 'open' }, 1);
    expect(() => rmAct(st, 'a', { type: 'discard', card: '9c1' }, 1)).toThrow('different one');
    rmAct(st, 'a', { type: 'discard', card: 'Ah0' }, 1);
    expect(st.turn).toBe(1);
    expect(st.open.at(-1)).toBe('Ah0');
    expect(count(st)).toBe(106);
  });
  it('a joker on the open pile can be taken only as the first draw of the deal', () => {
    const first = table([JUNK, JUNK2], { open: 'XX0' });
    rmAct(first, 'a', { type: 'draw', from: 'open' }, 1);
    expect(first.players[0].hand).toContain('XX0');
    const st = table([JUNK, JUNK2], { draws: 'XX0' });
    rmAct(st, 'a', { type: 'draw', from: 'closed' }, 1);
    rmAct(st, 'a', { type: 'discard', card: 'XX0' }, 1);
    expect(rmViewFor(st, 'b').options.drawOpen).toBe(false);
    expect(() => rmAct(st, 'b', { type: 'draw', from: 'open' }, 1)).toThrow('joker');
  });
  it('a correct show: losers pay their points to the winner, coins are conserved', () => {
    const st = table([WIN, JUNK, 'Ah1 2h1 3h1 4s1 5s1 6s1 Kd1 Ks1 8d1 8c1 Tc1 3d1 4c1'], { draws: '5c1' });
    rmAct(st, 'a', { type: 'draw', from: 'closed' }, 1);
    rmAct(st, 'a', { type: 'show', card: '5c1', groups: [g('3h0 4h0 5h0 6h0'), g('7s0 8s0 9s0'), g('Kh0 Kd0 Kc0'), g('Qh0 Qd0 Qc0')] }, 1);
    expect(st.phase).toBe('reveal');
    expect(st.players[1].points).toBe(80);
    expect(st.players[2].points).toBe(48); // the best grouping: 4-5-6 of spades and 8c joker Tc
    expect(st.players[0].coins).toBe(1000 + 80 + 48);
    expect(st.players.reduce((a, p) => a + p.coins, 0)).toBe(3000);
    expect(st.result!.hands[0].seat).toBe(0);
  });
  it('a wrong show costs 80; with two or more left the deal goes on, with one left it ends', () => {
    const st = table([JUNK, JUNK2, WIN]);
    rmAct(st, 'a', { type: 'draw', from: 'closed' }, 1);
    const h = st.players[0].hand, card = h[13];
    rmAct(st, 'a', { type: 'show', card, groups: [h.slice(0, 13)] }, 1);
    expect(st.players[0]).toMatchObject({ outcome: 'wrong', points: 80, inDeal: false });
    expect(st.phase).toBe('playing');
    expect(st.turn).toBe(1);
    expect(count(st)).toBe(106);
    rmAct(st, 'b', { type: 'drop' }, 1);
    expect(st.phase).toBe('reveal');
    expect(st.result).toMatchObject({ winner: 2, by: 'last' });
    expect(st.players[2].coins).toBe(1000 + 80 + 20);
  });
  it('drops: first 20, middle 40, only before drawing; 25 / 50 in a 201 pool', () => {
    const st = table([JUNK, JUNK2, WIN]);
    rmAct(st, 'a', { type: 'draw', from: 'closed' }, 1);
    expect(() => rmAct(st, 'a', { type: 'drop' }, 1)).toThrow('before drawing');
    rmAct(st, 'a', { type: 'discard', card: 'Ah0' }, 1);
    rmAct(st, 'b', { type: 'drop' }, 1);
    expect(st.players[1].points).toBe(20);
    rmAct(st, 'c', { type: 'draw', from: 'closed' }, 1);
    rmAct(st, 'c', { type: 'discard', card: 'Qh0' }, 1);
    rmAct(st, 'a', { type: 'drop' }, 1);
    expect(st.players[0].points).toBe(40);
    const p = table([JUNK, JUNK2], { mode: 'pool201' });
    rmAct(p, 'a', { type: 'drop' }, 1);
    expect(p.players[0].total).toBe(25);
  });
  it('three missed turns in a row = middle drop; a timeout after drawing throws the drawn card', () => {
    const st = table([JUNK, JUNK2, WIN]);
    for (let r = 0; r < 3; r++) {
      const t = st.deadline!.at;
      rmOnTurnTimeout(st, t);
      if (r === 2) break;
      for (const u of ['b', 'c']) { rmAct(st, u, { type: 'draw', from: 'closed' }, t); const p = st.players['abc'.indexOf(u)]; rmAct(st, u, { type: 'discard', card: p.hand[13] }, t); }
    }
    expect(st.players[0]).toMatchObject({ inDeal: false, outcome: 'middle', points: 40 });
    rmAct(st, 'b', { type: 'draw', from: 'closed' }, 1);
    const drawn = st.drawn!;
    rmOnTurnTimeout(st, st.deadline!.at);
    expect(st.open.at(-1)).toBe(drawn);
    expect(st.players[1].hand.length).toBe(13);
  });
  it('leaving mid-deal counts as a drop, and the host role moves on', () => {
    const st = table([JUNK, JUNK2, WIN]);
    rmLeave(st, 'a', 1);
    expect(st.players[0]).toMatchObject({ left: true, points: 20 });
    expect(st.adminUid).toBe('b');
    expect(st.turn).toBe(1);
    rmLeave(st, 'c', 1);
    expect(st.phase).toBe('ended');
    expect(st.players[1].coins).toBe(1040);
  });
  it('a closed deck that runs out is rebuilt from the open pile and dropped cards', () => {
    const st = table([JUNK, JUNK2, WIN]);
    rmAct(st, 'a', { type: 'drop' }, 1);
    st.open.unshift(...st.closed); st.closed = [];
    rmAct(st, 'b', { type: 'draw', from: 'closed' }, 1);
    expect(count(st)).toBe(106);
    expect(st.open.length).toBe(1);
  });
});

describe('matches', () => {
  it('points: new players sit in from the next deal; pool: only before the start', () => {
    const st = table([JUNK, JUNK2]);
    rmJoin(st, 'z', 'Zed', 3, 1);
    expect(st.players[2]).toMatchObject({ inDeal: false, dealt: false });
    rmAct(st, 'a', { type: 'drop' }, 1);
    rmStartDeal(st, null, shuffle(rmDeck()), '', '', 2);
    expect(st.players[2].inDeal).toBe(true);
    const p = table([JUNK, JUNK2], { mode: 'pool101' });
    expect(() => rmJoin(p, 'z', 'Zed', 3, 1)).toThrow('already started');
  });
  it('setup is the host’s, before the first deal', () => {
    const st = rmCreate({ admin: { uid: 'a', name: 'A' }, now: 0 });
    rmJoin(st, 'b', 'B', 0, 0);
    expect(() => rmSetup(st, 'b', { mode: 'pool101' })).toThrow('host');
    rmSetup(st, 'a', { mode: 'pool101', pointValue: 5 });
    expect(st).toMatchObject({ mode: 'pool101', pointValue: 5 });
    rmCallOff(st, 'a');
    expect(st.phase).toBe('ended');
  });
  for (const mode of ['points', 'pool101', 'pool201']) it(`computer players finish whole matches (${mode}): every card accounted for, coins conserved`, () => {
    for (let m = 0; m < 12; m++) {
      const n = 2 + (m % 5), st = rmCreate({ admin: { uid: 'cpu:99', name: 'Host' }, now: 0, mode });
      while (st.players.length < n) { const b = rmNewBot(st); rmJoin(st, b.uid, b.name, b.avatar, 0); }
      let now = 0, guard = 0;
      for (let d = 0; d < (mode === 'points' ? 6 : 200) && st.phase !== 'ended'; d++) {
        rmStartDeal(st, d ? null : 'cpu:99', shuffle(rmDeck()), '', '', now);
        while ((st as RmState).phase === 'playing') { if (++guard > 60_000) throw new Error('stuck'); rmRunBot(st, st.players[st.turn].uid, now += 10); expect(count(st)).toBe(106); }
        rmArm(st, now);
        if ((st as RmState).phase !== 'ended') expect(st.deadline!.at).toBe(now + RM_RULES.nextSeconds * 1000);
        expect(st.players.reduce((a, p) => a + p.coins - p.bought, 0)).toBe(0);
      }
      if (mode !== 'points') { expect(st.phase).toBe('ended'); expect(st.winners!.length).toBe(1); }
    }
  });
  it('a computer player never tries a move the rules refuse', () => {
    const st = table([WIN, JUNK]);
    expect(rmBotMove(st, 0).type).toBe('draw');
  });
  it('a pool match ends when the last person is out and only computer players remain', () => {
    const st = table([WIN, JUNK, JUNK2], { mode: 'pool101' });
    st.players[0].uid = 'cpu:1'; st.players[1].uid = 'cpu:2'; st.players[2].total = 90; st.adminUid = st.players[2].uid;
    while (st.turn !== 0) rmOnTurnTimeout(st, 1);
    rmAct(st, 'cpu:1', { type: 'draw', from: 'closed' }, 1);
    const hand = st.players[0].hand, extra = hand.find((c) => !WIN.split(' ').includes(c))!;
    rmAct(st, 'cpu:1', { type: 'show', card: extra, groups: [g('3h0 4h0 5h0 6h0'), g('7s0 8s0 9s0'), g('Kh0 Kd0 Kc0'), g('Qh0 Qd0 Qc0')] }, 1);
    expect(st.players[2].out).toBe(true);
    expect(st.players[1].out).toBe(false);
    expect(st.phase).toBe('ended');
    expect(st.winners).toEqual([0]);
  });
  it('play again: the host brings the same people back to the waiting room with fresh scores', () => {
    const st = rmCreate({ admin: { uid: 'a', name: 'A' }, now: 0, mode: 'pool101' });
    for (const u of ['b', 'c']) rmJoin(st, u, u, 0, 0);
    rmStartDeal(st, 'a', shuffle(rmDeck()), 's', 'c', 9);
    rmLeave(st, 'c', 1);
    rmCallOff(st, 'a');
    if (st.phase !== 'ended') rmLeave(st, 'b', 2);
    expect(st.phase).toBe('ended');
    expect(() => rmAgain(st, 'zz', 5)).toThrow();
    rmAgain(st, 'a', 5);
    expect(st.phase).toBe('lobby');
    expect(st.players.every((p) => p.total === 0 && !p.out && p.hand.length === 0)).toBe(true);
    expect(st.players.map((p) => p.uid)).not.toContain('c');
    rmJoin(st, 'd', 'D', 0, 6);
    rmStartDeal(st, 'a', shuffle(rmDeck()), 's', 'c', 9);
    expect(st.phase).toBe('playing');
  });
});
