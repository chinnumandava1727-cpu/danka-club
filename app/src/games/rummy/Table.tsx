// The Rummy table: plum felt in a carved rosewood frame, seats round the rail, the deck with the wild joker under it, the
// open pile and the finish slot in the middle, your hand along the bottom. Practice uses this same table.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { rmCheckShow, type RmAction, type RmView } from '@danka/engine';
import { Card, cardHTML } from '../../kit/cards';
import { tableArt, useLook } from '../../lib/looks';
import { HAPK, snd } from '../../kit/sound';
import { Btn, EmoteTray, Panel, Seat, Signal, VoiceButtons, fmt, useTurnAlarm, voiceOf } from '../../kit/ui';
import { Spot } from '../../screens/Stage';
import { Celebration } from '../../kit/celebrate';
import type { Talk } from '../../kit/useRoom';
import type { VoiceState } from '../../kit/voice';
import type { Emote, Quality } from '../../lib/net';
import { buzz } from '../../lib/haptics';
import { centerOf, fly } from '../../lib/fx';
import { useLandscapeFrame } from '../../lib/tableFrame';
import { say } from '../../kit/sound';
import { Hand, type Zone } from './Hand';
import { CARD_W, groupUp, loadHand, reconcile, saveHand, sortBySuit, type Groups } from './hand';
import { el, local, throwCard, thump, type Banner, type Cele } from './useFx';

export type RmSheet = null | 'result' | 'scores' | 'rules' | 'leave' | 'host' | 'discards';
/** Seats in play order from your left, as % of the table's width and px from the top. */
const SPOTS: Record<number, [number, number, 'left' | 'top' | 'right'][]> = {
  0: [], 1: [[50, 36, 'top']], 2: [[25, 42, 'top'], [75, 42, 'top']], 3: [[7.2, 150, 'left'], [50, 36, 'top'], [92.8, 150, 'right']],
  4: [[7.2, 158, 'left'], [31, 38, 'top'], [69, 38, 'top'], [92.8, 158, 'right']], 5: [[7.2, 172, 'left'], [22, 44, 'top'], [50, 36, 'top'], [78, 44, 'top'], [92.8, 172, 'right']],
};
const tilt = (id: string) => ((id.charCodeAt(0) * 7 + id.charCodeAt(1) * 13 + id.charCodeAt(2) * 29) % 17) - 8;

