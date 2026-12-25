// The Poker table: crimson felt, black leather rail, up to nine seats. Your two cards and the buttons are at the bottom.
// Gestures: flick your cards forward to fold · double-tap the felt to check. Practice uses this same table.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PkAction, PkView } from '@danka/engine';
import { Card, cardHTML } from '../../kit/cards';
import { tableArt, useLook } from '../../lib/looks';
import { HAPK, say, snd } from '../../kit/sound';
import { Btn, Countdown, EmoteTray, Seat, Signal, VoiceButtons, fmt, useTurnAlarm, voiceOf } from '../../kit/ui';
import { Spot } from '../../screens/Stage';
import { Celebration } from '../../kit/celebrate';
import type { Talk } from '../../kit/useRoom';
import type { VoiceState } from '../../kit/voice';
import type { Emote, Quality } from '../../lib/net';
import { buzz } from '../../lib/haptics';
import { centerOf, fly } from '../../lib/fx';
import { toLocal, useLandscapeFrame } from '../../lib/tableFrame';
import { Chips, DealerButton } from './chips';
import { betPt, local, moveChips, seatPt, type FxState } from './useFx';

export type PkSheet = null | 'scores' | 'rules' | 'leave' | 'host';
/** Seat x %, y px; its bet x %, y px; which side of the table. */
type Spot = [number, number, number, number, 'left' | 'top' | 'right'];
const S: Record<string, Spot> = {
  BL: [23, 288, 32, 252, 'left'], L: [7.6, 186, 19.5, 196, 'left'], TL: [17, 78, 25.5, 138, 'left'], T1: [36.5, 41, 36.5, 116, 'top'], TC: [50, 41, 62, 112, 'top'], T2: [63.5, 41, 63.5, 116, 'top'],
  TR: [83, 78, 74.5, 138, 'right'], R: [92.4, 186, 80.5, 196, 'right'], BR: [77, 288, 68, 252, 'right'],
};
const SPOTS: Record<number, string[]> = { 0: [], 1: ['TC'], 2: ['TL', 'TR'], 3: ['L', 'TC', 'R'], 4: ['L', 'T1', 'T2', 'R'], 5: ['L', 'TL', 'TC', 'TR', 'R'], 6: ['L', 'TL', 'T1', 'T2', 'TR', 'R'], 7: ['BL', 'L', 'TL', 'TC', 'TR', 'R', 'BR'], 8: ['BL', 'L', 'TL', 'T1', 'T2', 'TR', 'R', 'BR'] };
const LAST = { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', allin: 'All in', sb: 'Small blind', bb: 'Big blind' } as const;

export function Table({ view, act, start, now, code, quality, voice, talk, fx, errN, onSheet, onSettings, mic, speaker, emote, chat, training, onRaise, children }: {
  view: PkView; act: (a: PkAction) => void; start: () => void; now: () => number; code: string; quality?: Quality; voice?: VoiceState; talk?: Talk[]; fx: FxState; errN: number; onSheet: (s: PkSheet) => void; onSettings?: () => void;
  mic?: () => void; speaker?: () => void; emote?: (k: Emote) => void; chat?: (t: string) => void; training?: boolean; /** Practice: asked before the raise panel opens. */ onRaise?: () => boolean; children?: ReactNode;
}) {
  useLandscapeFrame('g-poker-frame');
  const look = useLook();
  const you = view.you, me = view.players[you], o = view.options.act, dealing = fx.holes !== null;
  const [busy, setBusy] = useState(false);
  const [raise, setRaise] = useState<number | null>(null);
  const [pre, setPre] = useState<null | { k: 'cf' } | { k: 'call'; amount: number }>(null);
  const [tray, setTray] = useState(false);
  const [folded, setFolded] = useState(false);
  const myTurn = !!o && !dealing && fx.board === null && !fx.sweep; // the new shared cards land first, so a quick second tap can't act on them unseen
  useEffect(() => { setBusy(false); setFolded(false); }, [view, errN]);
  useEffect(() => { if (errN) local.at = 0; }, [errN]);
  useEffect(() => { if (!busy) return; const t = setTimeout(() => setBusy(false), 5000); return () => clearTimeout(t); }, [busy]);
  useEffect(() => { if (!o) setRaise(null); }, [!o]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPre(null), [view.hand]);
  useTurnAlarm(myTurn && view.deadline?.kind === 'turn', view.deadline?.at, now, () => { snd.turn(); say('hurry'); });

  const foldAnim = (from?: { x: number; y: number } | null) => { const a = from ?? centerOf(document.getElementById('pk-hole')); for (let k = 0; k < 2; k++) void fly('', cardHTML(null, 58), a && { x: a.x + (k ? 14 : -14), y: a.y }, centerOf(document.getElementById('pk-pot')), 360, { delay: k * 40, arc: 30, spin: 210 + k * 70, s1: 0.45 }); };
  const send = (a: PkAction, from?: { x: number; y: number } | null) => {
    if (busy || !o) return;
    local.at = Date.now();
    const put = a.type === 'call' ? o.toCall : a.type === 'raise' ? a.to - (me?.bet ?? 0) : a.type === 'allin' ? Math.min(me?.chips ?? 0, o.maxTo - (me?.bet ?? 0)) : 0;
    if (a.type === 'fold') { snd.fold(0, 1); buzz(HAPK.slap); setFolded(true); foldAnim(from); }
    if (a.type === 'check') { snd.knock(); buzz(HAPK.knock); }
    if (put) { const all = put >= (me?.chips ?? 0); if (all) snd.allin(); else snd.chips(230); buzz(all ? HAPK.allin : HAPK.chips); void moveChips(seatPt(you), betPt(you), put, { n: all ? 5 : 2, ms: 290 }); }
    actedAt.current = Date.now(); setRaise(null); setBusy(true); act(a);
  };
  // a double tap on a button must not also press the one that takes its place
  const actedAt = useRef(0), early = (f: () => void) => () => { if (Date.now() - actedAt.current > 500) { play1(); f(); } };
  // a choice made before my turn is played as soon as the turn comes (a call only if the price hasn't changed)
  useEffect(() => {
    if (!myTurn || !pre || !o) return;
    const p = pre;
    setPre(null);
    const t = setTimeout(() => { if (p.k === 'cf') send({ type: o.canCheck ? 'check' : 'fold' }); else if (o.canCheck) send({ type: 'check' }); else if (o.toCall <= p.amount) send({ type: 'call' }); }, 450);
    return () => clearTimeout(t);
  }, [myTurn]); // eslint-disable-line react-hooks/exhaustive-deps

  /* flick the cards forward to fold */
  const grab = useRef<{ id: number; x: number; y: number; t: number; el: HTMLElement } | null>(null);
  const cardsDown = (e: React.PointerEvent) => { if (!myTurn || busy) return; const p = toLocal(e.clientX, e.clientY); grab.current = { id: e.pointerId, ...p, t: e.timeStamp, el: e.currentTarget as HTMLElement }; e.currentTarget.setPointerCapture(e.pointerId); };
  const cardsMove = (e: React.PointerEvent) => { const g = grab.current; if (!g || g.id !== e.pointerId) return; const p = toLocal(e.clientX, e.clientY); g.el.style.transition = 'none'; g.el.style.transform = `translate(${(p.x - g.x) * 0.9}px,${Math.min(14, p.y - g.y)}px) rotate(${(p.x - g.x) * 0.06}deg)`; };
  const cardsUp = (e: React.PointerEvent) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    grab.current = null;
    const p = toLocal(e.clientX, e.clientY), dy = p.y - g.y, v = dy / Math.max(1, e.timeStamp - g.t);
    g.el.style.transition = ''; g.el.style.transform = '';
    if (dy < -70 || (dy < -28 && v < -0.55)) { if (o?.canCheck) { snd.lift(false); buzz(HAPK.error); setHint('You can check for free. Double-tap the table'); } else send({ type: 'fold' }, { x: p.x, y: p.y }); }
  };
  const [hint, setHint] = useState('');
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(''), 2400); return () => clearTimeout(t); }, [hint]);
  const tap = useRef(0);
  const feltTap = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('button,.k-modal,#pk-hole,.pk-raise,.k-tray')) return; const t = e.timeStamp; if (t - tap.current < 340 && myTurn && o?.canCheck) { tap.current = 0; send({ type: 'check' }); } else tap.current = t; };

  const n = view.players.length;
  const others = Array.from({ length: n - 1 }, (_, k) => (you + 1 + k) % n).filter((i) => !view.players[i].left || view.players[i].inHand).slice(0, 8);
  const spots = SPOTS[others.length], res = view.result, over = view.phase === 'reveal' || view.phase === 'ended';
  const showBoard = fx.board ?? view.board.length, live = view.phase === 'playing' || view.phase === 'runout';
  const potNow = fx.potHold ?? (over ? 0 : fx.sweep ? view.collected - Object.values(fx.sweep).reduce((a, b) => a + b, 0) : view.collected);
  const bet = (i: number) => (fx.sweep ? fx.sweep[i] ?? 0 : fx.inAir.includes(i) ? 0 : view.players[i].bet);
  const chips = (i: number) => view.players[i].chips - (over && !fx.paid ? res?.won[i] ?? 0 : 0);
  // light up the winning five, dim the rest
  const five = useMemo(() => (over && fx.paid && res?.by === 'showdown' ? new Set(res.hands.filter((h) => res.pots[0]?.winners.includes(h.seat)).flatMap((h) => h.five)) : null), [over, fx.paid, res]);
  const ring = view.phase === 'playing' && view.deadline?.kind === 'turn' && !dealing ? { endsAt: view.deadline.at, total: view.turnMs, now } : null;
  const dealtTo = (i: number) => { if (fx.holes === null) return 2; const order = Array.from({ length: n }, (_, k) => (view.sb + k) % n).filter((s) => view.players[s].inHand), at = order.indexOf(i); return at < 0 ? 0 : Number(fx.holes > at) + Number(fx.holes > at + order.length); };
  const pot = view.pot || (me?.bet ?? 0);
  const clampTo = (x: number) => Math.max(o?.minTo ?? 0, Math.min(o?.maxTo ?? 0, Math.round(x)));
  const presets: [string, number][] = o ? [['Min', o.minTo], ['½ pot', clampTo(view.toMatch + (pot + o.toCall) / 2)], ['Pot', clampTo(view.toMatch + pot + o.toCall)], ['All in', o.maxTo]] : [];
  const minTime = view.phase === 'reveal' && view.deadline?.kind === 'next';
  const myCards = view.cards.slice(0, dealing ? dealtTo(you) : 2), out = !!me && (me.folded || folded);

  return (
    <section className="screen pk-table" id="table" aria-label="Poker table" onPointerUp={feltTap}>
      <img className="k-bg stage-pic" src={tableArt('poker', look.table)} alt="" draggable={false} />
      <Spot seat={view.phase === 'playing' && !dealing && fx.board === null ? view.turn : null} />
      <div className="k-tl">
        <Btn icon="home" label="Leave the table" onClick={() => onSheet('leave')} />
        {!training && <Btn icon="trophy" label="Standings" onClick={() => onSheet('scores')} />}
        <Btn icon="book" label="Rules and hand ranking" onClick={() => onSheet('rules')} />
      </div>
      <div className="k-tr">
        {!training && <div className="k-chiprow"><span className="k-code">{code}</span>{quality && <Signal q={quality} />}</div>}
        {!training && voice && <div className="k-btnrow"><VoiceButtons v={voice} mic={mic!} speaker={speaker!} /></div>}
        {!training && <div className="k-btnrow"><Btn icon="smile" label="Reactions" onClick={() => setTray((x) => !x)} />{view.isAdmin ? <Btn icon="crown" label="Host controls" onClick={() => onSheet('host')} /> : <Btn icon="sliders" label="Settings" onClick={() => onSettings?.()} />}</div>}
      </div>
      <EmoteTray open={tray} onClose={() => setTray(false)} emote={emote ?? (() => {})} chat={chat ?? (() => {})} />

      {others.map((i, k) => {
        const p = view.players[i], [x, y, bx, by, side] = S[spots[k]], turn = view.phase === 'playing' && view.turn === i && !dealing;
        const tag = p.left ? 'Left' : p.place && view.mode === 'knockout' && p.place > 1 ? `Out · ${p.place}` : p.sitOut ? 'Sitting out' : p.chips === 0 && !p.inHand ? 'No chips' : live && !p.inHand ? 'Next hand' : null;
        const up = p.cards && fx.reveal ? p.cards : null, has = p.inHand && !p.folded && !p.left, count = dealtTo(i);
        const lab = up ? null : p.allIn && live ? 'allin' : p.last && live && !turn ? p.last : null;
        return (
          <div key={p.key}>
            <Seat seat={i} name={p.name} avatar={p.avatar} size={52} side={side} style={{ left: `${x}%`, top: y }} turn={turn} ring={ring} offline={!p.connected && !p.bot && !p.left} faded={!!tag || (live && p.folded)} tag={tag} win={over && fx.paid && !!res?.won[i]}
              line={<><i className="k-coin" />{fmt(chips(i))}</>} talk={talk?.find((t) => t.key === p.key)} voice={voiceOf(voice, p.key)}>
              {has && <div className={`pk-cards${up ? ' up' : ''}`}>{[0, 1].map((c) => (up || c < count) && <Card key={c} id={up ? up[c] : null} w={up ? 38 : 23} glow={!!up && !!five?.has(up[c])} dim={!!up && !!five && !five.has(up[c])} />)}</div>}
              {lab && <span className={`pk-last ${lab}`}>{LAST[lab]}</span>}
              {view.dealer === i && <DealerButton />}
            </Seat>
            <div className="pk-bet" data-bet={i} style={{ left: `${bx}%`, top: by }}>{bet(i) > 0 && <><Chips amount={bet(i)} size={28} /><b className="num">{fmt(bet(i))}</b></>}</div>
          </div>
        );
      })}

      <div className="pk-mid">
        <div className="pk-info num">{view.mode === 'knockout' ? 'KNOCKOUT' : 'RING GAME'} · BLINDS {fmt(view.blinds[0])} / {fmt(view.blinds[1])}{view.nextLevelIn ? ` · UP IN ${view.nextLevelIn}` : ''}{view.callOff ? ' · LAST HAND' : ''}</div>
        <div id="pk-pot" className="pk-pot">{potNow > 0 && <><Chips amount={potNow} size={29} /><span><small>POT</small><b className="num">{fmt(potNow)}</b></span></>}</div>
        <div className="pk-board stage-flat" aria-label="Shared cards">{[0, 1, 2, 3, 4].map((k) => { const c = k < showBoard ? view.board[k] : null; return <span key={k} className="pk-slot">{c && <Card key={c} id={c} w={60} className="pk-flip" glow={!!five?.has(c)} dim={!!five && !five.has(c)} />}</span>; })}</div>
        {view.pots.length > 1 && fx.potHold === null && !fx.sweep && view.players.every((p) => !p.bet) && <div className="pk-side">{view.pots.map((p, k) => <span key={k}>{k ? `Side ${k}` : 'Main'} <b className="num">{fmt(p.amount)}</b></span>)}</div>}
      </div>

      <div className="pk-bet mine" data-bet={you}>{me && bet(you) > 0 && <><Chips amount={bet(you)} size={29} /><b className="num">{fmt(bet(you))}</b></>}</div>
      <div className="pk-me">
        {me && <Seat seat={you} me name={me.name} avatar={me.avatar} size={54} side="bottom" turn={myTurn} ring={ring} line={<><i className="k-coin" />{fmt(chips(you))}</>} faded={me.sitOut || (live && out)} tag={me.sitOut ? 'Sitting out' : me.place && me.place > 1 ? `Out · ${me.place}` : null}
          talk={talk?.find((t) => t.key === me.key)} voice={voiceOf(voice, me.key)} win={over && fx.paid && !!res?.won[you]}>{view.dealer === you && <DealerButton />}</Seat>}
      </div>
      <div id="pk-hole" className={`pk-hole${out ? ' out' : ''}${myTurn ? ' can' : ''}`} onPointerDown={cardsDown} onPointerMove={cardsMove} onPointerUp={cardsUp} onPointerCancel={cardsUp} aria-label="Your cards">
        {!(folded && live) && myCards.map((c, k) => <Card key={c} id={c} w={62} glow={!!five?.has(c)} dim={!!five && !five.has(c)} style={{ transform: `rotate(${k ? 6 : -5}deg) translateY(${k ? 2 : 0}px)` }} />)}
      </div>
      {view.handName && !out && !dealing && <div className="pk-name">{view.handName}</div>}
      {hint && <div className="k-status pk-hint" role="status">{hint}</div>}

      <div className="pk-acts">
        {myTurn && o ? (raise === null ? <>
          <button className="k-btn red" disabled={busy} onClick={() => send({ type: 'fold' })}>Fold</button>
          {o.canCheck ? <button className="k-btn blue" disabled={busy} onClick={() => send({ type: 'check' })}>Check</button>
            : <button className="k-btn blue" disabled={busy} onClick={() => send({ type: 'call' })}>{o.toCall >= (me?.chips ?? 0) ? 'All in' : 'Call'}<small className="num">{fmt(o.toCall)}</small></button>}
          {o.canRaise && <button className="k-btn gold pk-raisebtn" disabled={busy} onClick={() => { if (onRaise && !onRaise()) return; play1(); setRaise(o.minTo); }}>{view.toMatch ? 'Raise' : 'Bet'}</button>}
        </> : <>
          <button className="k-btn dark" onClick={() => setRaise(null)}>Back</button>
          <button className="k-btn gold wide pk-confirm" disabled={busy} onClick={() => send(raise >= o.maxTo && o.maxTo >= (me?.bet ?? 0) + (me?.chips ?? 0) ? { type: 'allin' } : { type: 'raise', to: raise })}>{raise >= (me?.bet ?? 0) + (me?.chips ?? 0) ? 'All in' : view.toMatch ? 'Raise to' : 'Bet'}<small className="num">{fmt(raise)}</small></button>
        </>) : view.phase === 'playing' && me?.inHand && !out && !me.allIn && !dealing && fx.board === null && !fx.sweep ? <>
          <button className={`k-btn dark pre${pre?.k === 'cf' ? ' on' : ''}`} onClick={early(() => setPre((p) => (p?.k === 'cf' ? null : { k: 'cf' })))}>Check / Fold</button>
          <button className={`k-btn dark pre${pre?.k === 'call' ? ' on' : ''}`} onClick={early(() => setPre((p) => (p?.k === 'call' ? null : { k: 'call', amount: Math.max(0, view.toMatch - me.bet) })))}>{view.toMatch > me.bet ? `Call ${fmt(view.toMatch - me.bet)}` : 'Check'}</button>
        </> : <>
          {view.options.refill && <button className="k-btn gold" onClick={() => { snd.chips(); act({ type: 'refill' }); }}>New stack<small className="num">{fmt(view.stack)} free chips</small></button>}
          {me?.sitOut && <button className="k-btn gold" onClick={() => act({ type: 'sitout', on: false })}>I’m back</button>}
          {view.options.show && fx.paid && <button className="k-btn dark" onClick={() => act({ type: 'show' })}>Show my cards</button>}
          {minTime && fx.paid && !fx.cele?.big && <button className="k-btn dark" disabled={!view.options.start} onClick={start}>{view.options.start ? 'Deal now' : 'Next hand'}<small><Countdown at={view.deadline!.at} now={now} prefix="in " />s</small></button>}
          {view.phase === 'reveal' && !view.deadline && <span className="k-status">Waiting for a second player with chips</span>}
        </>}
      </div>
      {myTurn && o && raise !== null && (
        <div className="pk-raise" role="group" aria-label="Choose the amount">
          <div className="pk-presets">{presets.map(([l, v]) => <button key={l} className={raise === v ? 'on' : ''} onClick={() => { snd.chips(0, 0, 0.5); buzz(HAPK.tap); setRaise(v); }}>{l}</button>)}</div>
          <div className="pk-slide">
            <button aria-label="Less" onClick={() => { snd.tick(); setRaise((r) => clampTo((r ?? 0) - view.blinds[1])); }}>−</button>
            <input type="range" min={0} max={1000} aria-label="Raise amount" value={o.maxTo > o.minTo ? Math.round(Math.sqrt((raise - o.minTo) / (o.maxTo - o.minTo)) * 1000) : 1000}
              onChange={(e) => { const f = (+e.target.value / 1000) ** 2, raw = o.minTo + (o.maxTo - o.minTo) * f, st = view.blinds[0], v = f >= 0.999 ? o.maxTo : clampTo(Math.round(raw / st) * st); if (v !== raise) { snd.tick(); buzz(HAPK.lift); setRaise(v); } }} />
            <button aria-label="More" onClick={() => { snd.tick(); setRaise((r) => clampTo((r ?? 0) + view.blinds[1])); }}>+</button>
          </div>
        </div>
      )}

      {fx.banner && <div className={`k-banner ${fx.banner.kind}`} role="status"><b>{fx.banner.title}</b><span>{fx.banner.sub}</span></div>}
      {fx.cele && <Celebration {...fx.cele} />}
      {children}
    </section>
  );
}
const play1 = () => { snd.tick(); buzz(HAPK.tap); };
