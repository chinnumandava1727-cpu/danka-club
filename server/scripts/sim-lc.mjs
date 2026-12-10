// Least Count end-to-end check against a running dev server.
//   cd server && npx wrangler dev --port 8787 --ip 127.0.0.1 --var AUTH_MODE:dev --var DEV_BOT_PACE:0.05
//   node scripts/sim-lc.mjs        (must print ALL CHECKS PASSED)
// Two people (Rc as admin and Srinu) play with two computer players until the tournament ends (limit 100).
// Checks: routing by code, joining only before the start, card privacy on every message, 54 cards always accounted
// for, the server refusing illegal moves (cards you don't hold, mixed ranks, open pickup after three of a kind,
// UNDER over 10 or after dropping), a resent move applied once, reconnecting to the same seat, scoring by the rules,
// elimination at the limit, and the fairness proof.
import { createHash, randomUUID } from 'node:crypto';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
const WSBASE = BASE.replace(/^http/, 'ws');
const NAMES = ['Rc', 'Srinu', 'Late'];
const token = (i) => `dev:lc${i}:${encodeURIComponent(NAMES[i])}`;
let failures = 0, checks = 0;
const check = (ok, what) => { checks++; if (!ok) { failures++; console.error('  FAIL', what); } };
const sha = (s) => createHash('sha256').update(s).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 60_000, what = 'condition') => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (fn()) return true; await sleep(30); }
  check(false, `timed out waiting for ${what}`);
  return false;
};
const rank = (c) => (c[0] === 'X' ? 'X' : c.slice(0, -1));
const pts = (c, jr = null) => (c[0] === 'X' || (jr && rank(c) === jr) ? 0 : c[0] === 'A' ? 1 : 'TJQK'.includes(c[0]) ? 10 : Number(c[0]));
const total = (h, jr = null) => h.reduce((a, c) => a + pts(c, jr), 0);

