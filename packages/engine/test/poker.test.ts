import { describe, expect, it } from 'vitest';
import {
  pkAct, pkAgain, pkBestFive, pkCallOff, pkCategory, pkCreate, pkDeck, pkDescribe, pkEquity, pkJoin, pkLeave, pkNewBot, pkOnBoard, pkOnTurnTimeout, pkOptions, pkPot, pkReady, pkRunBot,
  pkScore, pkStartHand, pkViewFor, PK_RULES, type PkState,
} from '../src/poker';
import { shuffle } from '../src/cards';

const g = (s: string) => s.split(' ');
/** Seats a, b, c… Button = seat 0 on hand 1. `cards[i]` = seat i's two cards. */
function table(cards: string[], board: string, o: { mode?: string; chips?: number[] } = {}): PkState {
  const st = pkCreate({ admin: { uid: 'a', name: 'A' }, now: 0, mode: o.mode });
  for (let i = 1; i < cards.length; i++) pkJoin(st, 'abcdefghi'[i], 'ABCDEFGHI'[i], i, 0);
  o.chips?.forEach((c, i) => { st.players[i].chips = st.players[i].bought = c; });
  const n = cards.length, sb = n === 2 ? 0 : 1, order = Array.from({ length: n }, (_, k) => (sb + k) % n);
  const hs = cards.map(g), b = g(board), top: string[] = [];
  for (let r = 0; r < 2; r++) for (const s of order) top.push(hs[s][r]);
  const used = new Set([...top, ...b]), rest = pkDeck().filter((c) => !used.has(c));
  const deck = [...top, rest.pop()!, ...b.slice(0, 3), rest.pop()!, b[3], rest.pop()!, b[4]];
  pkStartHand(st, 'a', [...deck, ...rest], '', '', 0);
  return st;
}
const U = 'abcdefghi';
const act = (st: PkState, u: string, a: Parameters<typeof pkAct>[2]) => pkAct(st, u, a, 1);
const chips = (st: PkState) => st.players.reduce((a, p) => a + p.chips + p.total, 0);
const runout = (st: PkState) => { while (st.phase === 'runout') pkOnBoard(st, st.deadline!.at); };
const BOARD = '2h 7d 9c Jh 4s';

describe('hand ranking', () => {
  const cat = (s: string) => pkCategory(pkScore(g(s)));
  it('knows every hand', () => {
    expect(['Ah Kh Qh Jh Th 2c 3d', '9h 8h 7h 6h 5h Ah 2c', 'As 2s 3s 4s 5s Kd Kc', '9h 9c 9d 9s Ah 2c 3d', '9h 9c 9d As Ah 2c 3d', 'Ah 9h 7h 4h 2h Kc Kd', '9h 8c 7h 6d 5h Ah 2c', 'Ah 2c 3d 4h 5s Kc Kd',
      '9h 9c 9d As Kh 2c 3d', '9h 9c 5d 5s Ah 2c 3d', '9h 9c 5d 4s Ah Kc 3d', '9h 7c 5d 4s Ah Kc 2d'].map(cat)).toEqual([9, 8, 8, 7, 6, 5, 4, 4, 3, 2, 1, 0]);
  });
  it('breaks ties with kickers and splits equal hands', () => {
    expect(pkScore(g('Ah Ad Kc 7s 4d 3c 2h'))).toBeGreaterThan(pkScore(g('As Ac Qc 7s 4d 3c 2h')));
    expect(pkScore(g('Ah Kd Qc Js Td 3c 2h'))).toBe(pkScore(g('As Kc Qc Js Td 3d 2d')));
    expect(pkScore(g('6h 5h 4h 3h 2h Kc Kd'))).toBeGreaterThan(pkScore(g('5h 4h 3h 2h Ah Kc Kd')));
    expect(pkScore(g('Kh Kd Qc Qs 5d 5c Ah'))).toBe(pkScore(g('Kh Kd Qc Qs Ad 3c 2h')));
    expect(pkScore(g('Kh Kd Kc Qs Qd Qc Ah'))).toBe(pkScore(g('Kh Kd Kc Qs Qd 2c 3h')));
  });
  it('names hands and finds the five cards', () => {
    expect(pkDescribe(g('Ah Ad 8c 8s 4d 3c 2h'))).toBe('Two pair, Aces and 8s');
    expect(pkDescribe(g('6h 6d'))).toBe('Pair of 6s');
    expect(pkBestFive(g('Ah Kh Qh Jh Th 2c 3d')).sort()).toEqual(g('Ah Jh Kh Qh Th'));
    expect(pkScore(pkBestFive(g('Ah Ad 8c 8s 4d 3c')))).toBe(pkScore(g('Ah Ad 8c 8s 4d')));
  });
  it('equity is sensible', () => {
    expect(pkEquity(g('As Ah'), [], 1, 600)).toBeGreaterThan(0.75);
    expect(pkEquity(g('2s 7h'), [], 1, 600)).toBeLessThan(0.45);
  });
});

