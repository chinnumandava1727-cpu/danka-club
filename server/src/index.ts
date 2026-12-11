import { AuthError, authenticate, bearer } from './auth';
import { gameHint, generateRoomCode, isValidCode, normaliseCode } from './codes';
import { invitePage } from './invite';
import { LcRoom } from './lcroom';
import type { GameKind } from './protocol';
import { Room } from './room';
import { Stats, readSummary, report, statsPage, type StatHit } from './stats';

export { LcRoom, Room, Stats };

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  /** Least Count rooms: one Durable Object per room code, separate from Danka rooms. */
  LC_ROOMS: DurableObjectNamespace<LcRoom>;
  /** One usage counter for the whole app (daily counts; see stats.ts and the /stats page). */
  STATS: DurableObjectNamespace<Stats>;
  ASSETS: Fetcher;
  AUTH_MODE: string;
  FIREBASE_PROJECT_ID: string;
  /** Test only, honoured when AUTH_MODE is "dev": shorter periods and pauses for the bot simulation. */
  DEV_ROUND_SECONDS?: string;
  DEV_NEXT_GAME_SECONDS?: string;
  DEV_STARTING_COINS?: string;
  DEV_MAX_LOAN?: string;
  /** Least Count: computer players' pauses × this (e.g. 0.05), for the end-to-end check. */
  DEV_BOT_PACE?: string;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
};

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });
const err = (code: string, message: string, status: number) => json({ error: code, message }, status);
/**
 * Every room's server is created in Southeast Asia (Singapore). Without this hint a room is created wherever its
 * creator's phone enters Cloudflare, and Airtel phones in India are often sent to Paris or Marseille: such a room
 * then lives in Europe and every move of every player goes there and back. Only the first get() of a room uses it.
 */
const NEAR_PLAYERS = { locationHint: 'apac-se' } as unknown as DurableObjectNamespaceGetDurableObjectOptions;
const roomStub = (env: Env, code: string) => env.ROOMS.get(env.ROOMS.idFromName(code), NEAR_PLAYERS);
const lcStub = (env: Env, code: string) => env.LC_ROOMS.get(env.LC_ROOMS.idFromName(code), NEAR_PLAYERS);
type Info = { exists: boolean; game?: GameKind } & Record<string, unknown>;
const infoOf = async (stub: { fetch: (url: string) => Promise<Response> }): Promise<Info> => (await (await stub.fetch('https://room/info')).json()) as Info;

/**
 * Which game a code belongs to. The code's hint (see gameHint) says which game to ask first, and only that room server
 * is woken. Joining a Danka room no longer also wakes an empty Least Count room (that extra lookup made every Danka
 * join wait for the slower of two answers: median 322 → 480 ms, slowest 10% 571 → 1,209 ms in the Dec 2026 logs).
 * Only when the hinted game has no such room (a Least Count code made before hints existed) is the other game asked.
 */
async function findRoom(env: Env, code: string): Promise<Info | null> {
  const lcFirst = gameHint(code) === 'leastcount';
  const first = await infoOf(lcFirst ? lcStub(env, code) : roomStub(env, code));
  if (first.exists) return { ...first, game: lcFirst ? 'leastcount' : 'danka' };
  const other = await infoOf(lcFirst ? roomStub(env, code) : lcStub(env, code));
  return other.exists ? { ...other, game: lcFirst ? 'danka' : 'leastcount' } : null;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });

    try {
      // Invite link shared on WhatsApp: /j/K7M2QX
      if (parts[0] === 'j' && parts[1]) {
        const code = normaliseCode(parts[1]);
        return new Response(invitePage(isValidCode(code) ? code : null), { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }

      // Usage numbers (counts only): /stats
      if (parts[0] === 'stats' && parts.length === 1 && req.method === 'GET') {
        const page = statsPage(await readSummary(env));
        return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
      }

      if (parts[0] !== 'api') return env.ASSETS ? env.ASSETS.fetch(req) : new Response('DANKA CLUB room server', { headers: CORS });

      // POST /api/rooms  { game, seats, bots, limit }  → { code, game }   (bots = computer players to seat at once)
      if (parts[1] === 'rooms' && parts.length === 2 && req.method === 'POST') {
        const me = await authenticate(bearer(req), env);
        const body = (await req.json().catch(() => ({}))) as { game?: string; seats?: number; bots?: number; limit?: number };
        const game: GameKind = body.game === 'leastcount' ? 'leastcount' : 'danka';
        const created = () => {
          const hits: StatHit[] = [{ game, metric: 'rooms_created' }, { game, metric: 'joins', uid: me.uid }];
          if ((Number(body.bots) || 0) > 0) hits.push({ game, metric: 'rooms_vs_computer' });
          ctx.waitUntil(report(env, hits));
        };
        for (let attempt = 0; attempt < 5; attempt++) {
          const code = generateRoomCode(game);
          if (game === 'leastcount') {
            // the code's hint marks it as Least Count; a taken code answers 409 and another is drawn
            const res = await lcStub(env, code).fetch('https://room/init', {
              method: 'POST',
              body: JSON.stringify({ code, uid: me.uid, name: me.name, seats: Number(body.seats) || 6, bots: Math.max(0, Math.min(5, Math.floor(Number(body.bots) || 0))), limit: Number(body.limit) || undefined }),
            });
            if (res.status === 409) continue;
            created();
            return json({ code, game, joinUrl: `${url.origin}/j/${code}` }, 201);
          }
          // Danka rooms are created exactly as before Least Count (no extra lookup); a Least Count room checks both games
          const res = await roomStub(env, code).fetch('https://room/init', {
            method: 'POST',
            body: JSON.stringify({ code, uid: me.uid, name: me.name, seats: Number(body.seats) || 7, bots: Math.max(0, Math.min(9, Math.floor(Number(body.bots) || 0))) }),
          });
          if (res.status === 409) continue; // code already taken: try another
          created();
          return json({ code, game, joinUrl: `${url.origin}/j/${code}` }, 201);
        }
        return err('code_unavailable', 'Could not create a room. Try again.', 503);
      }

      if (parts[1] === 'rooms' && parts[2]) {
        const code = normaliseCode(parts[2]);
        if (!isValidCode(code)) return err('invalid_code', "That code isn't valid. Codes are 6 characters and never use 0, O, 1, I or L.", 400);

        // GET /api/rooms/:code → can I join? (and which game it is)
        if (parts.length === 3 && req.method === 'GET') {
          const info = await findRoom(env, code);
          return info ? json(info) : err('room_not_found', 'No room with that code. Check the code and try again.', 404);
        }

        // GET /api/rooms/:code/ws?token=…&game=leastcount → WebSocket into the room (no game = Danka, as before)
        if (parts[3] === 'ws') {
          if (req.headers.get('Upgrade') !== 'websocket') return err('expected_websocket', 'Expected a WebSocket.', 426);
          const me = await authenticate(bearer(req), env);
          const headers = new Headers(req.headers);
          headers.set('x-uid', me.uid);
          headers.set('x-name', me.name);
          const stub = url.searchParams.get('game') === 'leastcount' ? lcStub(env, code) : roomStub(env, code);
          return stub.fetch(new Request('https://room/ws', { headers }));
        }
      }
      return err('not_found', 'Not found.', 404);
    } catch (e) {
      if (e instanceof AuthError) return err('unauthorised', e.message, 401);
      console.error(e);
      return err('server_error', 'Something went wrong.', 500);
    }
  },
} satisfies ExportedHandler<Env>;
