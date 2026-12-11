// LEAST COUNT: the table, waiting room, reveal, scoreboard and final standings.
// Every move is checked by the server; this screen only shows the state and sends intentions.
import { useEffect, useMemo, useRef, useState } from 'react';
import { verifyCommitment, type LcEvent, type LcView } from '@danka/engine';
import { tokenFor, type Me } from '../lib/identity';
import { RoomClient, SERVER, type Quality, type ServerMsg, type Status } from '../lib/net';
import { play } from '../lib/sound';
import { buzz, HAP } from '../lib/haptics';
import { settings } from '../lib/settings';
import { burst, centerOf, deckEl, fly, seatAvatar, seatMinis, shuffleDeck } from '../lib/fx';
import { CardFace } from '../lib/cards';
import { useTableFrame } from '../lib/tableFrame';
import { CX, RAIL_BOTTOM, geo, posFor, toward } from '../lib/tableGeo';
import type { ToastFn } from '../App';
import { Icon } from './Icon';
import '../lc.css';

const COLORS = ['#F4A300', '#81B29A', '#E07A5F', '#F2CC8F', '#B8A1D9', '#6FB7E0'];
const colorOf = (i: number) => COLORS[i % COLORS.length];
const ini = (name: string) => name.replace(/\(CPU\)/, '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?';

/* ---------- cards ---------- */
const isJoker = (c: string) => c[0] === 'X';
const rankOf = (c: string) => (isJoker(c) ? 'X' : c.slice(0, -1));
const ORDER: Record<string, number> = { X: 0, A: 1, T: 10, J: 11, Q: 12, K: 13 };
const rankNo = (c: string) => ORDER[rankOf(c)] ?? Number(rankOf(c));
/** A card's points this round: printed Jokers and the number joker's rank are 0. */
const pts = (c: string, jr: string | null = null) => (isJoker(c) || (jr !== null && rankOf(c) === jr) ? 0 : rankOf(c) === 'A' ? 1 : 'TJQK'.includes(rankOf(c)) ? 10 : Number(rankOf(c)));
const rankLabel = (r: string) => (r === 'T' ? '10' : r);
const RANK_WORD: Record<string, [string, string]> = {
  X: ['Joker', 'Jokers'], A: ['Ace', 'Aces'], T: ['10', '10s'], J: ['Jack', 'Jacks'], Q: ['Queen', 'Queens'], K: ['King', 'Kings'],
};
const rankWord = (r: string, n: number) => (RANK_WORD[r] ? RANK_WORD[r][n === 1 ? 0 : 1] : n === 1 ? r : `${r}s`);
const SUIT_CH = ['♠', '♥', '♦', '♣'];
const short = (c: string) => (isJoker(c) ? 'Joker' : `${rankOf(c) === 'T' ? '10' : rankOf(c)}${SUIT_CH['shdc'.indexOf(c.slice(-1))]}`);
/** Sorted so equal ranks sit together (easy to drop a pair): Jokers and number jokers first, then Aces, 2 … K. */
const sortHand = (h: string[], jr: string | null = null) => {
  const key = (c: string) => (jr !== null && rankOf(c) === jr ? -1 : rankNo(c));
  return h.slice().sort((a, b) => key(a) - key(b) || a.localeCompare(b));
};

function LcCard({ code, size = 'md', className = '', wild = false }: { code: string; size?: 'xs' | 'sm' | 'md' | 'lg'; className?: string; wild?: boolean }) {
  return (
    <div className={`lcc ${size} ${className}${wild ? ' wild' : ''}`}>
      {isJoker(code)
        ? <div className="cf jkr" aria-label="Joker"><span className="jk-star">★</span><span className="jk-word">JOKER</span><span className="jk-zero">0</span></div>
        : <CardFace code={code} />}
      {wild && <span className="wild-0" aria-label="number joker, 0 points">0</span>}
    </div>
  );
}

/** A face-up card for the flying animation layer (plain HTML: the layer sits outside React). */
const SUIT_PATH = [
  '<path d="M50 4C58 20 92 38 92 60c0 14-10 22-22 22-8 0-14-4-17-9 1 10 5 17 13 23H34c8-6 12-13 13-23-3 5-9 9-17 9-12 0-22-8-22-22C8 38 42 20 50 4z"/>',
  '<path d="M50 92C22 68 4 52 4 31 4 16 15 6 28 6c10 0 18 6 22 15 4-9 12-15 22-15 13 0 24 10 24 25 0 21-18 37-46 61z"/>',
  '<path d="M50 3C60 20 74 36 88 50 74 64 60 80 50 97 40 80 26 64 12 50 26 36 40 20 50 3z"/>',
  '<circle cx="50" cy="27" r="19"/><circle cx="26" cy="57" r="19"/><circle cx="74" cy="57" r="19"/><circle cx="50" cy="50" r="12"/><path d="M45 52c0 22-4 33-13 44h36c-9-11-13-22-13-44z"/>',
];
function faceHTML(c: string): string {
  if (isJoker(c)) return '<div class="lcc sm"><div class="cf jkr"><span class="jk-star">★</span><span class="jk-word">JOKER</span><span class="jk-zero">0</span></div></div>';
  const s = 'shdc'.indexOf(c.slice(-1));
  const r = rankOf(c) === 'T' ? '10' : rankOf(c);
  const svg = `<svg class="suit" viewBox="0 0 100 100">${SUIT_PATH[s]}</svg>`;
  return `<div class="lcc sm"><div class="cf ${['s-sp', 's-ht', 's-di', 's-cl'][s]}"><span class="cr">${r}</span><span class="cs">${svg}</span><span class="cbig">${svg}</span></div></div>`;
}

function bubble(seat: number, text: string) {
  const b = document.querySelector(`[data-seat="${seat}"] .bubble`) as HTMLElement & { _t?: number } | null;
  if (!b) return;
  b.textContent = text;
  b.classList.add('show');
  clearTimeout(b._t);
  b._t = window.setTimeout(() => b.classList.remove('show'), 1900);
}

function useTicker(ms: number, on = true) {
  const [, force] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => force((x) => x + 1), ms); return () => clearInterval(t); }, [ms, on]);
}

type Sheet = null | 'result' | 'scores' | 'admin' | 'leave' | 'rules';
type Banner = { title: string; sub: string; kind: 'good' | 'bad' | 'info' } | null;

