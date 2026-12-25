// LEAST COUNT table: sideways (landscape) layout, its own look (midnight felt, black rail, gold trim; no green).
// Opponents along the top, closed deck with the number joker under it, the dropped cards and the open card in the
// middle, your cards along the bottom, your count on the left and the moves on the right. Everything sits in
// fixed zones, so nothing overlaps with 2–6 players. Training renders this same table.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { LcAction, LcView } from '@danka/engine';
import { play } from '../../lib/sound';
import { buzz } from '../../lib/haptics';
import type { Quality } from '../../lib/net';
import { Icon } from '../../screens/Icon';
import { centerOf, fly } from '../../lib/fx';
import { Meter, Spot } from '../../screens/Stage';
import { Face } from '../../kit/avatar';
import { LcCard, colorOf, faceHTML, pts, rankLabel, rankOf, rankWord, short, sortHand } from './cards';
import { LC_HAP, lcLocal, sfx } from './sfx';
import type { Banner } from './useTableFx';

/** How the table talks to a game: the live room (server) or Training (local engine). */
export interface LcPort {
  act(a: LcAction): void;
  /** Admin: start the next round. */
  start(): void;
  /** Server-synchronised clock (ms). */
  now(): number;
}

export type LcSheet = null | 'result' | 'scores' | 'admin' | 'leave' | 'rules';

