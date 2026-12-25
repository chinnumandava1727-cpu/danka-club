// LEAST COUNT live room: connection, waiting room, the sideways table, result, scoreboard and final standings.
// Every move is checked by the server; this screen only shows the state and sends intentions.
import { openLooks } from '../../lib/looks';
import { LookButton } from '../../screens/LookPicker';
import { useEffect, useMemo, useRef, useState } from 'react';
import { verifyCommitment, type LcEvent, type LcView } from '@danka/engine';
import { tokenFor, type Me } from '../../lib/identity';
import { RoomClient, SERVER, type Quality, type ServerMsg, type Status } from '../../lib/net';
import { play } from '../../lib/sound';
import { buzz, HAP } from '../../lib/haptics';
import { settings } from '../../lib/settings';
import { burst, centerOf } from '../../lib/fx';
import { useLandscapeFrame } from '../../lib/tableFrame';
import type { ToastFn } from '../../App';
import { Face, loadAvatar } from '../../kit/avatar';
import { Icon } from '../../screens/Icon';
import { LcCard, colorOf, rankOf, rankWord, sortHand } from './cards';
import { Table, type LcPort, type LcSheet } from './Table';
import { useTableFx } from './useTableFx';
import { lcLocal } from './sfx';
import './table.css';

type Sheet = LcSheet;

/** The sideways table; mounting it switches #app to this game's own landscape frame. */
export function LandscapeTable(p: Parameters<typeof Table>[0]) {
  useLandscapeFrame('g-leastcount-frame');
  return <Table {...p} />;
}