export interface FxState { dealing: boolean; landed: number; jokerUp: boolean; openUp: boolean; air: boolean; banner: Banner; cele: Cele | null }
export function Table({ view, act, now, code, quality, voice, talk, fx, errN, onSheet, onSettings, mic, speaker, emote, chat, sortTick, training, children, onArrange, force }: {
  view: RmView; act: (a: RmAction) => void; now: () => number; code: string; quality?: Quality; voice?: VoiceState; talk?: Talk[]; fx: FxState; errN: number; onSheet: (s: RmSheet) => void; onSettings?: () => void;
  mic?: () => void; speaker?: () => void; emote?: (k: Emote) => void; chat?: (t: string) => void; sortTick: number; training?: boolean; children?: ReactNode; onArrange?: (g: Groups) => void; /** Practice: put the hand in this order. */ force?: Groups | null;
}) {
  const { W } = useLandscapeFrame('g-rummy-frame');
  const look = useLook();
  const you = view.you, me = view.players[you], o = view.options, wild = fx.jokerUp ? view.wild : null;
  const playing = view.phase === 'playing', myTurn = playing && view.turn === you && !fx.dealing;
  const [groups, setG] = useState<Groups>(() => (training ? [] : loadHand(code, view.deal)));
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** A card just discarded or shown, before the server confirms it. */
  const [gone, setGone] = useState<{ card: string; to: Zone; landed: boolean } | null>(null);
  const [over, setOver] = useState<Zone | null>(null);
  const [tray, setTray] = useState(false);
  const [ask, setAsk] = useState<{ card: string; why: string } | null>(null);
  const [askDrop, setAskDrop] = useState(false);
  const hand = view.hand, inDeal = playing && !!me?.inDeal;

  const setGroups = (g: Groups) => { setG(g); if (!training) saveHand(code, view.deal, g); onArrange?.(g); };
  const arranged = useMemo(() => reconcile(groups, hand, view.wild), [groups, hand, view.wild]);
  useEffect(() => { if (hand.length && arranged !== groups && JSON.stringify(arranged) !== JSON.stringify(groups)) setGroups(arranged); }, [arranged]); // eslint-disable-line react-hooks/exhaustive-deps
  // the deal lands in the order it was dealt, then fans out into suits
  const dealtOrder = useRef<Groups>([]);
  if (fx.dealing) dealtOrder.current = [hand.slice()];
  useEffect(() => { if (sortTick) setGroups(sortBySuit(hand, view.wild)); }, [sortTick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (force) { setGroups(force); snd.fan(); } }, [force]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = fx.dealing ? dealtOrder.current : arranged;

  useEffect(() => { setBusy(false); setGone(null); setAsk(null); setAskDrop(false); }, [view, errN]);
  useEffect(() => { if (errN) { local.draw = local.discard = local.show = local.drop = 0; } }, [errN]);
  useEffect(() => { setSel((s) => s.filter((c) => hand.includes(c))); }, [hand]);
  useEffect(() => { if (!busy) return; const t = setTimeout(() => { setBusy(false); setGone(null); }, 5000); return () => clearTimeout(t); }, [busy]);
  useTurnAlarm(myTurn && view.deadline?.kind === 'turn', view.deadline?.at, now, () => { snd.turn(); say('hurry'); });

  const send = (a: RmAction) => { setBusy(true); act(a); };
  const draw = (from: 'closed' | 'open') => {
    if (busy || !(from === 'open' ? o.drawOpen : o.drawClosed) || fx.dealing) return;
    local.draw = Date.now();
    snd.draw(from === 'open'); buzz(HAPK.draw);
    void fly('', cardHTML(from === 'open' ? view.openTop : null, 62), centerOf(el(`rm-${from}`)), centerOf(el('rm-hand')), 300, { arc: 20, s1: 1.2 }).then(() => snd.land());
    send({ type: 'draw', from });
  };
  const canDiscard = myTurn && o.discard && !busy;
  const discard = (card: string, from?: { x: number; y: number }) => {
    if (!canDiscard) return;
    const at = from ?? centerOf(document.querySelector(`#rm-hand [data-card="${card}"]`));
    if (card === view.took) { snd.aww(); act({ type: 'discard', card }); return; }
    local.discard = Date.now();
    buzz(HAPK.slap);
    setGone({ card, to: 'open', landed: false }); setSel([]);
    void throwCard(card, at, from ? 190 : 260, CARD_W, 0).then(() => setGone((g) => (g?.card === card ? { ...g, landed: true } : g)));
    send({ type: 'discard', card });
  };
  const afterCard = (card: string) => arranged.map((g) => g.filter((c) => c !== card)).filter((g) => g.length);
  const finish = (card: string, from?: { x: number; y: number }, sure = false) => {
    if (!canDiscard) return;
    const g = afterCard(card), chk = rmCheckShow(g, view.wild);
    if (!chk.ok && !sure) { buzz(HAPK.error); snd.lift(false); return setAsk({ card, why: chk.why }); }
    local.show = Date.now();
    const at = from ?? centerOf(document.querySelector(`#rm-hand [data-card="${card}"]`));
    setGone({ card, to: 'finish', landed: false }); setSel([]); setAsk(null);
    void fly('', cardHTML(card, 62), at, centerOf(el('rm-finish')), 260, { arc: 26, s0: CARD_W / 62 }).then(() => { thump('rm-finish'); setGone((x) => (x?.card === card ? { ...x, landed: true } : x)); });
    send({ type: 'show', card, groups: g });
  };
  const drop = () => {
    setAskDrop(false);
    if (busy || o.drop === null) return;
    local.drop = Date.now();
    snd.drop(); buzz(HAPK.drop);
    const at = centerOf(el('rm-hand'));
    for (let k = 0; k < 7; k++) void fly('', cardHTML(null, 50), at && { x: at.x + (k - 3) * 40, y: at.y }, centerOf(el('rm-closed')), 480, { delay: k * 32, arc: 60, spin: 200 + k * 50, s0: 1.3, s1: 0.7 });
    send({ type: 'drop' });
  };

  const readyCard = useMemo(() => (canDiscard ? hand.find((c) => c !== view.took && rmCheckShow(afterCard(c), view.wild).ok) ?? null : null), [canDiscard, arranged]); // eslint-disable-line react-hooks/exhaustive-deps
  const points = useMemo(() => (inDeal ? rmCheckShow(arranged, view.wild).points : 0), [arranged, inDeal, view.wild]);

  // people round the table, clockwise from your left; seats of players who left and weren't in this deal disappear
  const n = view.players.length;
  const others = Array.from({ length: n - 1 }, (_, k) => (you + 1 + k) % n).filter((i) => !view.players[i].left || view.players[i].dealt).slice(0, 5);
  const spots = SPOTS[others.length];
  const turnName = view.turn === you ? '' : view.players[view.turn]?.name ?? '';
  const status = !playing ? '' : fx.dealing ? 'Dealing 13 cards each…'
    : myTurn ? (view.step === 'draw' ? 'Your turn: draw from the deck or the open pile' : readyCard ? 'You can finish! Put the last card on FINISH' : 'Discard a card: flick it up, or drag it to the open pile')
    : !me?.inDeal ? (me?.outcome === 'drop' || me?.outcome === 'middle' ? `You dropped (${me.points} points). ${turnName} is playing` : me?.outcome === 'wrong' ? `Wrong show: 80 points. ${turnName} is playing` : me?.out ? `You are out. ${turnName} is playing` : 'You’ll be dealt in when this deal ends')
    : `${turnName} is ${view.step === 'draw' ? 'drawing' : 'choosing a card'}…`;
  const pile = view.openRecent.slice(-4);
  // the open pile as it looks now: my own discard at once, others' once their card has landed
  const shownPile = !fx.openUp ? [] : gone?.to === 'open' ? (gone.landed ? [...pile, gone.card].slice(-4) : pile) : fx.air ? pile.slice(0, -1) : pile;
  const hl = !busy && myTurn;
  const room = W - 104, one = sel.length === 1 ? sel[0] : null;
  const ring = playing && view.deadline?.kind === 'turn' && !fx.dealing ? { endsAt: view.deadline.at, total: view.turnMs, now } : null;

  return (
    <section className="screen rm-table" id="table" aria-label="Rummy table">
      <img className="k-bg stage-pic" src={tableArt('rummy', look.table)} alt="" draggable={false} />
      <Spot seat={playing && !fx.dealing ? view.turn : null} />
      <div className="k-tl">
        <Btn icon="home" label="Leave the table" onClick={() => onSheet('leave')} />
        {!training && <Btn icon="trophy" label="Scores" onClick={() => onSheet('scores')} />}
        <Btn icon="book" label="Rules" onClick={() => onSheet('rules')} />
      </div>
      <div className="k-tr">
        {!training && <div className="k-chiprow"><span className="k-code">{code}</span>{quality && <Signal q={quality} />}</div>}
        {!training && voice && <div className="k-btnrow"><VoiceButtons v={voice} mic={mic!} speaker={speaker!} /></div>}
        {!training && <div className="k-btnrow"><Btn icon="smile" label="Reactions" onClick={() => setTray((x) => !x)} />{view.isAdmin ? <Btn icon="crown" label="Host controls" onClick={() => onSheet('host')} /> : <Btn icon="sliders" label="Settings" onClick={() => onSettings?.()} />}</div>}
      </div>
      <EmoteTray open={tray} onClose={() => setTray(false)} emote={emote ?? (() => {})} chat={chat ?? (() => {})} />

      {others.map((i, k) => {
        const p = view.players[i], [x, y, side] = spots[k], turn = playing && view.turn === i && !fx.dealing;
        const tag = p.left ? 'Left' : p.out ? 'Out' : playing && p.outcome === 'wrong' ? 'Wrong show' : playing && (p.outcome === 'drop' || p.outcome === 'middle') ? `Dropped ${p.points}` : playing && !p.dealt ? 'Next deal' : null;
        return (
          <Seat key={p.key} seat={i} name={p.name} avatar={p.avatar} side={side} style={{ left: `${x}%`, top: y }} turn={turn} ring={ring} offline={!p.connected && !p.bot && !p.left} faded={!!tag} tag={tag} win={!!fx.cele && view.result?.winner === i}
            line={view.mode === 'points' ? <><i className="k-coin" />{fmt(p.coins)}</> : `${p.total} / ${view.limit}`} meter={view.mode === 'points' ? undefined : p.total / view.limit} talk={talk?.find((t) => t.key === p.key)} voice={voiceOf(voice, p.key)} badge={p.isDealer ? <span className="k-dealer">D</span> : undefined}>
            {p.inDeal && <div className="rm-fan" aria-hidden="true">{[0, 1, 2, 3, 4].map((c) => <Card key={c} id={null} w={18} style={{ transform: `translateX(${c * 5 - 10}px) rotate(${(c - 2) * 11}deg)` }} />)}</div>}
          </Seat>
        );
      })}

      <div className="rm-mid">
        <div className="rm-info num">{view.mode === 'points' ? `POINTS · 1 point = ${view.pointValue} coin${view.pointValue > 1 ? 's' : ''}` : `POOL ${view.limit}`} · DEAL {view.deal}{view.callOff ? ' · LAST DEAL' : ''}</div>
        <div className="rm-piles stage-flat">
          <button id="rm-closed" className={`rm-pile closed${hl && o.drawClosed ? ' can' : ''}`} aria-label={`Closed deck, ${view.closedCount} cards${o.drawClosed ? ', tap to draw' : ''}`} onClick={() => draw('closed')}>
            <span id="rm-wild" className="rm-wildcard">{fx.jokerUp && view.turned && <Card id={view.turned} w={62} />}</span>
            <Card id={null} w={62} className="d3" /><Card id={null} w={62} className="d2" /><Card id={null} w={62} className="d1" />
            <em className="num">{view.closedCount}</em>
          </button>
          <button id="rm-open" className={`rm-pile open${hl && o.drawOpen ? ' can' : ''}${over === 'open' ? ' over' : ''}`} aria-label={view.openTop ? 'Open pile' : 'Empty open pile'} onClick={() => (o.drawOpen && hl ? draw('open') : one && canDiscard ? discard(one) : onSheet('discards'))}>
            {shownPile.map((c, k) => <Card key={c} id={c} w={62} wild={!!wild && k === shownPile.length - 1 && (c[0] === 'X' || c[0] === wild)} style={{ position: 'absolute', left: 0, top: 0, transform: `rotate(${k === shownPile.length - 1 ? tilt(c) * 0.5 : tilt(c) * 1.5}deg)` }} />)}
          </button>
          <button id="rm-finish" className={`rm-pile fin${over === 'finish' ? ' over' : ''}${readyCard ? ' ready' : ''}`} aria-label="Finish slot" onClick={() => { const c = one ?? readyCard; if (c && canDiscard) finish(c); }}>
            {gone?.to === 'finish' && gone.landed ? <Card id={null} w={62} /> : <span>FINISH</span>}
          </button>
        </div>
        <div className="rm-cap"><span>{view.wild && fx.jokerUp ? <>Joker <b>{view.wild === 'T' ? '10' : view.wild}</b></> : 'Deck'}</span><span>Open pile</span><span>Show</span></div>
        <div className={`k-status${myTurn ? ' mine' : ''}`} role="status">{status}</div>
      </div>

      <div className="rm-me">
        <Seat seat={you} me name={me?.name ?? ''} avatar={me?.avatar ?? 0} size={50} side="bottom" turn={myTurn} ring={ring} line={view.mode === 'points' ? <><i className="k-coin" />{fmt(me?.coins ?? 0)}</> : `${me?.total ?? 0} / ${view.limit}`} meter={view.mode === 'points' ? undefined : (me?.total ?? 0) / view.limit}
          talk={talk?.find((t) => t.key === me?.key)} voice={me ? voiceOf(voice, me.key) : null} win={!!fx.cele?.big} badge={me?.isDealer ? <span className="k-dealer">D</span> : undefined} />
      </div>

      {inDeal && (<>
        <div className="rm-acts">
          <span className="rm-points" aria-label={`${points} points in hand`}>Points <b className="num">{fx.dealing ? '–' : points}</b></span>
          {sel.length >= 2 && <button className="k-btn violet" onClick={() => { snd.fan(); buzz(HAPK.tap); setGroups(groupUp(arranged, sel, view.wild)); setSel([]); }}>Group {sel.length}</button>}
          {sel.length < 2 && <button className="k-btn dark" disabled={fx.dealing} onClick={() => { snd.fan(); buzz(HAPK.tap); setGroups(sortBySuit(hand, view.wild)); setSel([]); }}>Sort</button>}
          {o.drop !== null && myTurn && <button className="k-btn dark" disabled={busy} onClick={() => { buzz(HAPK.tap); setAskDrop(true); }}>Drop<small>{o.drop} points</small></button>}
          {canDiscard && <button className="k-btn red" disabled={!one} onClick={() => one && discard(one)}>Discard</button>}
          {canDiscard && (one || readyCard) && <button className={`k-btn gold${readyCard ? ' glow' : ''}`} onClick={() => finish(one && !readyCard ? one : readyCard ?? one!)}>Finish</button>}
        </div>
        <Hand groups={shown} setGroups={setGroups} wild={fx.dealing ? null : view.wild} room={room} left={94} sel={sel} setSel={setSel} shown={fx.dealing ? fx.landed : 99} canDiscard={canDiscard} gone={gone?.card ?? null} fresh={view.drawn}
          onDiscard={discard} onFinish={(c, at) => finish(c, at)} onOver={setOver} />
      </>)}

      {fx.banner && <div className={`k-banner ${fx.banner.kind}`} role="status">{fx.banner.kind === 'joker' && <small>JOKER</small>}<b>{fx.banner.title}</b><span>{fx.banner.sub}</span></div>}
      {fx.cele && <Celebration {...fx.cele} />}

      <Panel open={!!ask} title="Not ready to show" onClose={() => setAsk(null)} className="small"
        foot={<><button className="k-btn dark" onClick={() => ask && finish(ask.card, undefined, true)}>Show anyway</button><button className="k-btn gold" onClick={() => setAsk(null)}>Keep playing</button></>}>
        <p>{ask?.why}. A wrong show costs you <b>80 points</b>.</p>
      </Panel>
      <Panel open={askDrop && o.drop !== null} title="Drop this deal?" onClose={() => setAskDrop(false)} className="small"
        foot={<><button className="k-btn dark" onClick={() => setAskDrop(false)}>Keep playing</button><button className="k-btn red" onClick={drop}>Drop</button></>}>
        <p>You sit out this deal and take <b>{o.drop} points</b>{view.mode === 'points' ? <> ({(o.drop ?? 0) * view.pointValue} coins)</> : null}. {o.drop === 20 || o.drop === 25 ? 'It’s your first turn, so this is the cheap drop.' : 'After your first turn a drop costs more.'}</p>
      </Panel>
      {children}
    </section>
  );
}
