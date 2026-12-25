import { DurableObject } from 'cloudflare:workers';
import { GameError, commitmentInput, isBotUid, randomHex, sha256Hex, shuffle } from '@danka/engine';
import { ROOM_TTL_MS } from './codes';
import { CLOSE, EMOTES, type ClientMsg, type GameKind, type ServerMsg, type VoiceSeat } from './protocol';
import type { Env } from './index';
import { report, type StatHit } from './stats';

/**
 * The room server shared by the newer games (Rummy, Poker). A game plugs in its rules through `Rules`; this class does
 * everything else: sockets, saving, one alarm for every clock, computer players, reconnects, and passing voice-chat
 * set-up messages between phones. Danka and Least Count keep their own rooms and never touch this file.
 *
 * Costs: a room with nobody connected sets no alarm at all (it can't run up usage overnight), and an alarm is written
 * only when its time changes.
 */
export interface Player { key: number; uid: string; name: string; connected: boolean; left: boolean }
export interface GameState { v: number; kind: string; adminUid: string; createdAt: number; phase: string; tableSize: number; players: Player[]; deadline: { kind: string; at: number } | null }
interface EventBase { e: string }

export interface Rules<S extends GameState, E extends EventBase> {
  kind: GameKind;
  version: number;
  /** Message type of this game's personal state. */
  stateType: 'rm_state' | 'pk_state';
  deck: () => string[];
  create(o: { uid: string; name: string; avatar: number; now: number; body: InitBody }): S;
  join(s: S, uid: string, name: string, avatar: number, now: number): { seat: number; events: E[] };
  joinable(s: S): boolean;
  setConnected(s: S, uid: string, on: boolean): void;
  act(s: S, uid: string, action: unknown, now: number): E[];
  setup(s: S, uid: string, o: { size?: number; mode?: string; value?: number }): E[];
  start(s: S, uid: string | null, deck: string[], salt: string, commit: string, now: number): E[];
  /** Between rounds: can the next one be dealt by the clock? */
  ready(s: S): boolean;
  callOff(s: S, uid: string): E[];
  leave(s: S, uid: string, now: number): E[];
  remove(s: S, uid: string, seat: number, now: number): E[];
  /** A clock ran out (never called for the "next round" clock, which deals through `start`). */
  timeout(s: S, now: number): E[];
  resume(s: S, now: number): void;
  arm(s: S, now: number): void;
  view(s: S, uid: string): unknown;
  /** Another game in the same room, with the same people. */
  again(s: S, uid: string, now: number): E[];
  newBot(s: S): { uid: string; name: string; avatar: number };
  botTask(s: S, now: number, pace: number): { uid: string; at: number } | null;
  runBot(s: S, uid: string, now: number): E[];
  hits(events: E[], s: S): StatHit[];
  round(s: S): number;
}
export interface InitBody { code: string; uid: string; name: string; avatar?: number; seats?: number; bots?: number; mode?: string; value?: number }

interface Saved<S> { game: S; code: string; seq: number; recent: string[]; bot: { uid: string; at: number } | null; paused: boolean; touched: number }
interface Attachment { uid: string; name: string; mic?: boolean; listen?: boolean }

const RECENT_MAX = 300;
/** A last-moment tap on a slow network still counts. */
const TURN_GRACE_MS = 1500;
/** A table nobody has come back to for this long is cleared away. */
const ABANDONED_MS = 48 * 60 * 60 * 1000;
const MAX_MSGS_PER_SEC = 20;
const MAX_VOICE_PER_SEC = 60;