export function LeastCountRoom({ me, code, toast, onExit, onSettings, onTraining }: { me: Me; code: string; toast: ToastFn; onExit: (msg?: string) => void; onSettings: () => void; onTraining?: () => void }) {
  const [view, setView] = useState<LcView | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const [quality, setQuality] = useState<{ q: Quality; rtt: number }>({ q: 'good', rtt: 0 });
  const [sheet, setSheet] = useState<Sheet>(null);
  const [tick, setTick] = useState(0);
  const [errN, setErrN] = useState(0);
  const lastStart = useRef(0);
  const client = useRef<RoomClient | null>(null);
  const queue = useRef<LcEvent[]>([]);
  const viewRef = useRef<LcView | null>(null);
  viewRef.current = view;

  /* ---------- connection ---------- */
  useEffect(() => {
    const onMsg = (m: ServerMsg) => {
      if (m.t === 'lc_state') {
        setView(m.view);
        queue.current.push(...m.events);
        setTick((t) => t + 1);
      } else if (m.t === 'error' && viewRef.current) {
        setErrN((n) => n + 1); // unlocks the table's buttons at once (no 4 s wait after a refused move)
        lcLocal.dropAt = 0; lcLocal.pickAt = 0;
        play('error'); buzz(HAP.error); toast(m.message);
      }
    };
    const c = new RoomClient(code, tokenFor(me), onMsg, (s, detail) => {
      setStatus(s);
      if (s === 'rejected') onExit(detail?.message ?? 'Could not join that room.');
      if (s === 'replaced') onExit('This table is open on another phone or tab.');
      if (s === 'left') onExit(detail?.code === 'removed' ? 'The admin removed you from the tournament. Your scores stay on the scoreboard.' : undefined);
      if (s === 'closed') onExit('The admin closed the room.');
    }, (q, rtt) => setQuality({ q, rtt }), 'leastcount', loadAvatar());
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

  const now = () => client.current?.serverNow() ?? Date.now();
  const fx = useTableFx(view, queue.current, tick, {
    toast,
    onResult: () => setSheet((s) => (s === null || s === 'scores' ? 'result' : s)),
    onRound: () => setSheet((s) => (s === 'result' ? null : s)),
    now,
  });
  const port: LcPort = useMemo(() => ({
    act: (a) => client.current?.lcAct(a),
    // a double tap (or the table button and the result panel's button together) starts the round once
    start: () => { const t = Date.now(); if (t - lastStart.current < 3000) return; lastStart.current = t; client.current?.send({ t: 'lc_start' }); },
    now: () => client.current?.serverNow() ?? Date.now(),
  }), []);

  if (!view) {
    return (
      <div className="g-leastcount">
        <section className="screen" id="lobby">
          <div className="center-msg"><div className="spinner" /><p>{status === 'reconnecting' ? 'Reconnecting…' : `Joining room ${code}…`}</p>
            <button className="btn line" onClick={() => onExit()}>Cancel</button></div>
        </section>
      </div>
    );
  }

  const send = client.current!;
  const resultGone = sheet === 'result' && (!view.result || view.phase === 'playing');
  if (resultGone) queueMicrotask(() => setSheet((s) => (s === 'result' ? null : s)));
  const offlineBanner = status === 'reconnecting' || quality.q === 'offline'
    ? <div className="status-banner">{navigator.onLine ? 'Connection lost. Reconnecting… your seat is held.' : 'No internet. Your seat is held; you will rejoin automatically.'}</div> : null;
  const sheets = (
    <>
      <div className={`scrim${sheet && !resultGone ? ' on' : ''}`} onClick={() => setSheet(null)} />
      <ResultSheet open={sheet === 'result'} view={view} port={port} onScores={() => setSheet('scores')} onClose={() => setSheet(null)} />
      <ScoresSheet open={sheet === 'scores'} view={view} onClose={() => setSheet(null)} onRules={() => setSheet('rules')} />
      <RulesSheet open={sheet === 'rules'} view={view} onClose={() => setSheet(null)} />
      <AdminSheet open={sheet === 'admin'} view={view} client={send} onClose={() => setSheet(null)} />
      <LeaveSheet open={sheet === 'leave'} view={view} client={send} onExit={onExit} onClose={() => setSheet(null)} />
    </>
  );

  if (view.phase === 'lobby') return <div className="g-leastcount"><Lobby view={view} code={code} client={send} toast={toast} onExit={onExit} onSheet={setSheet} onSettings={onSettings} onTraining={onTraining} />{sheets}{offlineBanner}</div>;
  if (view.phase === 'ended' && sheet !== 'result' && sheet !== 'scores') return <div className="g-leastcount"><Final view={view} onExit={onExit} onSheet={setSheet} />{sheets}{offlineBanner}</div>;

  return (
    <div className="g-leastcount">
      <LandscapeTable view={view} port={port} errN={errN} code={code} quality={quality.q} dealing={fx.dealing} landed={fx.landed} banner={fx.banner} onSheet={setSheet} onSettings={onSettings} />
      {offlineBanner}
      {sheets}
    </div>
  );
}

/* ================= WAITING ROOM ================= */

function Lobby({ view, code, client, toast, onExit, onSheet, onSettings, onTraining }: { view: LcView; code: string; client: RoomClient; toast: ToastFn; onExit: (m?: string) => void; onSheet: (s: Sheet) => void; onSettings: () => void; onTraining?: () => void }) {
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
      {onTraining && (
        <button className="lc-train-card" onClick={() => { play('tap'); onTraining(); }}>
          <svg viewBox="0 0 24 24"><path d="M2 9l10-5 10 5-10 5z" /><path d="M6 11v5c2 2 10 2 12 0v-5" /></svg>
          <span><b>New to Least Count?</b><span>Learn it in 2 minutes with a guided practice game</span></span>
        </button>
      )}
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
              <span className="lav" style={{ background: colorOf(i) }}><Face p={s} /></span>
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

export function ResultSheet({ open, view, port, onScores, onClose }: { open: boolean; view: LcView; port: LcPort; onScores: () => void; onClose: () => void }) {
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
          ? `${callerName} had the lowest count (${r.callerPoints}) and ${r.caller === you ? 'score' : 'scores'} 0`
          : r.reason === 'tie'
            ? `${callerName} tied on ${r.callerPoints}. A tie is not UNDER: +${view.rules.wrongPenalty}`
            : `${rows.filter((h) => h.lowest).map((h) => (h.seat === you ? 'you' : view.players[h.seat]?.name)).join(' & ')} had less (${r.lowestPoints}). ${callerName} ${r.caller === you ? 'get' : 'gets'} +${view.rules.wrongPenalty}`}</span>
        {!r.success && <em className="pen num">+{view.rules.wrongPenalty}</em>}
      </div>
      {r.jokerCard && r.jokerRank && (
        <div className="lc-res-joker"><LcCard code={r.jokerCard} size="xs" /><span>Joker this round: every <b>{rankWord(r.jokerRank, 1)}</b> counted 0</span></div>
      )}
      <div className="sheet-body">
        <div className="lc-res-table" role="table">
          <span className="hd">PLAYER</span><span className="hd">CARDS IN HAND</span><span className="hd" style={{ justifyContent: 'center' }}>COUNT</span><span className="hd" style={{ justifyContent: 'flex-end' }}>SCORE</span>
          {rows.map((h) => {
            const p = view.players[h.seat];
            const cls = h.lowest ? ' lowest' : '';
            return (
              <div key={h.seat} style={{ display: 'contents' }} role="row">
                <span className={`nm${cls}`}><span className="lav" style={{ background: colorOf(h.seat), width: 26, height: 26, fontSize: 10 }}><Face p={p} /></span>
                  <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}><i>{h.seat === you ? 'You' : p?.name}</i>
                    <span style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>{h.seat === r.caller && <em className="lc-chip call">UNDER</em>}{h.lowest && <em className="lc-chip low">LOWEST</em>}{r.out.includes(h.seat) && <em className="lc-chip out">OUT</em>}</span></span></span>
                <span className={`cards${cls}`}>{sortHand(h.cards, r.jokerRank).map((c) => <LcCard key={c} code={c} size="xs" wild={!!r.jokerRank && rankOf(c) === r.jokerRank} />)}{!h.cards.length && <span className="fine">no cards</span>}</span>
                <span className={`pt num${cls}`}>{h.points}</span>
                <span className={`scr${cls}${h.score === 0 ? ' zero' : h.seat === r.caller && !r.success ? ' pen' : ''}`}><b className="num">+{h.score}</b><small className="num">= {p?.total}</small></span>
              </div>
            );
          })}
        </div>
        <div className={`verify${verify ? ' on' : ''}`}>
          {verify === 'ok' ? <><span className="ok">Fair deal ✓</span> The deck dealt this round matches the fingerprint shown at the deal.<code>#{r.commit.slice(0, 16)}…</code></>
            : verify === 'bad' ? <span>The fingerprint did not match.</span> : null}
        </div>
        <div className="res-btns">
          <button className="btn line" onClick={onScores}><Icon name="ledger" />Scoreboard</button>
          {ended
            ? <button className="btn gold" onClick={onClose}>Final standings</button>
            : view.isAdmin
              ? <button className="btn gold" disabled={!view.options.start} onClick={() => { port.start(); buzz(HAP.click); }}>Next round</button>
              : <button className="btn line" onClick={onClose}>Close</button>}
        </div>
        {r.commit && <button className="lc-verify-btn" onClick={async () => { const ok = await verifyCommitment(r.commit, r.deck, r.salt); setVerify(ok ? 'ok' : 'bad'); play(ok ? 'chime' : 'error'); }}>Check this deal was fair</button>}
      </div>
    </div>
  );
}