export function LeastCountRoom({ me, code, toast, onExit, onSettings }: { me: Me; code: string; toast: ToastFn; onExit: (msg?: string) => void; onSettings: () => void }) {
  const [view, setView] = useState<LcView | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const [quality, setQuality] = useState<{ q: Quality; rtt: number }>({ q: 'good', rtt: 0 });
  const [sheet, setSheet] = useState<Sheet>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [dealing, setDealing] = useState(false);
  const [landed, setLanded] = useState(0);
  const [tick, setTick] = useState(0);
  const client = useRef<RoomClient | null>(null);
  const queue = useRef<LcEvent[]>([]);
  const viewRef = useRef<LcView | null>(null);
  const bannerTimer = useRef(0);
  viewRef.current = view;

  const showBanner = (b: NonNullable<Banner>, ms = 2400) => {
    setBanner(b);
    clearTimeout(bannerTimer.current);
    bannerTimer.current = window.setTimeout(() => setBanner(null), settings.reduce ? 1400 : ms);
  };

  /* ---------- connection ---------- */
  useEffect(() => {
    const onMsg = (m: ServerMsg) => {
      if (m.t === 'lc_state') {
        setView(m.view);
        queue.current.push(...m.events);
        setTick((t) => t + 1);
      } else if (m.t === 'error' && viewRef.current) {
        play('error'); buzz(HAP.error); toast(m.message);
      }
    };
    const c = new RoomClient(code, tokenFor(me), onMsg, (s, detail) => {
      setStatus(s);
      if (s === 'rejected') onExit(detail?.message ?? 'Could not join that room.');
      if (s === 'replaced') onExit('This table is open on another phone or tab.');
      if (s === 'left') onExit(detail?.code === 'removed' ? 'The admin removed you from the tournament. Your scores stay on the scoreboard.' : undefined);
      if (s === 'closed') onExit('The admin closed the room.');
    }, (q, rtt) => setQuality({ q, rtt }), 'leastcount');
    client.current = c;
    const wake = () => { if (document.visibilityState === 'visible') c.wake(); };
    const online = () => c.wake();
    const offline = () => c.offline();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => {
      c.stop();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  /* ---------- keep the screen awake while seated ---------- */
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const get = async () => { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed */ } };
    const vis = () => { if (document.visibilityState === 'visible') get(); };
    get();
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); lock?.release().catch(() => {}); };
  }, []);

  /* ---------- events → sound, haptics, animation ---------- */
  useEffect(() => {
    const v = view;
    if (!v) return;
    const evs = queue.current.splice(0);
    const you = v.you;
    const name = (i: number) => (i === you ? 'You' : v.players[i]?.name ?? '');
    const openEl = () => document.getElementById('open-pile');
    let dealEnds = 0; // when this batch's deal animation finishes (the first turn's chime waits for it)
    for (const e of evs) {
      switch (e.e) {
        case 'joined': if (!e.rejoined && e.seat !== you) { play('knock'); buzz(HAP.land); toast(`${e.name} joined the table`); } break;
        case 'left': if (e.seat !== you) toast(`${e.name} left the tournament`); break;
        case 'limit': play('tick'); break;
        case 'size': play('tick'); break;
        case 'timer': toast(`The admin switched the turn timer ${e.on ? `on (${v.rules.turnSeconds} s)` : 'off'}`); break;
        case 'call_off': toast('The admin called off the tournament. It ends after this round.'); break;
        case 'round':
          setSheet((s) => (s === 'result' ? null : s));
          play('gong'); buzz(HAP.rise);
          showBanner({ kind: 'info', title: `ROUND ${e.round}`, sub: `${name(e.dealer)} ${e.dealer === you ? 'deal' : 'deals'} · ${v.rules.cardsEach} cards each · then the joker is turned up` }, 1800);
          break;
        case 'deal': {
          setDealing(true); setLanded(0);
          shuffleDeck(); play('shuffle');
          const per = settings.reduce ? 10 : 42, fly1 = settings.reduce ? 60 : 220, gap = settings.reduce ? 10 : 50, lead = settings.reduce ? 0 : 900;
          let t = lead;
          for (let r = 0; r < e.cardsEach; r++) {
            const st = t;
            e.order.forEach((s, k) => {
              const delay = st + k * per;
              const target = s === you ? centerOf(document.getElementById('lc-hand')) : centerOf(seatMinis(s));
              setTimeout(() => play('flick'), delay);
              fly('fly-card back', '', centerOf(deckEl()), target, fly1, { delay, arc: 22, spin: s === you ? 0 : 180, s1: s === you ? 1.4 : 0.6 })
                .then(() => { if (s === you) { play('land'); buzz(HAP.land); } });
            });
            t = st + e.order.length * per + fly1;
            setTimeout(() => setLanded(r + 1), t);
            t += gap;
          }
          setTimeout(() => {
            fly('', faceHTML(e.joker), centerOf(deckEl()), centerOf(document.getElementById('lc-wild')), 300, { arc: 16, spin: -90 }).then(() => play('land'));
          }, t);
          setTimeout(() => {
            fly('', faceHTML(e.open), centerOf(deckEl()), centerOf(openEl()), 300, { arc: 20 }).then(() => play('land'));
          }, t + 260);
          setTimeout(() => {
            play('chime');
            showBanner({ kind: 'good', title: `JOKER: ${rankLabel(e.jokerRank)}`, sub: isJoker(e.joker) ? 'A printed Joker was turned up, so every Ace is 0 points this round' : `Every ${rankWord(e.jokerRank, 1)} is 0 points this round` }, 2200);
          }, t + 600);
          t += 260;
          setTimeout(() => { setDealing(false); }, t + 320);
          dealEnds = t + 320;
          break;
        }
        case 'turn':
          if (e.seat === you) setTimeout(() => { play('chime'); buzz(HAP.turn); }, dealEnds);
          break;
        case 'discard': {
          const from = e.seat === you ? centerOf(document.getElementById('lc-hand')) : centerOf(seatAvatar(e.seat));
          e.cards.forEach((c, k) => fly('', faceHTML(c), from, centerOf(document.getElementById('lc-pending') ?? openEl()), 340, { delay: k * 90, arc: 30, spin: k * 8 - 8 }).then(() => play('land')));
          play('flick');
          if (e.triple) {
            if (e.seat === you) { buzz(HAP.click); toast('Three of a kind: you must pick from the closed deck'); }
            else bubble(e.seat, 'Three of a kind!');
            play('chime');
          } else if (e.matched) {
            bubble(e.seat, 'Matched! No pickup');
            play('fanfare', false);
            if (e.seat === you) buzz(HAP.win);
          } else if (e.auto) bubble(e.seat, 'Time up');
          break;
        }
        case 'pick': {
          const to = e.seat === you ? centerOf(document.getElementById('lc-hand')) : centerOf(seatMinis(e.seat));
          const src = e.from === 'open' ? centerOf(openEl()) : centerOf(deckEl());
          fly(e.from === 'open' && e.card ? '' : 'fly-card back', e.from === 'open' && e.card ? faceHTML(e.card) : '', src, to, 360, { arc: 26 }).then(() => { play('land'); if (e.seat === you) buzz(HAP.land); });
          if (e.seat !== you) bubble(e.seat, e.from === 'open' ? `Took ${short(e.card ?? '')}` : 'From the deck');
          break;
        }
        case 'reshuffle': shuffleDeck(); play('shuffle'); toast('The closed deck ran out: the open pile was shuffled into a new deck'); break;
        case 'declare': {
          play('drum'); buzz(HAP.drum);
          showBanner({ kind: 'info', title: 'UNDER!', sub: `${name(e.seat)} ${e.seat === you ? 'declare' : 'declares'} with ${e.points} point${e.points === 1 ? '' : 's'} · all cards are revealed` }, 2000);
          break;
        }
        case 'result': {
          const ok = e.success;
          setTimeout(() => {
            if (ok) { play('fanfare', true); if (e.caller === you) buzz(HAP.win); burst(centerOf(seatAvatar(e.caller)), ['#F4A300', '#FFF6DD', '#2FBF71', '#C8963E'], 22); }
            else { play('lose'); buzz(HAP.thud); }
            setSheet((s) => (s === null || s === 'scores' ? 'result' : s));
          }, settings.reduce ? 600 : 2000);
          break;
        }
        case 'out': setTimeout(() => toast(e.seat === you ? `You are out: ${e.total} points reached the limit` : `${v.players[e.seat]?.name} is out with ${e.total} points`), 2600); break;
        case 'ended': setTimeout(() => { play('fanfare', true); buzz(HAP.win); }, 2400); break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  /* ---------- your turn: remind every 12 s (3 times) ---------- */
  const myTurn = !!view && view.phase === 'playing' && view.turn === view.you;
  const turnKey = myTurn ? `${view!.round}:${view!.turn}:${view!.step}:${view!.closedCount}:${view!.openCount}` : '';
  useEffect(() => {
    if (!turnKey || dealing) return;
    let n = 0;
    const id = setInterval(() => { if (++n > 3) return clearInterval(id); play('chime'); buzz(HAP.nudge); }, 12_000);
    return () => clearInterval(id);
  }, [turnKey, dealing]);

  /* ---------- turn timer ring (only when the admin has switched the timer on) ---------- */
  useEffect(() => {
    if (!view || view.phase !== 'playing' || !view.deadline || view.turn < 0) return;
    const C = 2 * Math.PI * 28, total = view.rules.turnSeconds * 1000, at = view.deadline.at, turn = view.turn, you = view.you;
    let raf = 0, lastSec = -1;
    const loop = () => {
      const fg = document.querySelector(`[data-seat="${turn}"] .ring .fg`) as SVGCircleElement | null;
      const rem = Math.max(0, at - (client.current?.serverNow() ?? Date.now()));
      if (fg) { fg.style.strokeDasharray = String(C); fg.style.strokeDashoffset = String(C * (1 - rem / total)); fg.classList.toggle('low', rem < 5000); }
      if (turn === you && rem < 5000 && rem > 0) { const s = Math.ceil(rem / 1000); if (s !== lastSec) { lastSec = s; play('tick'); buzz(HAP.tick); } }
      if (rem > 0) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      const fg = document.querySelector(`[data-seat="${turn}"] .ring .fg`) as SVGCircleElement | null;
      if (fg) { fg.style.strokeDasharray = ''; fg.style.strokeDashoffset = ''; }
    };
  }, [view?.turn, view?.deadline?.at, view?.phase, view?.step]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!view) {
    return (
      <section className="screen" id="lobby">
        <div className="center-msg"><div className="spinner" /><p>{status === 'reconnecting' ? 'Reconnecting…' : `Joining room ${code}…`}</p>
          <button className="btn line" onClick={() => onExit()}>Cancel</button></div>
      </section>
    );
  }

  const send = client.current!;
  const offlineBanner = status === 'reconnecting' || quality.q === 'offline'
    ? <div className="status-banner">{navigator.onLine ? 'Connection lost. Reconnecting… your seat is held.' : 'No internet. Your seat is held; you will rejoin automatically.'}</div> : null;
  const sheets = (
    <>
      <div className={`scrim${sheet ? ' on' : ''}`} onClick={() => setSheet(null)} />
      <ResultSheet open={sheet === 'result'} view={view} client={send} onScores={() => setSheet('scores')} onClose={() => setSheet(null)} />
      <ScoresSheet open={sheet === 'scores'} view={view} onClose={() => setSheet(null)} onRules={() => setSheet('rules')} />
      <RulesSheet open={sheet === 'rules'} view={view} onClose={() => setSheet(null)} />
      <AdminSheet open={sheet === 'admin'} view={view} client={send} onClose={() => setSheet(null)} />
      <LeaveSheet open={sheet === 'leave'} view={view} client={send} onExit={onExit} onClose={() => setSheet(null)} />
    </>
  );

  if (view.phase === 'lobby') return <><Lobby view={view} code={code} client={send} toast={toast} onExit={onExit} onSheet={setSheet} onSettings={onSettings} />{sheets}{offlineBanner}</>;
  if (view.phase === 'ended' && sheet !== 'result' && sheet !== 'scores') return <><Final view={view} onExit={onExit} onSheet={setSheet} />{sheets}{offlineBanner}</>;

  return (
    <>
      <Table view={view} code={code} client={send} quality={quality} dealing={dealing} landed={landed} onSheet={setSheet} onSettings={onSettings} />
      {offlineBanner}
      {banner && <div key={banner.title + banner.sub} className={`big-banner lc-${banner.kind}`} role="status"><b>{banner.title}</b><span>{banner.sub}</span></div>}
      {sheets}
    </>
  );
}

/* ================= TABLE ================= */

function Table({ view, code, client, quality, dealing, landed, onSheet, onSettings }: {
  view: LcView; code: string; client: RoomClient; quality: { q: Quality; rtt: number }; dealing: boolean; landed: number; onSheet: (s: Sheet) => void; onSettings: () => void;
}) {
  useTicker(1000, !!view.deadline);
  const H = useTableFrame();
  const you = view.you, n = view.players.length;
  const meP = view.players[you];
  const o = view.options;
  const myTurn = view.phase === 'playing' && view.turn === you;
  const jr = view.jokerRank ?? null;
  const hand = useMemo(() => sortHand(view.hand, jr), [view.hand, jr]);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // a fresh state clears the tap lock; a changed hand or a new step clears the selection
  useEffect(() => { setBusy(false); }, [view]);
  useEffect(() => { setSel((s) => s.filter((c) => view.hand.includes(c))); }, [view.hand]);
  useEffect(() => { if (view.step !== 'discard') setSel([]); }, [view.step, view.turn]);
  useEffect(() => { if (!busy) return; const t = setTimeout(() => setBusy(false), 4000); return () => clearTimeout(t); }, [busy]);

  const act = (a: Parameters<RoomClient['lcAct']>[0]) => { if (busy) return; setBusy(true); client.lcAct(a); buzz(HAP.click); };
  const tapCard = (c: string) => {
    if (dealing || view.phase !== 'playing') return;
    play('tick'); buzz(HAP.peek);
    setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : s.length && rankOf(s[0]) !== rankOf(c) ? [c] : [...s, c]));
  };
  const selRank = sel.length ? rankOf(sel[0]) : null;
  const topRank = view.openTop ? rankOf(view.openTop) : null;
  const willMatch = !!selRank && selRank === topRank && sel.length !== 3;
  const willTriple = sel.length === 3;
  const dropHint = !sel.length ? 'tap your cards'
    : willTriple ? 'three of a kind: must pick from deck'
    : willMatch ? 'matches the open card: no pickup!'
    : `${sel.length} × ${rankWord(selRank!, 1)} · −${sel.reduce((a, c) => a + pts(c, jr), 0)} pts`;

  const seatPos = (i: number) => posFor((i - you + n) % n, n, H);
  const dealerAt = (() => {
    if (view.dealer === you) return { x: CX + 30, y: H - RAIL_BOTTOM - 10 };
    const p = seatPos(view.dealer); if (!p) return { x: -50, y: -50 };
    const q = toward(p, H, 0.22, 44, 64); return { x: q.x, y: q.y + 30 };
  })();
  const turnName = view.players[view.turn]?.name ?? '';
  const turnP = view.players[view.turn];
  const res = view.result;
  const status =
    view.phase === 'playing' ? (
      dealing ? 'Dealing 7 cards each…'
      : !meP?.inRound ? (meP?.out ? `You are out. Watching ${turnName} play.` : meP?.left ? 'You left this tournament.' : `${turnName} is playing…`)
      : myTurn ? (view.step === 'pick'
        ? (view.mustClosed ? 'Three of a kind: pick a card from the closed deck' : 'Now pick one card: the closed deck or the open card')
        : view.hand.length === 0 ? 'No cards left: declare UNDER'
        : o.declare ? `Your turn: drop cards, or call UNDER with ${view.points} point${view.points === 1 ? '' : 's'}` : 'Your turn: drop a card, or a set of the same rank')
      : turnP && !turnP.connected && !turnP.bot ? `${turnName} is offline. ${view.timerOn ? 'The timer plays for them.' : 'The admin can switch on the turn timer.'}`
      : view.step === 'pick' ? `${turnName} is picking a card…` : `${turnName} is playing…`)
    : view.phase === 'reveal' && res ? (res.success ? `${res.caller === you ? 'You' : view.players[res.caller]?.name} called UNDER and won the round` : `Wrong UNDER: ${res.caller === you ? 'you get' : `${view.players[res.caller]?.name} gets`} +${view.rules.wrongPenalty}`)
    : '';
  const last = view.last;
  const lastText = last && view.phase === 'playing' && last.seat !== view.turn
    ? `${last.seat === you ? 'You' : view.players[last.seat]?.name} dropped ${last.cards.map(short).join(' ')}${last.from === 'none' ? ' · no pickup' : last.from === 'open' ? ' · took the open card' : last.from === 'closed' ? ' · picked from the deck' : ''}`
    : '';
  const dl = view.deadline ? Math.max(0, Math.ceil((view.deadline.at - client.serverNow()) / 1000)) : null;
  const pickOpen = !!o.pick?.open, pickClosed = !!o.pick?.closed;

  return (
    <section className="screen lc" id="table" aria-label="Least Count table">
      <div className="topbar">
        <button className="icon-btn" aria-label="Leave or step away" onClick={() => { play('tap'); onSheet('leave'); }}><Icon name="home" /></button>
        <span className="room-chip">{code}</span>
        <span className={`signal ${quality.q}`} role="img" aria-label={quality.q === 'offline' ? 'Offline' : `Connection ${quality.q}`}><i /><i /><i /></span>
        <button className="icon-btn" aria-label="Scoreboard" onClick={() => { play('tap'); onSheet('scores'); }}><Icon name="ledger" /></button>
        {view.isAdmin
          ? <button className={`icon-btn${view.callOff ? ' on' : ''}`} aria-label="Admin controls" onClick={() => { play('tap'); onSheet('admin'); }}><Icon name="crown" /></button>
          : <button className="icon-btn" aria-label="Settings" onClick={onSettings}><Icon name="sliders" /></button>}
      </div>
      <div id="table-area" style={{ ['--cy' as string]: `${geo(H).cy}px` }}>
        <div className="rail" /><div className="felt"><span className="felt-logo">LEAST COUNT</span></div>
        <div className="center lc-center">
          <div className="lc-piles">
            <button id="deck" className={`lc-deck${pickClosed ? ' can' : ''}`} aria-label={pickClosed ? 'Pick from the closed deck' : `Closed deck, ${view.closedCount} cards`}
              disabled={!pickClosed || busy} onClick={() => act({ type: 'pick', from: 'closed' })}>
              {view.jokerCard && !dealing && <span id="lc-wild" className="lc-wild" aria-hidden="true"><LcCard code={view.jokerCard} size="sm" /></span>}
              {dealing && <span id="lc-wild" className="lc-wild ghost" aria-hidden="true" />}
              <div className="dk back" /><div className="dk back" /><div className="dk back" />
              <span className="pile-n num">{view.closedCount}</span>
              <small className="lc-wild-label">{view.jokerRank && !dealing ? <>JOKER <b>{rankLabel(view.jokerRank)}</b> = 0</> : 'DECK'}</small>
            </button>
            <button id="open-pile" className={`lc-open${pickOpen ? ' can' : ''}${view.mustClosed && myTurn ? ' locked' : ''}`} aria-label={view.openTop ? `Open card ${short(view.openTop)}${pickOpen ? ', tap to take it' : ''}` : 'Open pile'}
              disabled={!pickOpen || busy} onClick={() => act({ type: 'pick', from: 'open' })}>
              {view.openCount > 1 && <div className="under back-ivory" />}
              {view.openTop && !dealing ? <LcCard code={view.openTop} size="lg" wild={!!jr && rankOf(view.openTop) === jr} /> : <div className="lcc lg empty-slot" />}
              <small>OPEN</small>
            </button>
          </div>
          {view.pending.length > 0 && (
            <div id="lc-pending" className="lc-pending" aria-label="Cards just dropped">
              {view.pending.map((c) => <LcCard key={c} code={c} size="xs" wild={!!jr && rankOf(c) === jr} />)}
              <span>dropped</span>
            </div>
          )}
          <span className="hand-no num">Round {view.round} · Limit {view.limit}{view.timerOn && dl !== null && view.phase === 'playing' ? ` · ${dl}s` : ''}</span>
          {view.callOff && <div className="mode-info">Last round: called off</div>}
          <div className={`status-line${myTurn ? ' mine' : ''}`}>{status}</div>
          {lastText && <div className="lc-last">{lastText}</div>}
        </div>
        {view.players.map((s, i) => {
          if (i === you) return null;
          const pos = seatPos(i);
          if (!pos) return null;
          const cls = ['seat', pos.s, view.turn === i && view.phase === 'playing' ? 'turn' : '', s.out || s.left ? 'out' : ''].join(' ');
          const count = dealing ? Math.min(s.cardCount, landed) : s.cardCount;
          return (
            <div key={i} className={cls} data-seat={i} style={{ left: pos.x, top: pos.y }}>
              <div className="av-wrap">
                <svg className="ring" viewBox="0 0 60 60"><circle className="bg" cx="30" cy="30" r="28" /><circle className="fg" cx="30" cy="30" r="28" /></svg>
                <div className="av" style={{ background: colorOf(i) }}>{ini(s.name)}</div>
                <span className={`dot${s.connected || s.bot ? '' : ' amber'}`} />
                {s.bot && <span className="cpu-badge" aria-label="Computer player">CPU</span>}
                <div className="bubble" />
                <div className="minis">{s.inRound && Array.from({ length: Math.min(count, 3) }, (_, c) => <div key={c} className="mini back" />)}</div>
              </div>
              <div className="plate"><div className="nm">{s.name.replace(' (CPU)', '')}</div>
                <div className="co num">{s.total}<small> pts</small></div></div>
              {(s.out || s.left) && <span className="tag out">{s.left ? 'Left' : 'Out'}</span>}
              {s.inRound && view.phase === 'playing' && <span className="lc-count num">{s.cardCount}</span>}
            </div>
          );
        })}
        <div id="dealer-btn" style={{ left: dealerAt.x, top: dealerAt.y }}>D</div>
      </div>
      <div className={`me lc-me${myTurn ? ' turn' : ''}${meP && (meP.out || meP.left) ? ' packed' : ''}`} id="me" data-seat={you}>
        <div className="lc-me-row">
          <div className="av-wrap">
            <svg className="ring" viewBox="0 0 60 60"><circle className="bg" cx="30" cy="30" r="28" /><circle className="fg" cx="30" cy="30" r="28" /></svg>
            <div className="av">{ini(meP?.name ?? '')}</div><div className="bubble" />
          </div>
          <div className="lc-me-info"><b>{meP?.name}</b><span className="num">Total {meP?.total ?? 0} / {view.limit}</span></div>
          {view.phase === 'playing' && meP?.inRound && (
            <div className={`lc-points${view.points <= view.rules.declareMax ? ' low' : ''}`}><small>HAND</small><b className="num">{dealing ? '–' : view.points}</b></div>
          )}
        </div>
        <div id="lc-hand" className={`lc-hand n${hand.length}`} aria-label="Your cards">
          {view.phase === 'playing' && hand.map((c, k) => {
            const nn = hand.length, mid = (nn - 1) / 2;
            const step = Math.min(50, nn > 1 ? 300 / (nn - 1) : 0);
            const x = (k - mid) * step, rot = (k - mid) * (nn > 5 ? 3.2 : 4);
            const shown = !dealing || k < landed;
            const on = sel.includes(c);
            return (
              <button key={c} className={`hc${on ? ' sel' : ''}${shown ? '' : ' hidden'}${selRank && rankOf(c) === selRank && !on ? ' same' : ''}`}
                style={{ transform: `translateX(${x}px) translateY(${on ? -22 : Math.abs(k - mid) * 2.5}px) rotate(${rot}deg)`, zIndex: k + 1 }}
                aria-pressed={on} aria-label={`${short(c)}, ${pts(c, jr)} point${pts(c, jr) === 1 ? '' : 's'}`} onClick={() => tapCard(c)}>
                {dealing ? <div className="lcc lg"><div className="bk back" /></div> : <LcCard code={c} size="lg" wild={!!jr && rankOf(c) === jr} />}
              </button>
            );
          })}
          {view.phase === 'playing' && meP && !meP.inRound && <div className="lc-out-note">{meP.out ? `Out with ${meP.total} points` : 'You left this tournament'}</div>}
        </div>
      </div>
      <div className="actions">
        {view.phase === 'reveal' ? (
          <div className="abtns">
            <button className="ab see" onClick={() => { play('tap'); onSheet('result'); }}>Results<small>round {view.round}</small></button>
            {view.isAdmin
              ? <button className="ab chaal" disabled={!o.start} onClick={() => { client.send({ t: 'lc_start' }); buzz(HAP.click); play('tap'); }}>NEXT ROUND<small>round {view.round + 1}</small></button>
              : <button className="ab chaal" disabled>Waiting<small>for the admin</small></button>}
          </div>
        ) : myTurn && view.step === 'pick' ? (
          <div className="abtns">
            <button className="ab raise" disabled={!pickClosed || busy} onClick={() => act({ type: 'pick', from: 'closed' })}>Closed deck<small className="num">{view.closedCount} cards</small></button>
            <button className="ab chaal" disabled={!pickOpen || busy} onClick={() => act({ type: 'pick', from: 'open' })}>
              Open card<small>{view.mustClosed ? 'not after three of a kind' : view.openTop ? `${short(view.openTop)} · ${pts(view.openTop, jr)} pt${pts(view.openTop, jr) === 1 ? '' : 's'}` : ''}</small></button>
          </div>
        ) : (
          <div className={`abtns${dealing ? ' locked' : ''}`}>
            <button className={`ab show lc-under${o.declare ? ' ready' : ''}`} disabled={!o.declare || busy || dealing} onClick={() => act({ type: 'declare' })}>
              UNDER<small>{o.declare ? `call with ${view.points}` : `at ${view.rules.declareMax} or less`}</small></button>
            <button className={`ab chaal${willMatch ? ' must' : ''}`} disabled={!o.discard || !sel.length || busy || dealing} onClick={() => { act({ type: 'discard', cards: sel }); setSel([]); }}>
              {sel.length > 1 ? `DROP ${sel.length}` : 'DROP'}<small>{myTurn ? dropHint : view.phase === 'playing' ? 'wait for your turn' : ''}</small></button>
          </div>
        )}
      </div>
    </section>
  );
}

/* ================= WAITING ROOM ================= */

function Lobby({ view, code, client, toast, onExit, onSheet, onSettings }: { view: LcView; code: string; client: RoomClient; toast: ToastFn; onExit: (m?: string) => void; onSheet: (s: Sheet) => void; onSettings: () => void }) {
  const isAdmin = view.isAdmin;
  const n = view.players.length, size = view.tableSize;
  const [removing, setRemoving] = useState<number | null>(null);
  const setSize = (v: number) => { client.send({ t: 'size', size: v }); play('tick'); buzz(HAP.tick); };
  return (
    <section className="screen" id="lobby" aria-label="Least Count waiting room">
      <div className="bar">
        <button className="icon-btn" aria-label="Leave waiting room" onClick={() => { if (isAdmin) onExit(); else { client.send({ t: 'leave' }); } }}><Icon name="back" /></button>
        <h2>Least Count</h2>
        {isAdmin && <button className="icon-btn" style={{ marginLeft: 'auto' }} aria-label="Admin controls" onClick={() => { play('tap'); onSheet('admin'); }}><Icon name="crown" /></button>}
        <button className="icon-btn" style={isAdmin ? undefined : { marginLeft: 'auto' }} aria-label="Settings" onClick={onSettings}><Icon name="sliders" /></button>
      </div>
      <InviteCard code={code} toast={toast} />
      <div className="lc-limit">
        <div><small>Elimination limit</small><b>{isAdmin ? 'Choose before you start' : `${view.limit} points`}</b></div>
        <div className="seg" role="radiogroup" aria-label="Elimination limit">
          {view.rules.limits.map((l) => (
            <button key={l} role="radio" aria-checked={view.limit === l} className={view.limit === l ? 'on' : ''} disabled={!isAdmin}
              onClick={() => { client.send({ t: 'limit', limit: l }); play('tick'); buzz(HAP.tick); }}>{l}</button>
          ))}
        </div>
      </div>
      <div className="lobby-status"><span>{n < size ? `${size - n} seat${size - n === 1 ? '' : 's'} open` : 'Table full'}</span><b className="num">{n}/{size}</b></div>
      <div className="progress"><i style={{ width: `${(n / size) * 100}%` }} /></div>
      {isAdmin && (
        <div className="size-row">
          <span><small>Table size</small><b>{size} players</b></span>
          <span className="stepper">
            <button aria-label="One seat fewer" disabled={size <= Math.max(view.rules.minPlayers, n)} onClick={() => setSize(size - 1)}>−</button>
            <button aria-label="One seat more" disabled={size >= view.rules.maxPlayers} onClick={() => setSize(size + 1)}>+</button>
          </span>
        </div>
      )}
      <div className="seat-list">
        {Array.from({ length: size }, (_, i) => {
          const s = view.players[i];
          if (!s) return (
            <div key={i} className="lrow empty"><span className="ord">#{i + 1}</span>Open seat
              {isAdmin && <button className="add-bot" onClick={() => { client.send({ t: 'add_bot' }); play('tap'); buzz(HAP.tick); }}><Icon name="robot" />Add computer</button>}
            </div>
          );
          return (
            <div key={i} className="lrow pop">
              <span className="ord">#{i + 1}</span>
              <span className="lav" style={{ background: colorOf(i) }}>{ini(s.name)}</span>
              <span className="who"><b>{i === view.you ? `${s.name} (you)` : s.name}</b>
                <span className="badges">{s.isAdmin && <span className="badge">Admin</span>}{s.bot && <span className="badge cpu">Computer</span>}{i === 0 && <span className="badge deal">Deals round 1</span>}{!s.connected && !s.bot && <span className="badge">Offline</span>}</span></span>
              {isAdmin && i !== view.you && (removing === i
                ? <button className="rm-bot sure" onClick={() => { client.send({ t: 'remove_bot', seat: i }); setRemoving(null); play('tap'); buzz(HAP.thud); }}>Remove</button>
                : <button className="rm-bot" aria-label={`Remove ${s.name}`} onClick={() => { if (s.bot) { client.send({ t: 'remove_bot', seat: i }); play('tap'); } else { setRemoving(i); buzz(HAP.tick); } }}>×</button>)}
            </div>
          );
        })}
      </div>
      <p className="rule-note">7 cards each · a number joker under the deck makes its rank 0 · UNDER at {view.rules.declareMax} or less · wrong UNDER or a tie = {view.rules.wrongPenalty} · reach {view.limit} and you are out · last player standing wins. <button className="lc-link" onClick={() => { play('tap'); onSheet('rules'); }}>How to play</button></p>
      <div className="lobby-actions" style={{ gridTemplateColumns: '1fr' }}>
        {isAdmin
          ? <button className="btn gold" disabled={!view.options.start} onClick={() => { client.send({ t: 'lc_start' }); buzz(HAP.click); }}>{n < view.rules.minPlayers ? `Waiting for players (${n}/${view.rules.minPlayers})` : `Start tournament with ${n} · limit ${view.limit}`}</button>
          : <button className="btn gold" disabled>Waiting for the admin to start</button>}
      </div>
    </section>
  );
}

function InviteCard({ code, toast }: { code: string; toast: ToastFn }) {
  const link = `${SERVER}/j/${code}`;
  const share = async () => {
    const text = `Join my Least Count table on DANKA CLUB! Room code: ${code}`;
    try {
      if (navigator.share) { await navigator.share({ title: 'DANKA CLUB · Least Count', text, url: link }); return; }
      await navigator.clipboard.writeText(`${text}\n${link}`);
      toast('Invite copied. Paste it in WhatsApp.');
    } catch { /* cancelled */ }
  };
  return (
    <div className="room-card">
      <div><small>Room code</small><div className="room-code">{code}</div></div>
      <button className="btn line" style={{ height: 46 }} onClick={share}><Icon name="share" />Invite</button>
    </div>
  );
}

/* ================= REVEAL ================= */

function ResultSheet({ open, view, client, onScores, onClose }: { open: boolean; view: LcView; client: RoomClient; onScores: () => void; onClose: () => void }) {
  const r = view.result;
  const [verify, setVerify] = useState<string | null>(null);
  useEffect(() => { setVerify(null); }, [r?.round]);
  if (!r) return <div className="sheet" />;
  const you = view.you;
  const callerName = r.caller === you ? 'You' : view.players[r.caller]?.name ?? '';
  const rows = [...r.hands].sort((a, b) => a.points - b.points || (a.seat === r.caller ? -1 : 1));
  const ended = view.phase === 'ended';
  return (
    <div className={`sheet lc-result${open ? ' on' : ''}`} role="dialog" aria-label="Round result">
      <div className="grab" />
      <div className={`lc-verdict ${r.success ? 'good' : 'bad'}`}>
        <b>{r.success ? 'UNDER!' : 'WRONG UNDER'}</b>
        <span>{r.success
          ? `${callerName} had the lowest points (${r.callerPoints}) and ${r.caller === you ? 'score' : 'scores'} 0`
          : r.reason === 'tie'
            ? `${callerName} tied on ${r.callerPoints}. A tie is not UNDER: +${view.rules.wrongPenalty}`
            : `${rows.filter((h) => h.lowest).map((h) => (h.seat === you ? 'you' : view.players[h.seat]?.name)).join(' & ')} had fewer points (${r.lowestPoints}). ${callerName} ${r.caller === you ? 'get' : 'gets'} +${view.rules.wrongPenalty}`}</span>
        {!r.success && <em className="pen num">+{view.rules.wrongPenalty}</em>}
      </div>
      {r.jokerCard && r.jokerRank && (
        <div className="lc-res-joker"><LcCard code={r.jokerCard} size="xs" /><span>Joker this round: every <b>{rankWord(r.jokerRank, 1)}</b> counted 0</span></div>
      )}
      <div className="sheet-body">
        {rows.map((h) => {
          const p = view.players[h.seat];
          return (
            <div key={h.seat} className={`lc-row${h.lowest ? ' lowest' : ''}${h.seat === r.caller ? ' caller' : ''}`}>
              <span className="lav" style={{ background: colorOf(h.seat) }}>{ini(p?.name ?? '')}</span>
              <div className="lc-row-main">
                <div className="lc-row-top"><b>{h.seat === you ? 'You' : p?.name}</b>
                  {h.seat === r.caller && <span className="badge deal">Called UNDER</span>}
                  {h.lowest && <span className="badge low">Lowest</span>}
                  {r.out.includes(h.seat) && <span className="badge outb">Out</span>}</div>
                <div className="lc-row-cards">{sortHand(h.cards, r.jokerRank).map((c) => <LcCard key={c} code={c} size="xs" wild={!!r.jokerRank && rankOf(c) === r.jokerRank} />)}{!h.cards.length && <span className="fine">no cards</span>}</div>
              </div>
              <div className="lc-row-pts"><small>points</small><b className="num">{h.points}</b></div>
              <div className={`lc-row-score${h.score === 0 ? ' zero' : h.seat === r.caller && !r.success ? ' pen' : ''}`}><small>score</small><b className="num">+{h.score}</b><small className="num">= {p?.total}</small></div>
            </div>
          );
        })}
        <div className={`verify${verify ? ' on' : ''}`}>
          {verify === 'ok' ? <><span className="ok">Fair deal ✓</span> The deck dealt this round matches the fingerprint shown at the deal.<code>#{r.commit.slice(0, 16)}…</code></>
            : verify === 'bad' ? <span>The fingerprint did not match.</span> : null}
        </div>
        <div className="res-btns">
          <button className="btn line" onClick={onScores}><Icon name="ledger" />Scoreboard</button>
          {ended
            ? <button className="btn gold" onClick={onClose}>Final standings</button>
            : view.isAdmin
              ? <button className="btn gold" disabled={!view.options.start} onClick={() => { client.send({ t: 'lc_start' }); buzz(HAP.click); }}>Next round</button>
              : <button className="btn line" onClick={onClose}>Close</button>}
        </div>
        <button className="lc-verify-btn" onClick={async () => { const ok = await verifyCommitment(r.commit, r.deck, r.salt); setVerify(ok ? 'ok' : 'bad'); play(ok ? 'chime' : 'error'); }}>Check this deal was fair</button>
      </div>
    </div>
  );
}

/* ================= SCOREBOARD ================= */

function ScoresSheet({ open, view, onClose, onRules }: { open: boolean; view: LcView; onClose: () => void; onRules: () => void }) {
  const ps = view.players;
  return (
    <div className={`sheet${open ? ' on' : ''}`} role="dialog" aria-label="Scoreboard">
      <div className="grab" />
      <h3>Scoreboard <span className="fine">Limit {view.limit} · out at {view.limit} or more</span></h3>
      <div className="sheet-body">
        <div className="lc-board" style={{ gridTemplateColumns: `44px repeat(${ps.length}, 1fr)` }}>
          <span className="hd">#</span>
          {ps.map((p, i) => <span key={i} className={`hd${p.out || p.left ? ' dim' : ''}`} title={p.name}><i className="lav" style={{ background: colorOf(i) }}>{ini(p.name)}</i></span>)}
          {view.history.map((h) => (
            <Row key={h.round} label={`R${h.round}`} cells={h.scores.map((s, i) => ({ v: s === null ? '·' : `${s}`, cls: s === null ? 'na' : i === h.caller ? (h.success ? 'call ok' : 'call bad') : s === 0 ? 'zero' : '' }))} />
          ))}
          <span className="ft">Total</span>
          {ps.map((p, i) => <span key={i} className={`ft num${p.out ? ' out' : ''}`}>{p.total}</span>)}
        </div>
        <p className="note" style={{ marginTop: 12 }}>Gold = called UNDER and won the round · red = wrong UNDER (+{view.rules.wrongPenalty}) · green = 0 points that round.</p>
        <div className="res-btns" style={{ padding: 0, marginTop: 8 }}>
          <button className="btn line" onClick={onRules}><Icon name="file" />How to play</button>
          <button className="btn gold" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, cells }: { label: string; cells: { v: string; cls: string }[] }) {
  return <><span className="rl">{label}</span>{cells.map((c, i) => <span key={i} className={`num ${c.cls}`}>{c.v}</span>)}</>;
}

/* ================= FINAL ================= */

function Final({ view, onExit, onSheet }: { view: LcView; onExit: (m?: string) => void; onSheet: (s: Sheet) => void }) {
  const winners = view.winners ?? [];
  const order = view.players.map((p, i) => ({ p, i })).sort((a, b) => Number(a.p.left) - Number(b.p.left) || Number(a.p.out) - Number(b.p.out) || a.p.total - b.p.total || (b.p.outRound ?? 0) - (a.p.outRound ?? 0));
  useEffect(() => {
    if (!winners.length || settings.reduce) return;
    const t = setTimeout(() => burst(centerOf(document.querySelector('.lc-trophy')), ['#F4A300', '#FFF6DD', '#2FBF71', '#C8963E', '#E07A5F'], 40), 400);
    return () => clearTimeout(t);
  }, [winners.length]);
  const names = winners.map((w) => (w === view.you ? 'You' : view.players[w]?.name)).join(' & ');
  return (
    <section className="screen" id="lobby" aria-label="Final standings">
      <div className="bar">
        <button className="icon-btn" aria-label="Home" onClick={() => onExit()}><Icon name="home" /></button>
        <h2>Tournament over</h2>
      </div>
      <div className="lc-final">
        <div className="lc-trophy" aria-hidden="true"><svg viewBox="0 0 64 64"><path d="M18 8h28v10c0 10-6 18-14 18S18 28 18 18z" fill="#F4A300" /><path d="M18 12H8c0 8 4 13 11 14M46 12h10c0 8-4 13-11 14" stroke="#E2B865" strokeWidth="3" fill="none" /><path d="M28 36h8v8h-8zM20 46h24v8H20z" fill="#C8963E" /></svg></div>
        <b>{winners.length ? `${names} ${winners.length > 1 || winners[0] === view.you ? 'win' : 'wins'}!` : 'Called off'}</b>
        <span>{view.round} round{view.round === 1 ? '' : 's'} · limit {view.limit}</span>
      </div>
      <div className="seat-list">
        {order.map(({ p, i }, k) => (
          <div key={i} className={`lrow${winners.includes(i) ? ' lc-win' : ''}`}>
            <span className="ord">{k + 1}</span>
            <span className="lav" style={{ background: colorOf(i) }}>{ini(p.name)}</span>
            <span className="who"><b>{i === view.you ? `${p.name} (you)` : p.name}</b>
              <span className="badges">{winners.includes(i) && <span className="badge deal">Winner</span>}{p.out && <span className="badge">Out in round {p.outRound}</span>}{p.left && <span className="badge">Left</span>}</span></span>
            <span className="ready ok num">{p.total}</span>
          </div>
        ))}
      </div>
      <div className="lobby-actions" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <button className="btn line" onClick={() => onSheet('scores')}><Icon name="ledger" />Scoreboard</button>
        <button className="btn gold" onClick={() => onExit()}>Home</button>
      </div>
    </section>
  );
}

/* ================= SHEETS ================= */

function RulesSheet({ open, view, onClose }: { open: boolean; view: LcView; onClose: () => void }) {
  const r = view.rules;
  return (
    <div className={`sheet${open ? ' on' : ''}`} role="dialog" aria-label="How to play Least Count">
      <div className="grab" />
      <h3>How to play</h3>
      <div className="sheet-body lc-rules">
        <p><b>Goal:</b> keep the lowest points in your hand.</p>
        <p><b>Cards:</b> Ace 1 · 2–9 face value · 10, J, Q, K 10 · Joker 0. One deck plus 2 Jokers; {r.cardsEach} cards each.</p>
        <p><b>Number joker:</b> after the deal one card is turned face up under the closed deck and stays there all round. Every card of that rank is worth 0 points that round. If a printed Joker is turned up, the Aces are 0.</p>
        <p><b>Your turn:</b> drop one card, or several of the same rank (any suits). Then pick one card: the closed deck, or the open card on top.</p>
        <p><b>Match:</b> drop the same rank as the open card on top and you don’t pick up that turn.</p>
        <p className="local"><b>Local rule 1:</b> drop exactly three of a kind and you must pick from the closed deck, even if they match the open card.</p>
        <p><b>UNDER:</b> at the start of your turn, before you drop, with {r.declareMax} points or less. Everyone’s cards are shown.</p>
        <p className="local"><b>Local rule 2:</b> you must have fewer points than every other player. Right: you score 0, everyone else their points. Wrong, or a tie: you score {r.wrongPenalty}, the lowest player 0, the rest their points.</p>
        <p><b>Tournament:</b> scores add up round after round. Reach {view.limit} and you are out. The last player left wins.</p>
        <button className="btn line" style={{ width: '100%' }} onClick={onClose}>Got it</button>
      </div>
    </div>
  );
}

function AdminSheet({ open, view, client, onClose }: { open: boolean; view: LcView; client: RoomClient; onClose: () => void }) {
  const [confirm, setConfirm] = useState<null | 'calloff' | number>(null);
  useEffect(() => { if (!open) setConfirm(null); }, [open]);
  const live = view.phase === 'playing' || view.phase === 'reveal';
  return (
    <div className={`sheet${open ? ' on' : ''}`} role="dialog" aria-label="Admin controls">
      <div className="grab" />
      <h3>Admin controls</h3>
      <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="set-row">
          <span className="lbl"><b>Turn timer</b><small>{view.rules.turnSeconds} seconds a turn. If it runs out, the server drops that player’s highest card and picks from the deck.</small></span>
          <button className="switch" role="switch" aria-checked={view.timerOn} aria-label="Turn timer" onClick={() => { client.send({ t: 'timer', on: !view.timerOn }); play('tick'); }} />
        </div>
        {live && view.players.some((p, i) => i !== view.you && !p.left && !p.out) && (
          <div className="set-row col">
            <span className="lbl"><b>Remove a player</b><small>For someone who has gone for good. They are out of the tournament; their score stays on the scoreboard.</small></span>
            <div className="lc-rm-list">
              {view.players.map((p, i) => (i === view.you || p.left || p.out ? null : (
                confirm === i
                  ? <button key={i} className="btn gold" onClick={() => { client.send({ t: 'remove_bot', seat: i }); setConfirm(null); buzz(HAP.thud); }}>Remove {p.name}?</button>
                  : <button key={i} className="btn line" onClick={() => setConfirm(i)}>{p.name}</button>
              )))}
            </div>
          </div>
        )}
        {view.phase !== 'ended' && (confirm === 'calloff'
          ? <div className="confirm-body" style={{ padding: 0 }}>
            <p>{view.phase === 'playing' ? 'The tournament ends when this round’s UNDER is settled.' : 'The tournament ends now.'} The lowest total among the players still in wins.</p>
            <div className="row2"><button className="btn line" onClick={() => setConfirm(null)}>Keep playing</button><button className="btn gold" onClick={() => { client.send({ t: 'call_off' }); onClose(); }}>Call it off</button></div>
          </div>
          : <button className="btn line" disabled={view.callOff} onClick={() => setConfirm('calloff')}>{view.callOff ? 'Called off: ends after this round' : 'Call off the tournament'}</button>)}
        <p className="note">The admin can’t see anyone’s cards or change the deck. Every move is checked by the server.</p>
      </div>
    </div>
  );
}

function LeaveSheet({ open, view, client, onExit, onClose }: { open: boolean; view: LcView; client: RoomClient; onExit: (m?: string) => void; onClose: () => void }) {
  return (
    <div className={`sheet${open ? ' on' : ''}`} role="dialog" aria-label="Leave the table">
      <div className="grab" />
      <h3>Leave the table?</h3>
      <div className="confirm-body">
        <p>{view.isAdmin
          ? 'You are the admin: to finish, call off the tournament in Admin controls. You can step away and come back with the same room code.'
          : 'Step away and come back with the same room code: your seat and cards are kept (the table waits on your turn unless the timer is on). Or leave for good: you are out of this tournament and your score stays on the scoreboard.'}</p>
        <div className={view.isAdmin ? 'row2' : 'row3'}>
          <button className="btn line" onClick={onClose}>Stay</button>
          <button className="btn line" onClick={() => onExit()}>Step away</button>
          {!view.isAdmin && <button className="btn gold" disabled={!view.options.leave} onClick={() => { client.send({ t: 'leave' }); play('tap'); }}>Leave for good</button>}
        </div>
      </div>
    </div>
  );
}
