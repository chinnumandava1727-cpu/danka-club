import { DurableObject } from 'cloudflare:workers';
import {
  type LcEvent, type LcState, GameError, LC_RULES, commitmentInput, isBotUid, lcAct, lcCallOff, lcCreate, lcDeck, lcJoin, lcLeave, lcNewBot,
  lcNextBotTask, lcOnDeadline, lcRemovePlayer, lcRunBot, lcSeatOf, lcSetConnected, lcSetLimit, lcSetSize, lcSetTimer, lcStartRound, lcViewFor,
  randomHex, sha256Hex, shuffle,
} from '@danka/engine';
import { ROOM_TTL_MS } from './codes';
import { CLOSE, THROWABLES, type ClientMsg, type ServerMsg } from './protocol';
import type { Env } from './index';
import { lcHits, report } from './stats';

interface Saved {
  game: LcState;
  code: string;
  seq: number;
  /** Recent move ids, so a move resent after a dropout is never applied twice. */
  recent: string[];
  botAt?: number | null;
  botUid?: string | null;
}

interface Attachment { uid: string; name: string }

const RECENT_MAX = 400;
/** Extra time before the server plays a timed-out turn, so a last-moment tap on a slow network still counts. */
const TURN_GRACE_MS = 1500;
const MAX_MSGS_PER_SEC = 20;

/**
 * One instance per Least Count room code: the only place that knows the deck, every hand, whose turn it is and
 * the scores. Phones send intentions; every drop, pickup and UNDER is checked here by the rules engine.
 */
