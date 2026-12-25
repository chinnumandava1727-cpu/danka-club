// Usage counter: one small Durable Object for the whole app that keeps daily counts per game.
// Rooms report to it after a move has already been sent to the players, without waiting for it, and any failure is
// ignored: the counter can never slow down or break a game. It stores counts only, plus one-way hashes of player ids
// (to count unique players); no names, room codes, cards or coins. The page is /stats.
import { DurableObject } from 'cloudflare:workers';
import type { GameEvent, LcEvent, LcState, State } from '@danka/engine';
import { isBotUid } from '@danka/engine';
import type { Env } from './index';

export type GameKind = 'danka' | 'leastcount' | 'rummy' | 'poker';
export type StatHit = { game: GameKind; metric: Metric; uid?: string };
export type Metric = 'rooms_created' | 'rooms_vs_computer' | 'rooms_started' | 'games_played' | 'tournaments_finished' | 'joins';

/** The date in India (counts roll over at midnight IST). */
const indiaDay = (t = Date.now()) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);

async function hash(uid: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`danka-club-stats:${uid}`));
  return [...new Uint8Array(d).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class Stats extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS daily (day TEXT NOT NULL, game TEXT NOT NULL, metric TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, game, metric));
      CREATE TABLE IF NOT EXISTS seen (day TEXT NOT NULL, game TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY (day, game, who));
      CREATE TABLE IF NOT EXISTS ever (who TEXT PRIMARY KEY, first_day TEXT NOT NULL);`);
  }

  /** Called by rooms and the Worker (RPC). */
  async add(hits: StatHit[]): Promise<void> {
    const day = indiaDay();
    for (const h of hits) {
      this.sql.exec(`INSERT INTO daily (day, game, metric, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, game, metric) DO UPDATE SET n = n + 1`, day, h.game, h.metric);
      if (h.uid && !isBotUid(h.uid)) {
        const who = await hash(h.uid);
        this.sql.exec(`INSERT OR IGNORE INTO seen (day, game, who) VALUES (?, ?, ?)`, day, h.game, who);
        this.sql.exec(`INSERT OR IGNORE INTO ever (who, first_day) VALUES (?, ?)`, who, day);
      }
    }
  }

  /** Counts for the /stats page. */
  async summary(days = 60): Promise<Summary> {
    const since = indiaDay(Date.now() - (days - 1) * 86_400_000);
    const daily = this.sql.exec<{ day: string; game: string; metric: string; n: number }>(`SELECT day, game, metric, n FROM daily WHERE day >= ? ORDER BY day DESC`, since).toArray();
    const players = this.sql.exec<{ day: string; game: string; n: number }>(`SELECT day, game, COUNT(*) AS n FROM seen WHERE day >= ? GROUP BY day, game`, since).toArray();
    const playersAnyGame = this.sql.exec<{ day: string; n: number }>(`SELECT day, COUNT(DISTINCT who) AS n FROM seen WHERE day >= ? GROUP BY day`, since).toArray();
    const totals = this.sql.exec<{ game: string; metric: string; n: number }>(`SELECT game, metric, SUM(n) AS n FROM daily GROUP BY game, metric`).toArray();
    const allPlayers = this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM ever`).one().n;
    const firstDay = this.sql.exec<{ d: string | null }>(`SELECT MIN(day) AS d FROM daily`).one().d;
    return { daily, players, playersAnyGame, totals, allPlayers, firstDay, today: indiaDay() };
  }
}

export type Summary = {
  daily: { day: string; game: string; metric: string; n: number }[];
  players: { day: string; game: string; n: number }[];
  playersAnyGame: { day: string; n: number }[];
  totals: { game: string; metric: string; n: number }[];
  allPlayers: number;
  firstDay: string | null;
  today: string;
};

const statsStub = (env: Env) => env.STATS.get(env.STATS.idFromName('global'), { locationHint: 'apac-se' } as unknown as DurableObjectNamespaceGetDurableObjectOptions);

/** Send counts without waiting; a failure is ignored so it can never affect a game. */
export function report(env: Env, hits: StatHit[]): Promise<void> {
  if (!hits.length || !env.STATS) return Promise.resolve();
  try {
    return statsStub(env).add(hits).catch(() => {});
  } catch {
    return Promise.resolve();
  }
}

export const readSummary = (env: Env) => statsStub(env).summary();

/** What a batch of Danka events means for the counter. */
export function dankaHits(events: GameEvent[], g: State): StatHit[] {
  const out: StatHit[] = [];
  for (const e of events) {
    if (e.e === 'period' && e.round === 1) out.push({ game: 'danka', metric: 'rooms_started' });
    else if (e.e === 'win') out.push({ game: 'danka', metric: 'games_played' });
    else if (e.e === 'ended') out.push({ game: 'danka', metric: 'tournaments_finished' });
    else if (e.e === 'joined' && !e.rejoined) {
      const uid = g.players[e.seat]?.uid;
      if (uid && !isBotUid(uid)) out.push({ game: 'danka', metric: 'joins', uid });
    }
  }
  return out;
}