export function Table({ view, port, code, quality, dealing, landed, banner, onSheet, onSettings, training = false, children, errN = 0 }: {
  errN?: number; view: LcView; port: LcPort; code?: string; quality?: Quality; dealing: boolean; landed: number; banner: Banner;
  onSheet: (s: LcSheet) => void; onSettings?: () => void; training?: boolean; children?: ReactNode;
}) {
  const [, force] = useState(0);
  useEffect(() => { if (!view.deadline) return; const t = setInterval(() => force((x) => x + 1), 500); return () => clearInterval(t); }, [view.deadline]);
  const you = view.you, n = view.players.length;
  const meP = view.players[you];
  const o = view.options;
  const myTurn = view.phase === 'playing' && view.turn === you;
  const jr = view.jokerRank ?? null;
  const hand = useMemo(() => sortHand(view.hand, jr), [view.hand, jr]);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** cards just sent to the server: lifted and faded at once so the tap feels instant; the server's state removes them */
  const [leaving, setLeaving] = useState<string[]>([]);
  // a fresh state clears the tap lock; a changed hand or a new step clears the selection
  useEffect(() => { setBusy(false); setLeaving([]); }, [view, errN]);
  useEffect(() => { setSel((s) => s.filter((c) => view.hand.includes(c))); }, [view.hand]);
  useEffect(() => { if (view.step !== 'discard') setSel([]); }, [view.step, view.turn]);
  useEffect(() => { if (!busy) return; const t = setTimeout(() => setBusy(false), 4000); return () => clearTimeout(t); }, [busy]);

  const act = (a: LcAction) => { if (busy) return; setBusy(true); port.act(a); };
  // Your own drop and pick are drawn at once (the server's answer arrives 0.1–0.4 s later and only confirms them)
  const dropNow = () => {
    if (busy || !sel.length) return;
    const to = centerOf(document.getElementById('lc-pending'));
    sel.forEach((c, k) => fly('', faceHTML(c), centerOf(document.querySelector(`#lc-hand [data-card="${c}"]`)), to, 380, { delay: k * 70, arc: 34, spin: k * 9 - 9 }));
    setTimeout(() => sfx.drop(sel.length), 280);
    buzz(LC_HAP.drop);
    lcLocal.dropAt = Date.now();
    setLeaving(sel); act({ type: 'discard', cards: sel }); setSel([]);
  };
  const pickNow = (from: 'closed' | 'open') => {
    if (busy) return;
    const open = from === 'open' && !!view.openTop;
    sfx.pick(open, 0);
    fly(open ? '' : 'fly-card back', open ? faceHTML(view.openTop!) : '', centerOf(document.getElementById(open ? 'lc-open-pile' : 'lc-deck-pile')), centerOf(document.getElementById('lc-hand')), 420, { arc: 26, s1: 1.2 })
      .then(() => { sfx.land(); buzz(LC_HAP.pick); });
    lcLocal.pickAt = Date.now();
    act({ type: 'pick', from });
  };
  const tapCard = (c: string) => {
    if (dealing || view.phase !== 'playing' || !meP?.inRound) return;
    const on = !sel.includes(c);
    sfx.select(on);
    setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : s.length && rankOf(s[0]) !== rankOf(c) ? [c] : [...s, c]));
  };
  const selRank = sel.length ? rankOf(sel[0]) : null;
  const topRank = view.openTop ? rankOf(view.openTop) : null;
  const willMatch = !!selRank && selRank === topRank && sel.length !== 3;
  const willTriple = sel.length === 3;
  const dropHint = !sel.length ? 'tap your cards'
    : willTriple ? 'three of a kind → deck'
    : willMatch ? 'matches: no pickup!'
    : `−${sel.reduce((a, c) => a + pts(c, jr), 0)} points`;

  // opponents left to right = the order play goes after you (clockwise)
  const opps = Array.from({ length: n - 1 }, (_, k) => (you + 1 + k) % n);
  const turnName = view.players[view.turn]?.name ?? '';
  const turnP = view.players[view.turn];
  const res = view.result;
  const status =
    view.phase === 'playing' ? (
      dealing ? 'Dealing 7 cards each…'
      : !meP?.inRound ? (meP?.out ? `You are out. Watching ${turnName}.` : meP?.left ? 'You left this tournament.' : `${turnName} is playing…`)
      : myTurn ? (view.step === 'pick'
        ? (view.mustClosed ? 'Three of a kind: pick from the closed deck' : 'Pick one card: closed deck or open card')
        : view.hand.length === 0 ? 'No cards left: call UNDER'
        : o.declare ? `Your turn: drop cards, or call UNDER (${view.points})` : 'Your turn: select card(s) to drop')
      : turnP && !turnP.connected && !turnP.bot ? `${turnName} is offline${view.timerOn ? ' · the timer plays for them' : ''}`
      : view.step === 'pick' ? `${turnName} is picking a card…` : `${turnName} is playing…`)
    : view.phase === 'reveal' && res ? (res.success ? `${res.caller === you ? 'You' : view.players[res.caller]?.name} called UNDER and won the round` : `Wrong UNDER: ${res.caller === you ? 'you get' : `${view.players[res.caller]?.name} gets`} +${view.rules.wrongPenalty}`)
    : '';
  const last = view.last;
  const lastText = last && view.phase === 'playing' && last.seat !== view.turn
    ? `${last.seat === you ? 'You' : view.players[last.seat]?.name} dropped ${last.cards.map(short).join(' ')}${last.from === 'none' ? ' · no pickup' : last.from === 'open' ? ' · took the open card' : last.from === 'closed' ? ' · picked from the deck' : ''}`
    : '';
  const dl = view.deadline ? Math.max(0, Math.ceil((view.deadline.at - port.now()) / 1000)) : null;
  const pickOpen = !!o.pick?.open, pickClosed = !!o.pick?.closed;
  const lowEnough = view.points <= view.rules.declareMax;

  // your hand: big cards, a gentle arc, spread to fit the space between your count and the buttons
  const nn = hand.length, mid = (nn - 1) / 2, step = nn > 1 ? Math.min(60, 380 / (nn - 1)) : 0;

  return (
    <section className="screen lc-tbl" id="table" aria-label="Least Count table">
      <div className="lc-felt stage-pic" aria-hidden="true" />
      <Spot seat={view.phase === 'playing' && !dealing ? view.turn : null} />

      <div className="lc-tl">
        <button className="lc-ibtn" aria-label={training ? 'Leave training' : 'Leave or step away'} onClick={() => { play('tap'); onSheet('leave'); }}><Icon name="home" /></button>
        {!training && <button className="lc-ibtn" aria-label="Scoreboard" onClick={() => { play('tap'); onSheet('scores'); }}><Icon name="ledger" /></button>}
        <button className="lc-ibtn" aria-label="How to play" onClick={() => { play('tap'); onSheet('rules'); }}><Icon name="file" /></button>
      </div>
      <div className="lc-tr">
        {code && <span className="lc-code">{code}</span>}
        <div className="lc-round num">ROUND {view.round} · LIMIT {view.limit}{view.timerOn && dl !== null && view.phase === 'playing' ? ` · ${dl}s` : ''}{view.callOff ? ' · LAST ROUND' : ''}</div>
        {quality && <span className={`lc-signal ${quality}`} role="img" aria-label={quality === 'offline' ? 'Offline' : `Connection ${quality}`}><i /><i /><i /></span>}
        {!training && (view.isAdmin
          ? <button className={`lc-ibtn${view.callOff ? ' on' : ''}`} aria-label="Admin controls" onClick={() => { play('tap'); onSheet('admin'); }}><Icon name="crown" /></button>
          : onSettings && <button className="lc-ibtn" aria-label="Settings" onClick={onSettings}><Icon name="sliders" /></button>)}
      </div>

      <div className={`lc-opps n${opps.length}`}>
        {opps.map((i) => {
          const s = view.players[i];
          const count = dealing ? Math.min(s.cardCount, landed) : s.cardCount;
          const turn = view.turn === i && view.phase === 'playing';
          return (
            <div key={i} className={`lc-pod${turn ? ' turn' : ''}${s.out || s.left ? ' gone' : ''}`} data-seat={i}>
              <div className="lc-pod-top">
                <div className="lc-av-wrap">
                  <svg className="lc-ring" viewBox="0 0 60 60"><circle className="bg" cx="30" cy="30" r="28" /><circle className="fg" cx="30" cy="30" r="28" /></svg><b className="lc-secs num" aria-hidden="true" />
                  <div className="lc-av" data-fx="av" style={{ background: colorOf(i) }}><Face p={s} /></div>
                  {!s.connected && !s.bot && <span className="lc-off" aria-label="offline" />}
                  {view.dealer === i && view.phase !== 'lobby' && <span className="lc-dealer">D</span>}
                </div>
                <div className="lc-fan" data-fx="minis">
                  {s.inRound && Array.from({ length: Math.min(count, 7) }, (_, c) => <i key={c} className="back" style={{ left: c * 5, transform: `rotate(${(c - 3) * 5}deg)` }} />)}
                  {s.inRound && view.phase === 'playing' && <b className="num">{s.cardCount}</b>}
                </div>
              </div>
              <div className="lc-plate">
                <span className="nm">{s.name.replace(' (CPU)', '')}{s.bot && <em>CPU</em>}</span>
                <span className="sc num">{s.total}<small> / {view.limit}</small></span>
                <Meter v={s.total / view.limit} />
              </div>
              {(s.out || s.left) && <span className="lc-tag">{s.left ? 'LEFT' : 'OUT'}</span>}
              <div className="lc-bubble" />
            </div>
          );
        })}
      </div>

      <div className="lc-center">
        <div className="lc-piles stage-flat">
          <div className="lc-pile-col">
            <small className="lc-lbl">CLOSED DECK</small>
            <button id="lc-deck-pile" className={`lc-deck${pickClosed ? ' can' : ''}`} aria-label={pickClosed ? 'Pick from the closed deck' : `Closed deck, ${view.closedCount} cards`}
              disabled={!pickClosed || busy} onClick={() => pickNow('closed')}>
              <span id="lc-wild" className={`lc-wild${view.jokerCard && !dealing ? '' : ' ghost'}`} aria-hidden="true">{view.jokerCard && !dealing && <LcCard code={view.jokerCard} size="md" />}</span>
              <i className="dk back" /><i className="dk back" /><i className="dk back" />
              <span className="lc-n num">{view.closedCount}</span>
            </button>
            <small className="lc-joker-lbl">{view.jokerRank && !dealing ? <>JOKER <b>{rankLabel(view.jokerRank)}</b> = 0</> : ' '}</small>
          </div>
          <div className="lc-pile-col">
            <small className="lc-lbl">DROPPED</small>
            <div id="lc-pending" className={`lc-drop-zone${view.pending.length ? ' has' : ''}`} aria-label="Cards just dropped">
              {view.pending.map((c, k) => <span key={c} style={{ left: 8 + k * 14, top: 6 + k * 2 }}><LcCard code={c} size="sm" wild={!!jr && rankOf(c) === jr} /></span>)}
            </div>
            <small className="lc-joker-lbl"> </small>
          </div>
          <div className="lc-pile-col">
            <small className="lc-lbl">OPEN CARD</small>
            <button id="lc-open-pile" className={`lc-open${pickOpen ? ' can' : ''}${view.mustClosed && myTurn ? ' locked' : ''}`} aria-label={view.openTop ? `Open card ${short(view.openTop)}${pickOpen ? ', tap to take it' : ''}` : 'Open pile'}
              disabled={!pickOpen || busy} onClick={() => pickNow('open')}>
              {view.openCount > 1 && <i className="under" />}
              {view.openTop && !dealing ? <LcCard code={view.openTop} size="md" wild={!!jr && rankOf(view.openTop) === jr} /> : <div className="lcc md lc-empty" />}
            </button>
            <small className="lc-joker-lbl"> </small>
          </div>
        </div>
        {(() => {
          const hurry = myTurn && view.phase === 'playing' && view.timerOn && dl !== null && dl > 0 && dl <= 5;
          return <div className={`lc-status${myTurn ? ' mine' : ''}${hurry ? ' hurry' : ''}`} role="status">{hurry ? `Hurry! ${dl}s left · ${String(status).replace(/^Your turn: /, '')}` : status}</div>;
        })()}
        <div className="lc-last">{lastText}</div>
      </div>

      <div className={`lc-mine${myTurn ? ' turn' : ''}`} data-seat={you}>
        <div className="lc-av-wrap">
          <svg className="lc-ring" viewBox="0 0 60 60"><circle className="bg" cx="30" cy="30" r="28" /><circle className="fg" cx="30" cy="30" r="28" /></svg><b className="lc-secs num" aria-hidden="true" />
          <div className="lc-av own" data-fx="av"><Face p={meP} /></div>
          {view.dealer === you && view.phase !== 'lobby' && <span className="lc-dealer">D</span>}
          <div className="lc-bubble" />
        </div>
        <div className="lc-me-name"><b>{meP?.name}</b><span className="num">{meP?.total ?? 0} / {view.limit}</span><Meter v={(meP?.total ?? 0) / view.limit} /></div>
        <div className={`lc-count${view.phase === 'playing' && meP?.inRound && lowEnough && !dealing ? ' ready' : ''}`}>
          <small>COUNT</small>
          <b className="num">{dealing || !meP?.inRound || view.phase !== 'playing' ? '–' : view.points}</b>
          <small className="hint">UNDER at {view.rules.declareMax}</small>
        </div>
      </div>

      <div id="lc-hand" className="lc-hand" aria-label="Your cards">
        {view.phase === 'playing' && meP?.inRound && hand.map((c, k) => {
          const x = (k - mid) * step, rot = (k - mid) * 2.2, y = Math.abs(k - mid) * Math.abs(k - mid) * 1.1;
          const shown = !dealing || k < landed;
          const on = sel.includes(c), going = leaving.includes(c);
          return (
            <button key={c} data-card={c} className={`lc-hc${on ? ' sel' : ''}${going ? ' going' : ''}${shown ? '' : ' hidden'}${selRank && rankOf(c) === selRank && !on ? ' same' : ''}`}
              style={{ transform: `translateX(${x}px) translateY(${going ? -46 : on ? -22 : y}px) rotate(${rot}deg)`, zIndex: k + 1 }}
              aria-pressed={on} aria-label={`${short(c)}, ${pts(c, jr)} point${pts(c, jr) === 1 ? '' : 's'}`} onClick={() => tapCard(c)}>
              {dealing ? <div className="lcc lg"><div className="bk back" /></div> : <LcCard code={c} size="lg" wild={!!jr && rankOf(c) === jr} />}
            </button>
          );
        })}
        {view.phase === 'playing' && meP && !meP.inRound && <div className="lc-out-note">{meP.out ? `Out with ${meP.total} points` : 'You left this tournament'}</div>}
      </div>

      <div className="lc-acts">
        {view.phase === 'reveal' ? (<>
          <button className="lc-btn blue" onClick={() => { play('tap'); onSheet('result'); }}>RESULTS<small>round {view.round}</small></button>
          {view.isAdmin
            ? <button className="lc-btn gold" disabled={!o.start} onClick={() => { port.start(); buzz(LC_HAP.tick); }}>NEXT ROUND<small>round {view.round + 1}</small></button>
            : <button className="lc-btn gold" disabled>WAITING<small>for the admin</small></button>}
        </>) : myTurn && view.step === 'pick' ? (<>
          <button className="lc-btn blue" disabled={!pickClosed || busy} onClick={() => pickNow('closed')}>CLOSED DECK<small className="num">{view.closedCount} cards</small></button>
          <button className="lc-btn gold" disabled={!pickOpen || busy} onClick={() => pickNow('open')}>
            OPEN CARD<small>{view.mustClosed ? 'not after 3 of a kind' : view.openTop ? `${short(view.openTop)} · ${pts(view.openTop, jr)} pt${pts(view.openTop, jr) === 1 ? '' : 's'}` : ''}</small></button>
        </>) : (<>
          <button className={`lc-btn gold lc-under${o.declare ? ' ready' : ''}`} disabled={!o.declare || busy || dealing} onClick={() => { buzz(LC_HAP.under); act({ type: 'declare' }); }}>
            UNDER<small>{o.declare ? `call with ${view.points}` : `at ${view.rules.declareMax} or less`}</small></button>
          <button className={`lc-btn red lc-drop${willMatch ? ' match' : ''}`} disabled={!o.discard || !sel.length || busy || dealing} onClick={dropNow}>
            {sel.length > 1 ? `DROP ${sel.length}` : 'DROP'}<small>{myTurn ? dropHint : view.phase === 'playing' ? 'wait for your turn' : ''}</small></button>
        </>)}
      </div>

      {banner && <div key={banner.title + banner.sub} className={`lc-banner ${banner.kind}`} role="status"><b>{banner.title}</b><span>{banner.sub}</span></div>}
      {children}
    </section>
  );
}

export { rankWord };