class Player {
  constructor(i, code) { this.i = i; this.code = code; this.view = null; this.errors = []; this.seq = 0; this.open(); }
  open() {
    this.ws = new WebSocket(`${WSBASE}/api/rooms/${this.code}/ws?game=leastcount&token=${encodeURIComponent(token(this.i))}`);
    this.closed = null;
    this.ws.onmessage = (m) => this.on(JSON.parse(m.data));
    this.ws.onclose = (e) => { this.closed = e.code; };
  }
  on(m) {
    if (m.t === 'error') { this.errors.push(m.code); return; }
    if (m.t !== 'lc_state') return;
    check(m.seq > this.seq, 'states arrive in order');
    this.seq = m.seq;
    this.view = m.view;
    const v = m.view;
    // privacy: before a declaration, a phone holds only its own cards
    if (v.phase === 'playing') {
      check(v.result === null, 'no reveal during play');
      const counts = v.players.reduce((a, p) => a + p.cardCount, 0);
      check(counts + v.closedCount + v.openCount + v.pending.length + (v.jokerCard ? 1 : 0) === 54, `54 cards accounted for (round ${v.round})`);
      check(!!v.jokerCard && v.jokerRank === (v.jokerCard[0] === 'X' ? 'A' : rank(v.jokerCard)), 'the number joker is shown under the deck');
      check(v.hand.length === v.players[v.you].cardCount, 'own hand matches the count everyone sees');
      check(v.points === total(v.hand, v.jokerRank), 'points match the hand (number joker = 0)');
    }
    for (const e of m.events) if (e.e === 'pick' && e.from === 'closed') check(e.card === null, 'closed pickups are never announced');
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  act(action, id = randomUUID()) { this.send({ t: 'lc_act', id, action }); return id; }
  async err(fn, code) {
    const n = this.errors.length;
    fn();
    await until(() => this.errors.length > n, 5000, `error ${code}`);
    check(this.errors.at(-1) === code, `server refuses with ${code} (got ${this.errors.at(-1)})`);
  }
}

async function main() {
  // create a Least Count room with 2 computer players, limit 100
  const res = await fetch(`${BASE}/api/rooms`, { method: 'POST', headers: { Authorization: `Bearer ${token(0)}`, 'content-type': 'application/json' }, body: JSON.stringify({ game: 'leastcount', seats: 4, bots: 2, limit: 100 }) });
  const { code, game } = await res.json();
  check(res.status === 201 && game === 'leastcount' && /^[A-Z2-9]{6}$/.test(code), 'room created');
  const info = await (await fetch(`${BASE}/api/rooms/${code}`)).json();
  check(info.game === 'leastcount' && info.exists, 'code is routed to Least Count');
  const rc = new Player(0, code);
  await until(() => rc.view, 10_000, 'admin view');
  const sr = new Player(1, code);
  await until(() => sr.view && rc.view.players.length === 4, 10_000, 'second player');
  check(rc.view.limit === 100 && rc.view.isAdmin, 'limit 100, Rc is admin');
  await sr.err(() => sr.send({ t: 'limit', limit: 300 }), 'not_admin');
  rc.send({ t: 'limit', limit: 100 });
  // a fifth person would fit (table of 4 grows? no: full)
  const late = new Player(2, code);
  await until(() => late.closed !== null, 5000, 'full table rejects');
  check(late.errors.includes('room_full'), 'full table rejects a newcomer');

  rc.send({ t: 'lc_start' });
  await until(() => rc.view.phase === 'playing', 10_000, 'round 1');
  check(rc.view.players.every((p) => p.cardCount === 7), '7 cards each');
  check(/^[0-9a-f]{64}$/.test(rc.view.commit), 'deck fingerprint published at the deal');
  const late2 = new Player(2, code);
  await until(() => late2.closed !== null, 5000, 'late join');
  check(late2.errors.includes('in_progress'), 'nobody joins once the tournament has started');

  let rounds = 0, tested = false, testedPick = false, resent = false, reconnected = false, lastRound = 0;
  const humans = [rc, sr];
  const deadline = Date.now() + 8 * 60_000;
  while (rc.view.phase !== 'ended' && Date.now() < deadline) {
    const v = rc.view;
    if (v.phase === 'reveal') {
      // check the reveal against the rules
      const r = v.result;
      if (r && r.round !== lastRound) {
        lastRound = r.round; rounds++;
        const c = r.hands.find((h) => h.seat === r.caller);
        const others = r.hands.filter((h) => h.seat !== r.caller);
        const ok = others.every((h) => c.points < h.points);
        check(r.success === ok, 'UNDER succeeds only when strictly lowest');
        check(c.points <= 10, 'the caller had 10 or less');
        const min = Math.min(...others.map((h) => h.points));
        for (const h of r.hands) check(h.points === total(h.cards, r.jokerRank), 'revealed points match the cards (number joker = 0)');
        for (const h of others) check(h.score === (ok ? h.points : h.points === min ? 0 : h.points), 'other players scored by the rules');
        check(c.score === (ok ? 0 : 40), 'caller scored 0 or the 40 penalty');
        check(sha(`${r.deck}|${r.salt}`) === r.commit, 'fairness proof matches the fingerprint');
        check(r.deck.split(' ').length === 54, 'the proven deck has 54 cards');
      }
      await sleep(200);
      if (rc.view.phase === 'reveal') rc.send({ t: 'lc_start' });
      await until(() => rc.view.phase !== 'reveal', 10_000, 'next round');
      continue;
    }
    const me = humans.find((h) => h.view && h.view.turn === h.view.you && h.view.phase === 'playing');
    if (!me) { await sleep(40); continue; }
    const mv = me.view;
    const seq0 = me.seq;
    if (!tested && mv.step === 'discard') {
      tested = true;
      await me.err(() => me.act({ type: 'discard', cards: ['ZZ'] }), 'not_your_card');
      const mixed = mv.hand.find((c) => rank(c) !== rank(mv.hand[0]));
      if (mixed) await me.err(() => me.act({ type: 'discard', cards: [mv.hand[0], mixed] }), 'mixed_ranks');
      if (mv.points > 10) await me.err(() => me.act({ type: 'declare' }), 'over_declare');
      await me.err(() => me.act({ type: 'pick', from: 'closed' }), 'drop_first');
      const notMe = humans.find((h) => h !== me);
      await notMe.err(() => notMe.act({ type: 'discard', cards: notMe.view.hand.slice(0, 1) }), 'not_your_turn');
      continue;
    }
    if (mv.step === 'discard') {
      const groups = {};
      for (const c of mv.hand) (groups[rank(c)] ??= []).push(c);
      const triple = Object.values(groups).find((g) => g.length === 3);
      if (mv.options.declare && mv.points <= 4) { me.act({ type: 'declare' }); }
      else if (!mv.hand.length) me.act({ type: 'declare' });
      else if (triple) {
        me.act({ type: 'discard', cards: triple });
        await until(() => me.view.step === 'pick' || me.view.turn !== me.view.you, 5000, 'triple drop');
        if (me.view.step === 'pick') {
          check(me.view.mustClosed && me.view.options.pick?.open === false, 'three of a kind: only the closed deck is offered');
          await me.err(() => me.act({ type: 'pick', from: 'open' }), 'must_closed');
          continue; // the pickup is the next move
        }
      } else {
        const best = Object.values(groups).sort((a, b) => total(b, mv.jokerRank) - total(a, mv.jokerRank))[0];
        const id = me.act({ type: 'discard', cards: best });
        if (!resent) {
          // the same move sent twice (a dropout resend) is applied once
          resent = true;
          me.act({ type: 'discard', cards: best }, id);
          await sleep(300);
          check(me.view.players[me.view.you].cardCount === mv.hand.length - best.length, 'a resent drop is applied once');
        }
      }
    } else if (mv.step === 'pick') {
      if (!testedPick) {
        testedPick = true;
        await me.err(() => me.act({ type: 'declare' }), 'declare_first');
      }
      const from = mv.options.pick?.open && mv.openTop && pts(mv.openTop, mv.jokerRank) <= 3 ? 'open' : 'closed';
      me.act({ type: 'pick', from });
    }
    await until(() => me.seq > seq0, 5000, 'move applied');
    if (!reconnected && rounds >= 1) {
      // drop Srinu's connection and come back: same seat, same cards
      reconnected = true;
      const before = sr.view.hand.slice().sort().join();
      const seatBefore = sr.view.you;
      sr.ws.close();
      await sleep(300);
      sr.open();
      const s0 = sr.seq;
      sr.seq = 0; // a new connection starts a fresh sequence check
      await until(() => sr.seq > 0, 5000, 'reconnect');
      void s0;
      check(sr.view.you === seatBefore, 'reconnect keeps the seat');
      if (sr.view.phase === 'playing' && sr.view.turn !== seatBefore) check(sr.view.hand.slice().sort().join() === before, 'reconnect keeps the cards');
    }
  }
  const v = rc.view;
  check(v.phase === 'ended', `tournament finished (${rounds} rounds)`);
  check(v.winners && v.winners.length >= 1, 'a winner is declared');
  const alive = v.players.filter((p) => !p.out && !p.left);
  check(alive.length <= 1 || v.callOff, 'only the winner is left standing');
  for (const p of v.players) if (p.out) check(p.total >= 100, `${p.name} was knocked out at the limit`);
  const sum = v.history.reduce((a, h) => a + h.scores.reduce((x, s) => x + (s ?? 0), 0), 0);
  check(sum === v.players.reduce((a, p) => a + p.total, 0), 'scoreboard totals add up');
  console.log(`${rounds} rounds played, ${checks} checks.`);
  console.log(failures ? `${failures} CHECKS FAILED` : 'ALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