/** What a batch of Least Count events means for the counter. */
export function lcHits(events: LcEvent[], g: LcState): StatHit[] {
  const out: StatHit[] = [];
  for (const e of events) {
    if (e.e === 'round' && e.round === 1) out.push({ game: 'leastcount', metric: 'rooms_started' });
    else if (e.e === 'result') out.push({ game: 'leastcount', metric: 'games_played' });
    else if (e.e === 'ended') out.push({ game: 'leastcount', metric: 'tournaments_finished' });
    else if (e.e === 'joined' && !e.rejoined) {
      const uid = g.players[e.seat]?.uid;
      if (uid && !isBotUid(uid)) out.push({ game: 'leastcount', metric: 'joins', uid });
    }
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A plain page with the numbers (no app code, so it can't affect the games). */
export function statsPage(s: Summary): string {
  const GAMES: [string, string][] = [['danka', 'Danka'], ['leastcount', 'Least Count'], ['rummy', 'Rummy'], ['poker', 'Poker']];
  const unit = (g: string) => (g === 'danka' ? 'games' : g === 'rummy' ? 'deals' : g === 'poker' ? 'hands' : 'rounds');
  const tot = (game: string, metric: string) => s.totals.find((t) => t.game === game && t.metric === metric)?.n ?? 0;
  const days = [...new Set([s.today, ...s.daily.map((d) => d.day), ...s.playersAnyGame.map((d) => d.day)])].sort().reverse();
  const cell = (day: string, game: string, metric: string) => s.daily.find((d) => d.day === day && d.game === game && d.metric === metric)?.n ?? 0;
  const pl = (day: string, game: string) => s.players.find((p) => p.day === day && p.game === game)?.n ?? 0;
  const any = (day: string) => s.playersAnyGame.find((p) => p.day === day)?.n ?? 0;
  const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const rows = days.map((d) => `<tr><td>${esc(fmtDay(d))}${d === s.today ? ' <small>today</small>' : ''}</td><td><b>${any(d)}</b></td>${GAMES.map(([g]) =>
    `<td>${cell(d, g, 'rooms_created')}</td><td>${cell(d, g, 'rooms_started')}</td><td>${cell(d, g, 'games_played')}</td><td>${pl(d, g)}</td>`).join('')}</tr>`).join('');
  const card = (label: string, n: number) => `<div class="c"><b>${n.toLocaleString('en-IN')}</b><span>${label}</span></div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>DANKA CLUB · numbers</title><style>
body{margin:0;font:15px/1.45 system-ui,sans-serif;background:#0B1220;color:#F5EFE3}main{max-width:900px;margin:0 auto;padding:20px 14px 40px}
h1{font-size:20px;margin:0 0 4px;color:#E2B865}p{color:#9AA6BC;margin:0 0 16px}h2{font-size:15px;margin:22px 0 8px;color:#E2B865}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}.c{background:#121A2B;border:1px solid #26324A;border-radius:10px;padding:10px}
.c b{display:block;font-size:22px}.c span{color:#9AA6BC;font-size:12.5px}
.t{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:13.5px}th,td{padding:6px 8px;border-bottom:1px solid #26324A;text-align:right;white-space:nowrap}
th:first-child,td:first-child{text-align:left}thead th{color:#9AA6BC;font-weight:600}small{color:#E2B865}</style></head><body><main>
<h1>DANKA CLUB · numbers</h1><p>Counting since ${s.firstDay ? esc(fmtDay(s.firstDay)) : 'today'} (India time). Computer players are not counted as players. Before counting began (Cloudflare's room list on 12 Dec): about 220 Danka rooms and 5 Least Count rooms had been played.</p>
<h2>All time</h2><div class="g">${card('different players', s.allPlayers)}
${GAMES.map(([g, n]) => card(`${n} rooms created`, tot(g, 'rooms_created')) + card(`${n} rooms started`, tot(g, 'rooms_started')) + card(`${n} ${unit(g)} played`, tot(g, 'games_played'))).join('')}
${GAMES.map(([g, n]) => card(`${n} vs computer rooms`, tot(g, 'rooms_vs_computer'))).join('')}</div>
<h2>By day</h2><div class="t"><table><thead><tr><th rowspan="2">Day</th><th rowspan="2">Players</th>${GAMES.map(([, n]) => `<th colspan="4" style="text-align:center">${n}</th>`).join('')}</tr>
<tr>${GAMES.map(([g]) => `<th>Rooms made</th><th>Started</th><th>${unit(g)[0].toUpperCase()}${unit(g).slice(1)}</th><th>Players</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
</main></body></html>`;
}