export abstract class GameRoom<S extends GameState, E extends EventBase> extends DurableObject<Env> {
  protected abstract rules: Rules<S, E>;
  private s: Saved<S> | null = null;
  private alarmAt: number | null = null;
  private buckets = new WeakMap<WebSocket, { tokens: number; voice: number; at: number }>();
  private loaded = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<Saved<S>>('room');
      this.s = saved ?? null;
      this.alarmAt = saved ? await ctx.storage.getAlarm() : null;
    });
  }

  /** The saved room, once checked against this game's version (rules aren't set yet inside the constructor). */
  private room(): Saved<S> | null {
    if (!this.loaded) {
      this.loaded = true;
      if (this.s && (this.s.game?.kind !== this.rules.kind || this.s.game.v !== this.rules.version)) this.s = null;
    }
    return this.s;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') return this.init(await req.json());
    if (url.pathname === '/info') return Response.json(this.info());
    if (url.pathname === '/ws') return this.openSocket(req);
    return new Response('Not found', { status: 404 });
  }

  private async init(body: InitBody): Promise<Response> {
    if (this.room()) return Response.json({ error: 'exists' }, { status: 409 });
    const now = Date.now(), R = this.rules;
    const game = R.create({ uid: body.uid, name: body.name, avatar: Number(body.avatar) || 0, now, body });
    this.s = { game, code: body.code, seq: 1, recent: [], bot: null, paused: false, touched: now };
    const bots = Math.max(0, Math.min(8, Math.floor(Number(body.bots) || 0)));
    for (let k = 0; k < bots && R.joinable(game); k++) { const b = R.newBot(game); R.join(game, b.uid, b.name, b.avatar, now); }
    await this.ctx.storage.put('room', this.s);
    await this.setAlarm();
    return Response.json({ code: body.code });
  }

  private info() {
    const s = this.room();
    if (!s) return { exists: false };
    const g = s.game, seated = g.players.filter((p) => !p.left);
    return {
      exists: true, game: this.rules.kind, phase: g.phase, round: this.rules.round(g), seats: seated.length, tableSize: g.tableSize, full: seated.length >= g.tableSize,
      joinable: this.rules.joinable(g), closed: g.phase === 'ended', expired: this.expired(), players: seated.map((p) => p.name),
    };
  }

  /** Rooms that never start expire after 24 hours. */
  private expired(): boolean {
    const s = this.s;
    return !!s && s.game.phase === 'lobby' && Date.now() - s.game.createdAt > ROOM_TTL_MS;
  }

  private async openSocket(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const uid = req.headers.get('x-uid')!, name = req.headers.get('x-name') ?? 'Player', avatar = Number(req.headers.get('x-avatar')) || 0;
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    const reject = (code: string, message: string) => {
      server.accept();
      server.send(JSON.stringify({ t: 'error', code, message } satisfies ServerMsg));
      server.close(CLOSE.REJECTED, code);
      return new Response(null, { status: 101, webSocket: client });
    };
    const s = this.room();
    if (!s) return reject('room_not_found', 'No room with that code.');
    if (this.expired()) return reject('room_expired', 'This room code has expired. Ask for a new one.');
    const now = Date.now();
    let events: E[];
    try {
      events = this.rules.join(s.game, uid, name, avatar, now).events;
    } catch (e) {
      if (e instanceof GameError) return reject(e.code, e.message);
      throw e;
    }
    for (const ws of this.ctx.getWebSockets(uid)) { try { ws.close(CLOSE.REPLACED, 'replaced'); } catch { /* already closed */ } }
    this.ctx.acceptWebSocket(server, [uid]);
    server.serializeAttachment({ uid, name } satisfies Attachment);
    if (s.paused) { s.paused = false; this.rules.resume(s.game, now); }
    await this.commit(events);
    this.sendRoster();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const s = this.room();
    if (!s) return;
    const me = ws.deserializeAttachment() as Attachment;
    let msg: ClientMsg;
    try {
      const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
      if (text.length > 40_000) return;
      msg = JSON.parse(text);
    } catch {
      return this.send(ws, { t: 'error', code: 'bad_message', message: 'Could not read that message.' });
    }
    const voice = msg.t === 'voice' || msg.t === 'voice_on';
    if (!this.allow(ws, voice)) { if (!voice) this.send(ws, { t: 'error', code: 'slow_down', message: 'Too many taps. Slow down a little.' }); return; }
    const g = s.game, R = this.rules, now = Date.now();
    const seat = g.players.findIndex((p) => p.uid === me.uid);
    try {
      switch (msg.t) {
        case 'ping': return this.send(ws, { t: 'pong', c: msg.c, s: now });
        case 'emote':
          if (seat < 0 || !EMOTES.includes(msg.kind)) return;
          return this.toAll({ t: 'emote', from: g.players[seat].key, kind: msg.kind });
        case 'chat': {
          const text = String(msg.text ?? '').trim().slice(0, 120);
          if (seat < 0 || !text) return;
          return this.toAll({ t: 'chat', from: g.players[seat].key, text, at: now });
        }
        /* ---- voice chat: this server only introduces the phones to each other; the sound goes phone to phone ---- */
        case 'voice_on':
          ws.serializeAttachment({ ...me, mic: !!msg.mic, listen: !!msg.listen } satisfies Attachment);
          return this.sendRoster();
        case 'voice': {
          if (seat < 0) return;
          const to = g.players.find((p) => p.key === Number(msg.to) && !p.left);
          if (!to) return;
          for (const w of this.ctx.getWebSockets(to.uid)) this.send(w, { t: 'voice', from: g.players[seat].key, data: msg.data });
          return;
        }
        case 'g_act': {
          const key = `${me.uid}:${msg.id}`;
          if (msg.id && s.recent.includes(key)) return this.send(ws, { t: 'ack', id: msg.id });
          const events = R.act(g, me.uid, msg.action, now);
          if (msg.id) { s.recent.push(key); if (s.recent.length > RECENT_MAX) s.recent.splice(0, s.recent.length - RECENT_MAX); }
          await this.commit(events);
          if (msg.id) this.send(ws, { t: 'ack', id: msg.id });
          return;
        }
        case 'g_start': return g.phase === 'ended' ? await this.commit(R.again(g, me.uid, now)) : await this.deal(me.uid);
        case 'g_setup': return await this.commit(R.setup(g, me.uid, { size: msg.size, mode: msg.mode, value: msg.value }));
        case 'call_off': return await this.commit(R.callOff(g, me.uid));
        case 'add_bot': {
          if (me.uid !== g.adminUid) throw new GameError('not_admin', 'Only the host can add computer players.');
          if (!R.joinable(g)) throw new GameError('room_full', 'No free seat for a computer player.');
          const b = R.newBot(g);
          return await this.commit(R.join(g, b.uid, b.name, b.avatar, now).events);
        }
        case 'remove_bot': {
          const p = g.players[Number(msg.seat)];
          const events = R.remove(g, me.uid, Number(msg.seat), now);
          if (p && !isBotUid(p.uid)) for (const w of this.ctx.getWebSockets(p.uid)) { try { w.close(CLOSE.LEFT, 'removed'); } catch { /* closed */ } }
          return await this.commit(events);
        }
        case 'leave': {
          const events = R.leave(g, me.uid, now);
          await this.commit(events);
          try { ws.close(CLOSE.LEFT, 'left'); } catch { /* already closed */ }
          return;
        }
        default: return this.send(ws, { t: 'error', code: 'bad_message', message: 'Unknown message.' });
      }
    } catch (e) {
      const ref = msg.t === 'g_act' ? msg.id : undefined;
      if (e instanceof GameError) return this.send(ws, { t: 'error', code: e.code, message: e.message, ref });
      console.error(`${R.kind} room error`, e);
      return this.send(ws, { t: 'error', code: 'server_error', message: 'Something went wrong. Try again.', ref });
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> { await this.dropped(ws); }
  async webSocketError(ws: WebSocket): Promise<void> { await this.dropped(ws); }

  private async dropped(ws: WebSocket): Promise<void> {
    const s = this.room();
    const me = ws.deserializeAttachment() as Attachment | null;
    if (!s || !me) return;
    if (this.ctx.getWebSockets(me.uid).some((w) => w !== ws && w.readyState === WebSocket.OPEN)) return;
    this.rules.setConnected(s.game, me.uid, false);
    await this.commit([]);
    this.sendRoster();
  }

  private allow(ws: WebSocket, voice: boolean): boolean {
    const now = Date.now();
    const b = this.buckets.get(ws) ?? { tokens: MAX_MSGS_PER_SEC, voice: MAX_VOICE_PER_SEC, at: now };
    const dt = (now - b.at) / 1000;
    b.tokens = Math.min(MAX_MSGS_PER_SEC, b.tokens + dt * MAX_MSGS_PER_SEC);
    b.voice = Math.min(MAX_VOICE_PER_SEC, b.voice + dt * MAX_VOICE_PER_SEC);
    b.at = now;
    this.buckets.set(ws, b);
    const k = voice ? 'voice' : 'tokens';
    if (b[k] < 1) return false;
    b[k] -= 1;
    return true;
  }

  /** Shuffle here with crypto randomness, publish the fingerprint, deal. */
  private async deal(uid: string | null): Promise<void> {
    const deck = shuffle(this.rules.deck());
    const salt = randomHex(16);
    const commit = await sha256Hex(commitmentInput(deck.join(' '), salt));
    return this.commit(this.rules.start(this.s!.game, uid, deck, salt, commit, Date.now()));
  }

  async alarm(): Promise<void> {
    this.alarmAt = null;
    const s = this.room();
    if (!s) return;
    if (this.expired()) { await this.ctx.storage.deleteAll(); this.s = null; return; }
    if ((s.paused || s.game.phase === 'ended') && !this.ctx.getWebSockets().length) {
      if (Date.now() - s.touched >= ABANDONED_MS - 1000) { await this.ctx.storage.deleteAll(); this.s = null; }
      return;
    }
    const now = Date.now(), R = this.rules, g = s.game;
    const tryIt = (f: () => E[]): E[] => { try { return f(); } catch (e) { if (!(e instanceof GameError)) throw e; console.warn(`${R.kind} clock`, e.code); return []; } };
    let events: E[] = [];
    if (s.bot && now >= s.bot.at - 20) {
      const uid = s.bot.uid;
      s.bot = null;
      events = tryIt(() => R.runBot(g, uid, now));
      // one thing at a time: a move may have started a new clock (the pause after a win), which must not run out here
      if (events.length) return this.commit(events);
    }
    const d = g.deadline;
    if (d && now >= this.due(d) - 20) {
      if (d.kind === 'next') {
        if (R.ready(g)) return this.deal(null);
        g.deadline = null; // nobody to deal to: wait for someone to sit back in (see commit)
      } else events = events.concat(tryIt(() => R.timeout(g, Math.max(now, d.at))));
    }
    await this.commit(events);
  }

  private due(d: { kind: string; at: number }): number {
    return d.at + (d.kind === 'turn' ? TURN_GRACE_MS : 0);
  }

  /** After any change: save, set the next alarm, tell everyone (each phone gets only its own cards). */
  private async commit(events: E[]): Promise<void> {
    const s = this.s!, R = this.rules, g = s.game, now = Date.now();
    R.arm(g, now);
    const people = this.ctx.getWebSockets().filter((w) => w.readyState === WebSocket.OPEN);
    // someone came back or took new chips while no round could be dealt: start the clock again
    if (g.phase === 'reveal' && !g.deadline && R.ready(g)) g.deadline = { kind: 'next', at: now + 4000 };
    s.paused = people.length === 0 && g.phase !== 'lobby' && g.phase !== 'ended';
    const pace = this.env.AUTH_MODE === 'dev' && Number(this.env.DEV_BOT_PACE) > 0 ? Number(this.env.DEV_BOT_PACE) : 1;
    s.bot = s.paused ? null : R.botTask(g, now, pace);
    s.seq++;
    s.touched = now;
    const empty = people.length === 0;
    for (const e of events) if (e.e === 'left') for (const w of this.ctx.getWebSockets((e as unknown as { uid: string }).uid)) { try { w.close(CLOSE.LEFT, 'left'); } catch { /* closed */ } }
    await this.ctx.storage.put('room', s);
    await this.setAlarm(empty);
    // a player's private id (their sign-in) never leaves the server
    const shown = events.map((e) => { if (!('uid' in e)) return e; const { uid: _uid, ...rest } = e as E & { uid: string }; return rest; });
    for (const ws of people) {
      const me = ws.deserializeAttachment() as Attachment | null;
      if (me) this.send(ws, { t: R.stateType, seq: s.seq, code: s.code, view: R.view(g, me.uid), events: shown } as unknown as ServerMsg);
    }
    void report(this.env, R.hits(events, g)); // usage counter: after the players got the move, never awaited
  }

  private async setAlarm(empty = false): Promise<void> {
    const s = this.s!, g = s.game;
    const times: number[] = [];
    if (!s.paused) {
      if (g.deadline) times.push(this.due(g.deadline));
      if (s.bot) times.push(s.bot.at);
    }
    if (g.phase === 'lobby') times.push(g.createdAt + ROOM_TTL_MS);
    else if (empty) times.push(s.touched + ABANDONED_MS);
    const at = times.length ? Math.min(...times) : null;
    if (at === this.alarmAt) return;
    this.alarmAt = at;
    if (at) await this.ctx.storage.setAlarm(at); else await this.ctx.storage.deleteAlarm();
  }

  /** Who has the mic on, who is listening. Phones connect to each other from this list. */
  private sendRoster(): void {
    const s = this.s;
    if (!s) return;
    const seats: VoiceSeat[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const a = ws.deserializeAttachment() as Attachment | null;
      const p = a && s.game.players.find((x) => x.uid === a.uid && !x.left);
      if (p && (a!.mic || a!.listen)) seats.push({ key: p.key, mic: !!a!.mic, listen: !!a!.listen });
    }
    this.toAll({ t: 'voice_roster', seats });
  }

  private toAll(msg: ServerMsg): void { for (const ws of this.ctx.getWebSockets()) this.send(ws, msg); }
  private send(ws: WebSocket, msg: ServerMsg): void { try { ws.send(JSON.stringify(msg)); } catch { /* socket closing */ } }
}