describe('blinds and turns', () => {
  it('three players: button, small, big; button acts first before the flop, small blind after', () => {
    const st = table(['Ah Kh', '2c 3c', '8d 8s'], BOARD);
    expect([st.dealer, st.sb, st.bb, st.turn]).toEqual([0, 1, 2, 0]);
    act(st, 'a', { type: 'call' }); act(st, 'b', { type: 'call' });
    expect(st.turn).toBe(2); // the big blind has the option
    expect(pkOptions(st, 2)).toMatchObject({ canCheck: true, canRaise: true, minTo: 20 });
    act(st, 'c', { type: 'check' });
    expect(st.board).toEqual(g('2h 7d 9c'));
    expect(st.turn).toBe(1);
  });
  it('heads-up: the button is the small blind, acts first before the flop and last after it', () => {
    const st = table(['Ah Kh', '2c 3c'], BOARD);
    expect([st.dealer, st.sb, st.bb, st.turn]).toEqual([0, 0, 1, 0]);
    act(st, 'a', { type: 'call' }); act(st, 'b', { type: 'check' });
    expect(st.turn).toBe(1);
  });
  it('hides hole cards; folded hands stay hidden after the hand', () => {
    const st = table(['Ah Kh', '2c 3c', '8d 8s'], BOARD);
    expect(JSON.stringify(pkViewFor(st, 'b'))).not.toMatch(/Ah|8d|8s|Kh/);
    act(st, 'a', { type: 'fold' }); act(st, 'b', { type: 'call' }); act(st, 'c', { type: 'check' });
    for (let i = 0; i < 3; i++) { act(st, 'b', { type: 'check' }); act(st, 'c', { type: 'check' }); }
    expect(st.phase).toBe('reveal');
    expect(st.result!.top).toBe(2);
    expect(JSON.stringify(pkViewFor(st, 'b'))).not.toMatch(/Ah|Kh/);
    act(st, 'a', { type: 'show' });
    expect(pkViewFor(st, 'b').players[0].cards).toEqual(g('Ah Kh'));
  });
});