/* ================= SCOREBOARD ================= */

export function ScoresSheet({ open, view, onClose, onRules }: { open: boolean; view: LcView; onClose: () => void; onRules: () => void }) {
  const ps = view.players;
  return (
    <div className={`sheet${open ? ' on' : ''}`} role="dialog" aria-label="Scoreboard">
      <div className="grab" />
      <h3>Scoreboard <span className="fine">Limit {view.limit} · out at {view.limit} or more</span></h3>
      <div className="sheet-body">
        <div className="lc-board" style={{ gridTemplateColumns: `44px repeat(${ps.length}, 1fr)` }}>
          <span className="hd">#</span>
          {ps.map((p, i) => <span key={i} className={`hd${p.out || p.left ? ' dim' : ''}`} title={p.name}><i className="lav" style={{ background: colorOf(i) }}><Face p={p} /></i></span>)}
          {view.history.map((h) => (
            <Row key={h.round} label={`R${h.round}`} cells={h.scores.map((s, i) => ({ v: s === null ? '·' : `${s}`, cls: s === null ? 'na' : i === h.caller ? (h.success ? 'call ok' : 'call bad') : s === 0 ? 'zero' : '' }))} />
          ))}
          <span className="ft">Total</span>
          {ps.map((p, i) => <span key={i} className={`ft num${p.out ? ' out' : ''}`}>{p.total}</span>)}
        </div>
        <p className="note" style={{ marginTop: 12 }}>Gold = called UNDER and won the round · red = wrong UNDER (+{view.rules.wrongPenalty}) · cream = 0 points that round.</p>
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
    const t = setTimeout(() => burst(centerOf(document.querySelector('.lc-trophy')), ['#F4B63F', '#FFF3D6', '#E9D5A1', '#C8963E', '#6FA7E8'], 40), 400);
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
            <span className="lav" style={{ background: colorOf(i) }}><Face p={p} /></span>
            <span className="who"><b>{i === view.you ? `${p.name} (you)` : p.name}</b>
              <span className="badges">{winners.includes(i) && <span className="badge deal">Winner</span>}{p.out && <span className="badge">Out in round {p.outRound}</span>}{p.left && <span className="badge">Left</span>}</span></span>
            <span className="lc-final-total num">{p.total}</span>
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

export function RulesSheet({ open, view, onClose }: { open: boolean; view: LcView; onClose: () => void }) {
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
        <LookButton onClick={() => { onClose(); openLooks(); }} />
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
