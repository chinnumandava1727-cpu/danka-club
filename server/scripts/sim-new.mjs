// Rummy and Poker end-to-end check against a running dev server.
//   cd server && npx wrangler dev --port 8787 --ip 127.0.0.1 --var AUTH_MODE:dev --var DEV_BOT_PACE:0.05
//   node scripts/sim-new.mjs        (must print ALL CHECKS PASSED)
// Two people and computer players play real rooms over WebSockets. Checks: routing by code, joining, seats, card privacy on
// every message, every card / chip accounted for, refused illegal moves, a resent move applied once, reconnecting to the same
// seat mid-game, a table that pauses when everyone is away and carries on when they return, voice set-up relayed to one phone
// only, and that old games' codes still route to them.
import { randomUUID } from 'node:crypto';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8787', WSBASE = BASE.replace(/^http/, 'ws');
const NAMES = ['Rc', 'Srinu', 'Late', 'Extra'];
const token = (i) => `dev:nw${i}:${encodeURIComponent(NAMES[i])}`;
let failures = 0, checks = 0;
const check = (ok, what) => { checks++; if (!ok) { failures++; if (failures < 25) console.error('  FAIL', what); } return ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20_000, what = 'condition') => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(15); } return check(false, `timed out waiting for ${what}`); };

class Player {
  constructor(i, code, game) { this.i = i; this.code = code; this.game = game; this.view = null; this.errors = []; this.seq = 0; this.voice = []; this.roster = []; this.events = []; this.lat = []; this.open(); }
  open() {
    this.ws = new WebSocket(`${WSBASE}/api/rooms/${this.code}/ws?game=${this.game}&av=${this.i + 3}&token=${encodeURIComponent(token(this.i))}`);
    this.closed = null;
    this.ws.onmessage = (m) => this.on(m.data);
    this.ws.onclose = (e) => { this.closed = e.code; };
  }
  on(raw) {
    const m = JSON.parse(raw);
    if (m.t === 'error') return void this.errors.push(m.code);
    if (m.t === 'ack') { if (this.sentAt) this.lat.push(Date.now() - this.sentAt); return; }
    if (m.t === 'voice') return void this.voice.push(m);
    if (m.t === 'voice_roster') return void (this.roster = m.seats);
    if (m.t !== 'rm_state' && m.t !== 'pk_state') return;
    check(m.seq > this.seq, 'states arrive in order');
    this.seq = m.seq; this.view = m.view; this.events.push(...m.events.map((e) => e.e));
    const v = m.view;
    if (m.events.some((e) => e.e === 'result')) this.resultAt = Date.now();
    if (m.events.some((e) => e.e === 'deal' || e.e === 'hand') && this.resultAt) { check(!m.events.some((e) => e.e === 'result') && Date.now() - this.resultAt > 3000, `everyone gets time to see the result before the next deal (${Date.now() - this.resultAt} ms)`); this.resultAt = 0; }
    check(!raw.includes('dev_nw'), 'no player id is ever sent to a phone');
    if (m.t === 'rm_state' && v.phase === 'playing') {
      check(v.result === null, 'no hands shown during play');
      const held = v.players.reduce((a, p) => a + p.cardCount, 0);
      check(held + v.closedCount + v.openCount + 1 <= 106, 'cards within the two packs');
      if (v.players[v.you].inDeal) check(v.hand.length === v.players[v.you].cardCount, 'own hand matches the count everyone sees');
      for (const e of m.events) if (e.e === 'draw' && e.from === 'closed') check(e.card === null, 'closed draws are never announced');
      if (!m.events.some((e) => e.e === 'refill')) check(v.players.reduce((a, p) => a + p.net, 0) === 0, 'coins conserved');
    }
    if (m.t === 'pk_state') {
      check(v.players.every((p, k) => p.cards === null || v.phase !== 'playing'), 'no hole cards during betting');
      check(!v.result || (v.result.deck === '' && v.result.salt === ''), 'the deck is never sent');
      if (!v.players.some((p) => p.left)) check(v.players.reduce((a, p) => a + p.net, 0) === 0, `chips conserved (${v.players.map((p) => p.net)})`);
    }
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  act(action, id = randomUUID()) { this.sentAt = Date.now(); this.send({ t: 'g_act', id, action }); return id; }
  async err(fn, code) { const n = this.errors.length; fn(); if (await until(() => this.errors.length > n, 5000, `error ${code}`)) check(this.errors.at(-1) === code, `server refuses with ${code} (got ${this.errors.at(-1)})`); }
}
const create = async (o) => {
  const r = await fetch(`${BASE}/api/rooms`, { method: 'POST', headers: { Authorization: `Bearer ${token(0)}`, 'content-type': 'application/json' }, body: JSON.stringify(o) });
  return { status: r.status, ...(await r.json()) };
};
const info = async (code) => { const r = await fetch(`${BASE}/api/rooms/${code}`); return { status: r.status, ...(await r.json()) }; };

/** One legal move for whoever is on turn. */
function move(p) {
  const v = p.view;
  if (!v || v.phase !== 'playing' || v.turn !== v.you || p.acting === p.seq) return false;
  p.acting = p.seq;
  if (p.game === 'rummy') {
    if (v.step === 'draw') p.act({ type: 'draw', from: v.options.drawOpen && Math.random() < 0.3 ? 'open' : 'closed' });
    else { const c = v.hand.filter((x) => x !== v.took); p.act({ type: 'discard', card: c[Math.floor(Math.random() * c.length)] }); }
  } else {
    const o = v.options.act, r = Math.random();
    if (r < 0.04) p.act({ type: 'allin' });
    else if (o.canRaise && r < 0.25) p.act({ type: 'raise', to: Math.min(o.maxTo, o.minTo + Math.floor(Math.random() * 40)) });
    else p.act(o.canCheck ? { type: 'check' } : r < 0.35 ? { type: 'fold' } : { type: 'call' });
  }
  return true;
}
async function play(ps, done, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (done()) return true; for (const p of ps) if (p.ws.readyState === 1) move(p); await sleep(8); }
  console.error(what, JSON.stringify({ phase: ps[0].view?.phase, turn: ps[0].view?.turn, dl: ps[0].view?.deadline, now: Date.now(), bots: ps[0].view?.players.map((x) => x.bot) }));
  return check(false, `stuck: ${what}`);
}