describe('betting', () => {
  it('a raise must be at least the last raise', () => {
    const st = table(['Ah Kh', '2c 3c', '8d 8s'], BOARD);
    expect(() => act(st, 'a', { type: 'raise', to: 15 })).toThrow('smallest raise is to 20');
    act(st, 'a', { type: 'raise', to: 50 }); // a raise of 40
    expect(pkOptions(st, 1)!.minTo).toBe(90);
    expect(() => act(st, 'b', { type: 'check' })).toThrow('to call');
  });
  it('a short all-in does not reopen the betting', () => {
    const st = table(['Ah Kh', '2c 3c', '8d 8s'], BOARD, { chips: [1000, 1000, 130] });
    act(st, 'a', { type: 'raise', to: 100 }); act(st, 'b', { type: 'call' });
    act(st, 'c', { type: 'allin' }); // to 130: only 30 more, less than a full raise
    expect(st.turn).toBe(0);
    expect(pkOptions(st, 0)).toMatchObject({ toCall: 30, canRaise: false });
    expect(() => act(st, 'a', { type: 'raise', to: 400 })).toThrow('only call or fold');
    act(st, 'a', { type: 'call' }); act(st, 'b', { type: 'call' });
    expect(st.street).toBe('flop');
    expect(pkOptions(st, st.turn)!.canRaise).toBe(true); // a new street: open again
  });
  it('uncalled chips come back and everyone folding ends the hand', () => {
    const st = table(['Ah Kh', '2c 3c', '8d 8s'], BOARD);
    act(st, 'a', { type: 'raise', to: 500 }); act(st, 'b', { type: 'fold' }); act(st, 'c', { type: 'fold' });
    expect(st.result).toMatchObject({ by: 'folds', top: 0 });
    expect(st.players[0].chips).toBe(1015);
    expect(chips(st)).toBe(3000);
  });
  it('side pots: a short stack wins only what it matched', () => {
    // C has the best hand but only 100; A beats B for the side pot
    const st = table(['Kh Kd', 'Qc Qs', 'Ac Ad'], BOARD, { chips: [1000, 1000, 100] });
    act(st, 'a', { type: 'raise', to: 100 }); act(st, 'b', { type: 'call' }); act(st, 'c', { type: 'allin' });
    expect(st.street).toBe('flop');
    act(st, 'b', { type: 'raise', to: 200 }); act(st, 'a', { type: 'call' });
    expect(pkViewFor(st, 'a').pots.map((p) => p.amount)).toEqual([300, 400]);
    act(st, 'b', { type: 'check' }); act(st, 'a', { type: 'check' }); act(st, 'b', { type: 'check' }); act(st, 'a', { type: 'check' });
    expect(st.result!.won).toEqual({ 0: 400, 2: 300 });
    expect(chips(st)).toBe(2100);
  });
  it('all-in before the flop: cards face up, the board comes street by street, then the showdown', () => {
    const st = table(['Kh Kd', 'Qc Qs'], BOARD);
    act(st, 'a', { type: 'allin' });
    expect(pkOptions(st, 1)).toMatchObject({ toCall: 990, canRaise: false });
    act(st, 'b', { type: 'call' });
    expect(st.phase).toBe('runout');
    expect(pkViewFor(st, 'a').players[1].cards).toEqual(g('Qc Qs'));
    expect(st.board).toEqual([]);
    pkOnBoard(st, st.deadline!.at); expect(st.board.length).toBe(3);
    runout(st);
    expect(st.result!.top).toBe(0);
    expect(st.players.map((p) => p.chips)).toEqual([2000, 0]);
    expect(pkReady(st)).toBe(false);
    act(st, 'b', { type: 'refill' });
    expect(st.players[1].chips).toBe(1000);
    expect(pkReady(st)).toBe(true);
  });
  it('a split pot gives the odd chip to the first winner left of the button', () => {
    const st = table(['Ac Kc', 'Ad Kd', '2c 3c'], '2h 7d 9c Jh 4s', { chips: [1000, 1000, 1000] });
    act(st, 'a', { type: 'raise', to: 45 }); act(st, 'b', { type: 'call' }); act(st, 'c', { type: 'raise', to: 95 });
    act(st, 'a', { type: 'call' }); act(st, 'b', { type: 'call' });
    act(st, 'b', { type: 'check' }); act(st, 'c', { type: 'fold' }); act(st, 'a', { type: 'check' });
    for (let i = 0; i < 2; i++) { act(st, 'b', { type: 'check' }); act(st, 'a', { type: 'check' }); }
    expect(st.result!.won).toEqual({ 0: 142, 1: 143 });
  });
  it('time runs out: check if free, otherwise fold; twice in a row = sat out', () => {
    const st = table(['Ah Kh', '2c 3c', '8d 8s'], BOARD);
    pkOnTurnTimeout(st, st.deadline!.at);
    expect(st.players[0].folded).toBe(true);
    act(st, 'b', { type: 'call' }); act(st, 'c', { type: 'check' });
    act(st, 'b', { type: 'check' });
    pkOnTurnTimeout(st, st.deadline!.at);
    expect(st.players[2]).toMatchObject({ folded: false, last: null });
    act(st, 'b', { type: 'check' });
    pkOnTurnTimeout(st, st.deadline!.at);
    expect(st.players[2].sitOut).toBe(true);
    pkJoin(st, 'c', 'C', 0, 1);
    expect(st.players[2].sitOut).toBe(false);
  });
});