export class LcRoom extends DurableObject<Env> {
  private s: Saved | null = null;
  private buckets = new WeakMap<WebSocket, { tokens: number; at: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<Saved>('room');
      this.s = saved && saved.game?.kind === 'leastcount' && saved.game.v === 1 ? saved : null;
    });
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') return this.init(await req.json());
    if (url.pathname === '/info') return Response.json(this.info());
    if (url.pathname === '/ws') return this.openSocket(req);
    return new Response('Not found', { status: 404 });
  }

  private async init(body: { code: string; uid: string; name: string; seats?: number; bots?: number; limit?: number }): Promise<Response> {
    if (this.s) return Response.json({ error: 'exists' }, { status: 409 });
    const now = Date.now();
    const rules = { ...LC_RULES, limits: [...LC_RULES.limits] };
    const game = lcCreate({ rules, admin: { uid: body.uid, name: body.name }, now, tableSize: body.seats, limit: body.limit });
    game.timerOn = true; // every turn is timed by default (30 s); the admin can switch it off in Settings
    this.s = { game, code: body.code, seq: 1, recent: [] };
    // "Play with computer": seat the computer players at once (the table grows to fit them)
    const bots = Math.max(0, Math.min(rules.maxPlayers - 1, Math.floor(Number(body.bots) || 0)));
    if (bots) game.tableSize = Math.max(game.tableSize, bots + 1);
    for (let k = 0; k < bots; k++) { const b = lcNewBot(game); lcJoin(game, b.uid, b.name, now); }
    await this.persist();
    await this.scheduleAlarm();
    return Response.json({ code: body.code });
  }

  private info() {
    if (!this.s) return { exists: false };
    const g = this.s.game;
    return {
      exists: true,
      game: 'leastcount' as const,
      phase: g.phase,
      round: g.round,
      seats: g.players.length,
      tableSize: g.tableSize,
      full: g.players.length >= g.tableSize,
      joinable: g.phase === 'lobby' && g.players.length < g.tableSize,
      closed: g.phase === 'ended',
      expired: this.expired(),
      players: g.players.map((p) => p.name),
    };
  }

  /** Rooms that never start expire after 24 hours, like Danka rooms. */
  private expired(): boolean {
    return !!this.s && this.s.game.round === 0 && this.s.game.phase === 'lobby' && Date.now() - this.s.game.createdAt > ROOM_TTL_MS;
  }

  private async openSocket(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const uid = req.headers.get('x-uid')!;
    const name = req.headers.get('x-name') ?? 'Player';
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    const reject = (code: string, message: string) => {
      server.accept();
      server.send(JSON.stringify({ t: 'error', code, message } satisfies ServerMsg));
      server.close(CLOSE.REJECTED, code);
      return new Response(null, { status: 101, webSocket: client });
    };
    if (!this.s) return reject('room_not_found', 'No room with that code.');
    if (this.expired()) return reject('room_expired', 'This room code has expired. Ask for a new one.');
    let events: LcEvent[];
    try {
      events = lcJoin(this.s.game, uid, name, Date.now()).events;
      const pic = req.headers.get('x-avatar'), seat = this.s.game.players.find((p) => p.uid === uid);
      if (pic !== null && seat) seat.avatar = Number(pic) || 0;
    } catch (e) {
      if (e instanceof GameError) return reject(e.code, e.message);
      throw e;
    }
    for (const ws of this.ctx.getWebSockets(uid)) {
      try { ws.close(CLOSE.REPLACED, 'replaced'); } catch { /* already closed */ }
    }
    this.ctx.acceptWebSocket(server, [uid]);
    server.serializeAttachment({ uid, name } satisfies Attachment);
    await this.commit(events);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (!this.s) return;
    const me = ws.deserializeAttachment() as Attachment;
    if (!this.allow(ws)) return this.send(ws, { t: 'error', code: 'slow_down', message: 'Too many taps. Slow down a little.' });
    let msg: ClientMsg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch {
      return this.send(ws, { t: 'error', code: 'bad_message', message: 'Could not read that message.' });
    }
    const g = this.s.game;
    const now = Date.now();
    try {
      switch (msg.t) {
        case 'ping':
          return this.send(ws, { t: 'pong', c: msg.c, s: now });
        case 'react': {
          const from = lcSeatOf(g, me.uid);
          if (from < 0 || !THROWABLES.includes(msg.kind) || !(msg.to >= 0 && msg.to < g.players.length)) return;
          return this.broadcastRaw({ t: 'react', from, to: msg.to, kind: msg.kind });
        }
        case 'chat': {
          const from = lcSeatOf(g, me.uid);
          const text = String(msg.text ?? '').trim().slice(0, 120);
          if (from < 0 || !text) return;
          return this.broadcastRaw({ t: 'chat', from, text, at: now });
        }
        case 'lc_act': {
          const key = `${me.uid}:${msg.id}`;
          if (msg.id && this.s.recent.includes(key)) return this.send(ws, { t: 'ack', id: msg.id });
          const events = lcAct(g, me.uid, msg.action, now);
          if (msg.id) {
            this.s.recent.push(key);
            if (this.s.recent.length > RECENT_MAX) this.s.recent.splice(0, this.s.recent.length - RECENT_MAX);
          }
          await this.commit(events);
          if (msg.id) this.send(ws, { t: 'ack', id: msg.id });
          return;
        }
        case 'lc_start': {
          // a fresh 54-card deck, shuffled here with crypto randomness; its fingerprint is published with the deal
          const deck = shuffle(lcDeck());
          const salt = randomHex(16);
          const commit = await sha256Hex(commitmentInput(deck.join(' '), salt));
          return this.commit(lcStartRound(g, me.uid, deck, salt, commit, Date.now()));
        }
        case 'size':
          return this.commit(lcSetSize(g, me.uid, Number(msg.size)));
        case 'limit':
          return this.commit(lcSetLimit(g, me.uid, Number(msg.limit)));
        case 'timer':
          return this.commit(lcSetTimer(g, me.uid, !!msg.on, now));
        case 'call_off':
          return this.commit(lcCallOff(g, me.uid, now));
        case 'add_bot': {
          if (me.uid !== g.adminUid) return this.send(ws, { t: 'error', code: 'not_admin', message: 'Only the admin can add computer players.' });
          if (g.phase !== 'lobby') return this.send(ws, { t: 'error', code: 'in_progress', message: 'Computer players join before the tournament starts.' });
          if (g.players.length >= g.tableSize) lcSetSize(g, me.uid, g.players.length + 1);
          const b = lcNewBot(g);
          return this.commit(lcJoin(g, b.uid, b.name, now).events);
        }
        case 'remove_bot': {
          const seat = Number(msg.seat);
          const p = g.players[seat];
          const events = lcRemovePlayer(g, me.uid, seat, now);
          if (p && !isBotUid(p.uid)) for (const s of this.ctx.getWebSockets(p.uid)) { try { s.close(CLOSE.LEFT, 'removed'); } catch { /* closed */ } }
          return this.commit(events);
        }
        case 'leave': {
          const events = lcLeave(g, me.uid, now);
          await this.commit(events);
          try { ws.close(CLOSE.LEFT, 'left'); } catch { /* already closed */ }
          return;
        }
        default:
          return this.send(ws, { t: 'error', code: 'bad_message', message: 'Unknown message.' });
      }
    } catch (e) {
      if (e instanceof GameError) {
        const ref = msg.t === 'lc_act' ? msg.id : undefined;
        return this.send(ws, { t: 'error', code: e.code, message: e.message, ref });
      }
      console.error('lc room error', e);
      return this.send(ws, { t: 'error', code: 'server_error', message: 'Something went wrong. Try again.' });
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> { await this.dropped(ws); }
  async webSocketError(ws: WebSocket): Promise<void> { await this.dropped(ws); }

  private async dropped(ws: WebSocket): Promise<void> {
    if (!this.s) return;
    const me = ws.deserializeAttachment() as Attachment | null;
    if (!me) return;
    if (this.ctx.getWebSockets(me.uid).some((s) => s !== ws && s.readyState === WebSocket.OPEN)) return;
    lcSetConnected(this.s.game, me.uid, false);
    await this.commit([]);
  }

  private allow(ws: WebSocket): boolean {
    const now = Date.now();
    const b = this.buckets.get(ws) ?? { tokens: MAX_MSGS_PER_SEC, at: now };
    b.tokens = Math.min(MAX_MSGS_PER_SEC, b.tokens + ((now - b.at) / 1000) * MAX_MSGS_PER_SEC);
    b.at = now;
    this.buckets.set(ws, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }

  async alarm(): Promise<void> {
    if (!this.s) return;
    const now = Date.now();
    if (this.expired()) {
      await this.ctx.storage.deleteAll();
      this.s = null;
      return;
    }
    let events: LcEvent[] = [];
    if (this.s.botAt && this.s.botUid && now >= this.s.botAt - 20) {
      try {
        events = lcRunBot(this.s.game, this.s.botUid, now);
      } catch (e) {
        if (!(e instanceof GameError)) throw e;
        console.warn('lc bot move refused', this.s.botUid, e.code);
      }
    }
    const g = this.s.game;
    if (g.deadline && now >= g.deadline.at + TURN_GRACE_MS - 20) {
      try { events = events.concat(lcOnDeadline(g, now)); } catch (e) { if (!(e instanceof GameError)) throw e; }
    }
    await this.commit(events);
  }

  /** After any change: save, set the next alarm, tell everyone (each phone gets only its own cards). */
  private async commit(events: LcEvent[]): Promise<void> {
    const s = this.s!;
    // dev mode only: DEV_BOT_PACE (e.g. 0.05) speeds computer players up for the end-to-end check
    const pace = this.env.AUTH_MODE === 'dev' && Number(this.env.DEV_BOT_PACE) > 0 ? Number(this.env.DEV_BOT_PACE) : 1;
    const task = lcNextBotTask(s.game, Date.now(), Math.random, pace);
    s.botAt = task?.at ?? null;
    s.botUid = task?.uid ?? null;
    s.seq++;
    for (const e of events) if (e.e === 'left') for (const w of this.ctx.getWebSockets(e.uid)) { try { w.close(CLOSE.LEFT, 'left'); } catch { /* closed */ } }
    await this.persist();
    await this.scheduleAlarm();
    for (const ws of this.ctx.getWebSockets()) {
      const me = ws.deserializeAttachment() as Attachment | null;
      if (me) this.send(ws, { t: 'lc_state', seq: s.seq, code: s.code, view: lcViewFor(s.game, me.uid), events });
    }
    void report(this.env, lcHits(events, s.game)); // usage counter: after the players got the move, never awaited
  }

  private async scheduleAlarm(): Promise<void> {
    const g = this.s!.game;
    const due = g.deadline ? g.deadline.at + TURN_GRACE_MS : null;
    const bot = this.s!.botAt ?? null;
    const next = due !== null && bot !== null ? Math.min(due, bot) : due ?? bot;
    const at = next ?? (g.phase === 'lobby' && g.round === 0 ? g.createdAt + ROOM_TTL_MS : null);
    if (at) await this.ctx.storage.setAlarm(at);
    else await this.ctx.storage.deleteAlarm();
  }

  private async persist(): Promise<void> {
    await this.ctx.storage.put('room', this.s);
  }

  private broadcastRaw(msg: ServerMsg): void {
    for (const ws of this.ctx.getWebSockets()) this.send(ws, msg);
  }

  private send(ws: WebSocket, msg: ServerMsg): void {
    try { ws.send(JSON.stringify(msg)); } catch { /* socket closing */ }
  }
}