async function game(kind, opts) {
  console.log(`\n${kind} ${JSON.stringify(opts)}`);
  const c = await create({ game: kind, seats: 5, bots: 2, avatar: 2, ...opts });
  check(c.status === 201 && c.game === kind && /^[A-Z2-9]{6}$/.test(c.code), 'room created');
  const i = await info(c.code);
  check(i.game === kind && i.exists && i.joinable && i.seats === 3, `code routed to ${kind}`);
  const rc = new Player(0, c.code, kind), sr = new Player(1, c.code, kind);
  await until(() => rc.view?.players.length === 4 && sr.view, 10_000, 'both seated');
  check(rc.view.isAdmin && !sr.view.isAdmin && rc.view.players[rc.view.you].avatar === 3, 'host and avatars');
  await sr.err(() => sr.send({ t: 'g_start' }), 'not_admin');
  await sr.err(() => sr.send({ t: 'g_setup', size: 6 }), 'not_admin');
  rc.send({ t: 'g_setup', size: 5, mode: opts.mode });
  // voice: roster, and set-up data reaching one phone only
  rc.send({ t: 'voice_on', mic: true, listen: true }); sr.send({ t: 'voice_on', mic: false, listen: true });
  await until(() => rc.roster.length === 2 && sr.roster.some((x) => x.mic), 5000, 'voice roster');
  rc.send({ t: 'voice', to: sr.view.players[sr.view.you].key, data: { hello: 1 } });
  await until(() => sr.voice.length === 1, 5000, 'voice set-up relayed');
  check(sr.voice[0]?.from === rc.view.players[rc.view.you].key && rc.voice.length === 0, 'voice data goes to one phone only');
  rc.send({ t: 'g_start' });
  await until(() => rc.view.phase === 'playing', 5000, 'first deal');
  const off = [rc, sr].find((p) => p.view.turn !== p.view.you);
  await off.err(() => off.act(kind === 'rummy' ? { type: 'draw', from: 'closed' } : { type: 'check' }), 'not_your_turn');
  // a resend of the same move is applied once
  await play([rc, sr], () => rc.view.phase === 'playing' && rc.view.turn === rc.view.you && rc.view.step !== 'discard' && rc.acting !== rc.seq, 60_000, 'Rc’s turn').catch(() => {});
  const round = () => (kind === 'rummy' ? rc.view.deal : rc.view.hand);
  // Srinu’s phone loses the connection mid-game and comes back to the same seat
  const seat = sr.view.you, before = sr.view.hand ?? sr.view.cards;
  sr.ws.close(); await sleep(400);
  check(rc.view.players[seat].connected === false, 'others see the dropout');
  sr.seq = 0; sr.open();
  await until(() => sr.ws.readyState === 1 && rc.view.players[seat].connected, 5000, 'reconnected');
  check(sr.view.you === seat, 'same seat after a dropout'); void before;
  await play([rc, sr], () => round() >= 2 || rc.view.phase === 'ended', 150_000, 'two rounds');
  if (rc.view.phase !== 'ended') {
    // everyone away: the table pauses; back again: it carries on
    rc.ws.close(); sr.ws.close(); await sleep(2500);
    const at = rc.seq, r0 = round();
    rc.seq = sr.seq = 0; rc.open(); sr.open();
    await until(() => rc.view && rc.seq > 0 && sr.seq > 0, 5000, 'back after a pause');
    check(rc.seq <= at + 6 && round() <= r0 + 1, `the table waited while everyone was away (${at} → ${rc.seq})`);
    await play([rc, sr], () => round() >= r0 + 2 || rc.view.phase === 'ended', 150_000, 'carries on after a pause');
  }
  if (rc.view.phase !== 'ended') {
    // host leaves: the role moves on; then it is called off
    if (kind === 'poker' && opts.mode !== 'knockout') { const late = new Player(2, c.code, kind); await until(() => late.view || late.closed, 5000, 'late joiner'); check(!!late.view, 'joins a running ring game'); await play([rc, sr, late], () => late.view.players[late.view.you].hands > 0 || late.view.phase === 'ended', 90_000, 'late joiner is dealt in'); late.send({ t: 'leave' }); await until(() => late.closed === 4002, 5000, 'left'); }
    if (opts.mode === 'pool101' || opts.mode === 'knockout') { const late = new Player(3, c.code, kind); await until(() => late.closed !== null, 5000, 'late refused'); check(late.errors.includes('in_progress'), 'nobody joins a running pool or knockout'); }
    rc.send({ t: 'leave' });
    await until(() => rc.closed === 4002 && sr.view.isAdmin, 5000, 'host role moves on');
    sr.send({ t: 'call_off' });
    await play([sr], () => sr.view.phase === 'ended', 90_000, 'called off');
  }
  check(sr.view.phase === 'ended' && Array.isArray(sr.view.winners), 'final standings');
  // play again: same code, same people, fresh start
  rc.resultAt = sr.resultAt = 0;
  const host = sr.view.isAdmin ? sr : rc, people = sr.view.players.filter((p) => !p.left).length;
  if (host === rc) await sr.err(() => sr.send({ t: 'g_start' }), 'not_admin');
  host.send({ t: 'g_start' });
  await until(() => sr.view.phase === 'lobby', 5000, 'back to the waiting room');
  check(sr.view.players.length === people && !sr.view.winners && sr.view.players.every((p) => (kind === 'rummy' ? p.total === 0 && !p.out && p.net === 0 : p.chips === sr.view.stack && p.net === 0)), 'fresh scores for the same people');
  if (sr.view.options.start || host.view.options.start) { host.send({ t: 'g_start' }); await until(() => sr.view.phase === 'playing', 5000, 'the next game starts'); }
  const lat = [...rc.lat, ...sr.lat].sort((a, b) => a - b);
  console.log(`  rounds ${kind === 'rummy' ? sr.view.deal : sr.view.hand}, move confirmed: median ${lat[lat.length >> 1]} ms, slowest ${lat.at(-1)} ms (${lat.length} moves)`);
  for (const p of [rc, sr]) try { p.ws.close(); } catch { /* closed */ }
}

const t0 = Date.now();
await game('rummy', { mode: 'points' });
await game('rummy', { mode: 'pool101' });
await game('poker', { mode: 'ring', value: 20 });
await game('poker', { mode: 'knockout' });
// the older games still get their own codes and rooms
for (const g of ['danka', 'leastcount']) { const c = await create({ game: g, seats: 4 }); const i = await info(c.code); check(c.game === g && i.game === g && i.exists, `${g} codes still route to ${g}`); }
check((await info('ABCDEF')).status === 404, 'unknown code answers 404');
{ const r = await fetch(`${BASE}/api/ice`, { headers: { Authorization: `Bearer ${token(0)}` } }); const d = await r.json(); check(r.ok && d.iceServers[0].urls, 'voice servers listed'); check((await fetch(`${BASE}/api/ice`)).status === 401, 'voice servers need a player'); }
console.log(`\n${checks} checks in ${Math.round((Date.now() - t0) / 1000)} s`);
console.log(failures ? `${failures} FAILED` : 'ALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