describe('tables', () => {
  it('a leaver folds, their seat can be taken in a ring game, and the host role moves on', () => {
    const st = table(['Ah Kh', '2c 3c', '8d 8s'], BOARD);
    pkLeave(st, 'a', 1);
    expect(st.adminUid).toBe('b');
    expect(st.players[0]).toMatchObject({ folded: true, left: true });
    act(st, 'b', { type: 'fold' });
    expect(st.phase).toBe('reveal');
    pkStartHand(st, null, shuffle(pkDeck()), '', '', 2);
    expect(pkJoin(st, 'z', 'Zed', 0, 2).seat).toBe(0);
    expect(st.players[0].inHand).toBe(false);
  });
  it('calling it off lets the hand finish, then the player who is up most wins', () => {
    const st = table(['Kh Kd', 'Qc Qs'], BOARD);
    pkCallOff(st, 'a');
    act(st, 'a', { type: 'raise', to: 60 }); act(st, 'b', { type: 'fold' });
    expect(st).toMatchObject({ phase: 'ended', winners: [0] });
  });
  for (const mode of ['ring', 'knockout']) it(`computer players finish whole games (${mode}): chips conserved, never stuck`, () => {
    for (let m = 0; m < 14; m++) {
      const n = 2 + (m % 8), st = pkCreate({ admin: { uid: 'cpu:99', name: 'Host' }, now: 0, mode, tableSize: 9 });
      while (st.players.length < n) { const b = pkNewBot(st); pkJoin(st, b.uid, b.name, b.avatar, 0); }
      let now = 0, guard = 0;
      const total = () => st.players.reduce((a, p) => a + p.chips + p.total - p.bought, 0);
      for (let h = 0; h < (mode === 'ring' ? 25 : 2000) && st.phase !== 'ended'; h++) {
        if (h && !pkReady(st)) break;
        pkStartHand(st, h ? null : 'cpu:99', shuffle(pkDeck()), '', '', now);
        while (st.phase === 'playing' || st.phase === 'runout') {
          if (++guard > 40_000) throw new Error('stuck');
          if ((st as PkState).phase === 'runout') pkOnBoard(st, st.deadline!.at); else pkRunBot(st, st.players[st.turn].uid, now += 10);
          expect(total()).toBe(0);
        }
        if (st.phase === 'reveal') expect(pkPot(st)).toBe(0);
        for (const p of st.players) { expect(p.chips).toBeGreaterThanOrEqual(0); if (mode === 'ring' && p.chips === 0) pkAct(st, p.uid, { type: 'refill' }, now); }
      }
      if (mode === 'knockout') {
        expect(st.phase).toBe('ended');
        expect(st.players.filter((p) => p.chips > 0).length).toBe(1);
        expect(new Set(st.players.map((p) => p.place)).size).toBe(n);
      }
    }
  }, 120_000);
  it('knockout ends at once when the last person is out and only computer players remain', () => {
    let early = 0;
    for (let m = 0; m < 12; m++) {
      const st = pkCreate({ admin: { uid: 'me', name: 'Rc' }, now: 0, mode: 'knockout', tableSize: 6 });
      while (st.players.length < 4) { const b = pkNewBot(st); expect(st.players.some((p) => p.avatar === b.avatar)).toBe(false); pkJoin(st, b.uid, b.name, b.avatar, 0); }
      for (let h = 0; h < 400 && st.phase !== 'ended'; h++) {
        pkStartHand(st, h ? null : 'me', shuffle(pkDeck()), '', '', 0);
        while (st.phase === 'playing' || st.phase === 'runout') {
          if ((st as PkState).phase === 'runout') { pkOnBoard(st, st.deadline!.at); continue; }
          const p = st.players[st.turn];
          if (p.uid !== 'me') pkRunBot(st, p.uid, 1);
          else { const o = pkViewFor(st, 'me').options.act!; pkAct(st, 'me', o.canRaise ? { type: 'raise', to: o.maxTo } : { type: o.canCheck ? 'check' : 'call' }, 1); }
        }
        if (st.players[0].chips === 0) expect(st.phase).toBe('ended');
      }
      expect(st.phase).toBe('ended');
      if (st.players.filter((p) => p.chips > 0).length > 1) early++;
      expect(st.players.filter((p) => p.place === 1).length).toBeGreaterThan(0);
      expect(st.players.every((p) => p.place !== null)).toBe(true);
    }
    expect(early).toBeGreaterThan(0);
  });
  it('knockout blinds go up every few hands', () => {
    expect(PK_RULES.levelHands).toBe(8);
  });
  it('play again: the host brings the same people back to the waiting room with fresh scores', () => {
    const st = pkCreate({ admin: { uid: 'a', name: 'A' }, now: 0 });
    for (const u of ['b', 'c']) pkJoin(st, u, u, 0, 0);
    pkStartHand(st, 'a', shuffle(pkDeck()), 's', 'c', 9);
    pkLeave(st, 'c', 1);
    pkCallOff(st, 'a');
    if (st.phase !== 'ended') pkLeave(st, 'b', 2);
    expect(st.phase).toBe('ended');
    expect(() => pkAgain(st, 'zz', 5)).toThrow();
    pkAgain(st, 'a', 5);
    expect(st.phase).toBe('lobby');
    expect(st.players.every((p) => p.chips === st.players[0].chips && p.place === null && p.total === 0)).toBe(true);
    expect(st.players.map((p) => p.uid)).not.toContain('c');
    pkJoin(st, 'd', 'D', 0, 6);
    pkStartHand(st, 'a', shuffle(pkDeck()), 's', 'c', 9);
    expect(st.phase).toBe('playing');
  });
});
void U;
