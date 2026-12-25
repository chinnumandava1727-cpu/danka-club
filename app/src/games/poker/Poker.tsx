// POKER live room: connection, waiting room, table, standings, final result. The server checks every move.
import { useEffect, useState } from 'react';
import { PK_RULES, type PkMode, type PkView } from '@danka/engine';
import type { Me } from '../../lib/identity';
import type { RoomClient } from '../../lib/net';
import { play } from '../../lib/sound';
import type { ToastFn } from '../../App';
import { Avatar } from '../../kit/avatar';
import { Card, preloadArt } from '../../kit/cards';
import { openLooks, tableArt } from '../../lib/looks';
import { say, snd } from '../../kit/sound';
import { EmoDefs, NetBanner, Panel, WaitingRoom, fmt } from '../../kit/ui';
import { useRoom } from '../../kit/useRoom';
import { Table, type PkSheet } from './Table';
import { useFx } from './useFx';
import '../../kit/kit.css';
import './table.css';

const NAME: Record<PkMode, string> = { ring: 'Ring game', knockout: 'Knockout' };

export function PokerRoom({ me, code, toast, onExit, onSettings, onTraining }: { me: Me; code: string; toast: ToastFn; onExit: (msg?: string) => void; onSettings: () => void; onTraining: () => void }) {
  const room = useRoom('poker', me, code, toast, onExit);
  const { view, api } = room;
  const [sheet, setSheet] = useState<PkSheet>(null);
  const [done, setDone] = useState(false);
  const [art, setArt] = useState(false);
  useEffect(() => { void preloadArt(tableArt('poker'), '/art/chips.webp').then(() => setArt(true)); const t = setTimeout(() => setArt(true), 6000); return () => clearTimeout(t); }, []);
  const fx = useFx(view, room.events, room.tick, { toast, onHand: () => setDone(false), onEnd: () => setDone(true) });
  useEffect(() => { if (view?.phase !== 'ended') return; const t = setTimeout(() => setDone(true), 8000); return () => clearTimeout(t); }, [view?.phase]);
  useEffect(() => { if (view?.phase === 'lobby') { setDone(false); setSheet(null); } }, [view?.phase]);
  if (!view || (!art && view.phase !== 'lobby')) return (
    <div className="g-poker"><section className="screen" id="lobby"><div className="center-msg"><div className="spinner" /><p>{room.status === 'reconnecting' ? 'Reconnecting…' : view ? 'Setting the table…' : `Joining table ${code}…`}</p><button className="btn line" onClick={() => onExit()}>Cancel</button></div></section></div>
  );
  const client = room.client!, banner = <NetBanner status={room.status} q={room.quality} />;
  if (view.phase === 'lobby') return (
    <div className="g-poker"><EmoDefs />
      <WaitingRoom game="Poker" code={code} you={view.you} isAdmin={view.isAdmin} players={view.players} size={view.tableSize} min={PK_RULES.minPlayers} max={PK_RULES.maxPlayers} canStart={view.options.start}
        startLabel={`Start with ${view.players.length} players`} client={client} toast={toast} onSize={(n) => { api.setup({ size: n }); play('tick'); }} onExit={() => onExit()} onRules={() => setSheet('rules')} onSettings={onSettings} onTraining={onTraining}
        voice={room.voice} mic={api.mic} speaker={api.speaker} options={<Options view={view} setup={api.setup} />}
        note={<>Texas Hold’em, no limit · chips are free and have no cash value.</>} />
      <RulesPanel open={sheet === 'rules'} onClose={() => setSheet(null)} />{banner}
    </div>
  );
  return (
    <div className="g-poker"><EmoDefs />
      <Table view={view} act={api.act} start={api.start} now={api.now} code={code} quality={room.quality} voice={room.voice} talk={room.talk} fx={fx} errN={room.errN} onSheet={setSheet} onSettings={onSettings} mic={api.mic} speaker={api.speaker} emote={api.emote} chat={api.chat}>
        <Standings open={sheet === 'scores'} view={view} onClose={() => setSheet(null)} />
        <RulesPanel open={sheet === 'rules'} onClose={() => setSheet(null)} />
        <HostPanel open={sheet === 'host'} view={view} client={client} onClose={() => setSheet(null)} onSettings={onSettings} />
        <LeavePanel open={sheet === 'leave'} view={view} client={client} act={() => { api.act({ type: 'sitout', on: true }); setSheet(null); }} onExit={onExit} onClose={() => setSheet(null)} />
        {view.phase === 'ended' && done && !fx.cele && sheet === null && <Final view={view} onExit={onExit} onAgain={api.start} />}
        {banner}
      </Table>
    </div>
  );
}

function Options({ view, setup }: { view: PkView; setup: (o: { mode?: string; value?: number }) => void }) {
  const pick = (o: { mode?: string; value?: number }) => { setup(o); play('tick'); };
  return (
    <div className="k-options">
      <small>Game type</small>
      <div className="seg">{(['ring', 'knockout'] as PkMode[]).map((m) => <button key={m} className={view.mode === m ? 'on' : ''} disabled={!view.isAdmin} onClick={() => pick({ mode: m })}>{NAME[m]}</button>)}</div>
      <div className="k-optrow"><span>Blinds</span><div className="seg slim">{PK_RULES.blinds.map(([s, b]) => <button key={b} className={view.baseBlinds[1] === b ? 'on' : ''} disabled={!view.isAdmin} onClick={() => pick({ value: b })}>{s}/{b}</button>)}</div></div>
      <p>{view.mode === 'ring' ? `Everyone starts with ${fmt(view.stack)} chips. Run out and take a free new stack.` : `Everyone starts with ${fmt(view.stack)} chips. Blinds go up every ${PK_RULES.levelHands} hands. The last player with chips wins.`}</p>
    </div>
  );
}

function rows(view: PkView) {
  return view.players.map((p, i) => ({ p, i })).filter(({ p }) => !p.left || p.hands > 0)
    .sort((a, b) => (view.mode === 'ring' ? b.p.net - a.p.net : (a.p.place ?? 0) - (b.p.place ?? 0) || b.p.chips - a.p.chips));
}
function List({ view }: { view: PkView }) {
  const list = view.mode === 'knockout' ? rows(view).sort((a, b) => (a.p.place ?? 0) - (b.p.place ?? 0) || b.p.chips - a.p.chips) : rows(view);
  return (
    <div className="k-final">{list.map(({ p, i }, k) => (
      <div key={i} className={view.winners?.includes(i) ? 'w' : ''}><em className="num">{view.mode === 'knockout' ? p.place ?? '–' : k + 1}</em><Avatar n={p.avatar} size={40} /><b>{i === view.you ? `${p.name} (you)` : p.name}</b>
        <small>{p.won} of {p.hands} hands won{p.left ? ' · left' : ''}</small><span className="num">{view.mode === 'ring' ? `${p.net > 0 ? '+' : ''}${fmt(p.net)}` : fmt(p.chips)}</span></div>
    ))}</div>
  );
}
function Standings({ open, view, onClose }: { open: boolean; view: PkView; onClose: () => void }) {
  return (
    <Panel open={open} wide title={view.mode === 'ring' ? 'Up or down so far' : 'Chips'} onClose={onClose}>
      <List view={view} />
      {view.history.length > 0 && <div className="pk-hist"><h4>Last hands</h4>{view.history.slice().reverse().map((h) => <p key={h.hand}><i className="num">#{h.hand}</i><b>{h.winners.join(', ')}</b><span>{h.name}</span><em className="num">{fmt(h.amount)}</em></p>)}</div>}
    </Panel>
  );
}

const RANKS: [string, string, string][] = [
  ['Royal flush', 'Ah Kh Qh Jh Th', 'A to 10, one suit'], ['Straight flush', '9s 8s 7s 6s 5s', 'Five in a row, one suit'], ['Four of a kind', 'Qh Qs Qd Qc 4d', 'Four of one rank'], ['Full house', 'Kh Ks Kd 8c 8h', 'Three + a pair'],
  ['Flush', 'Ad Jd 9d 6d 3d', 'Five of one suit'], ['Straight', 'Tc 9h 8s 7d 6c', 'Five in a row'], ['Three of a kind', '7h 7s 7d Kc 2h', 'Three of one rank'], ['Two pair', 'Ah As 5d 5c 9h', 'Two pairs'], ['Pair', 'Jh Js Ad 8c 3h', 'Two of one rank'], ['High card', 'Ah Qs 9d 6c 2h', 'None of these'],
];
export function RulesPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Panel open={open} wide title="Hand ranking, best first" onClose={onClose}>
      <div className="pk-ranks">{RANKS.map(([n, c, d], i) => <div key={n}><em className="num">{i + 1}</em><span className="c">{c.split(' ').map((x) => <Card key={x} id={x} w={25} />)}</span><span><b>{n}</b><small>{d}</small></span></div>)}</div>
      <div className="k-rules">
        <p><b>The hand.</b> Two cards each. Five shared cards come in three steps: three (flop), one (turn), one (river). The best five of your seven cards wins.</p>
        <p><b>Blinds.</b> The two players after the dealer button put in the small and big blind before the cards.</p>
        <p><b>Your turn.</b> Fold, check (free, if nobody bet), call, or raise. A raise is at least as big as the last one. There is no upper limit.</p>
        <p><b>All in.</b> You can always stay in with the chips you have; you win only as much as you put in from each player (side pots).</p>
        <p><b>Quick moves.</b> Flick your cards forward to fold. Double-tap the table to check.</p>
      </div>
    </Panel>
  );
}

function HostPanel({ open, view, client, onClose, onSettings }: { open: boolean; view: PkView; client: RoomClient; onClose: () => void; onSettings: () => void }) {
  const [sure, setSure] = useState<number | 'off' | null>(null);
  useEffect(() => setSure(null), [open]);
  const seated = view.players.filter((p) => !p.left).length;
  return (
    <Panel open={open} title="Host controls" onClose={onClose}>
      <div className="k-host">
        {view.mode === 'ring' && seated < view.tableSize && view.phase !== 'ended' && <button className="k-btn dark" onClick={() => { client.send({ t: 'add_bot' }); onClose(); }}>Add a computer player</button>}
        <button className="k-btn gold" onClick={() => { onClose(); openLooks(); }}>Table &amp; cards</button>
        <button className="k-btn dark" onClick={() => { onClose(); onSettings(); }}>Sound, vibration and announcer</button>
        <div className="rm">{view.players.map((p, i) => i !== view.you && !p.left && <button key={p.key} className={`k-btn ${sure === i ? 'red' : 'dark'}`} onClick={() => { if (sure === i) { client.send({ t: 'remove_bot', seat: i }); onClose(); } else setSure(i); }}>{sure === i ? `Remove ${p.name}?` : `Remove ${p.name}`}</button>)}</div>
        {view.phase !== 'ended' && <button className={`k-btn ${sure === 'off' ? 'red' : 'dark'}`} disabled={view.callOff} onClick={() => { if (sure === 'off') { client.send({ t: 'call_off' }); onClose(); } else setSure('off'); }}>{view.callOff ? 'This is the last hand' : sure === 'off' ? 'End the game after this hand?' : 'End the game'}</button>}
        <p className="k-fine">Nobody, the host included, can see other players’ cards.</p>
      </div>
    </Panel>
  );
}

function LeavePanel({ open, view, client, act, onExit, onClose }: { open: boolean; view: PkView; client: RoomClient; act: () => void; onExit: (m?: string) => void; onClose: () => void }) {
  const me = view.players[view.you];
  return (
    <Panel open={open} title="Leave the table?" onClose={onClose} className="small"
      foot={<>{me && !me.sitOut && view.phase !== 'ended' && <button className="k-btn dark" onClick={act}>Sit out</button>}<button className="k-btn dark" onClick={() => onExit()}>Step away</button><button className="k-btn red" onClick={() => client.send({ t: 'leave' })}>Leave</button></>}>
      <p><b>Sit out:</b> stay and watch, no cards until you’re back. <b>Step away:</b> your seat is kept; use the same code. <b>Leave:</b> your seat and chips are gone{view.isAdmin ? ', and someone else becomes the host' : ''}.</p>
    </Panel>
  );
}

function Final({ view, onExit, onAgain }: { view: PkView; onExit: (m?: string) => void; onAgain: () => void }) {
  const w = view.winners ?? [], mine = w.includes(view.you);
  useEffect(() => { if (w.length) { snd.celebrate(mine); if (mine) say('champion', 500); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Panel open wide title="Final standings" foot={<><button className={`k-btn ${view.isAdmin ? 'dark' : 'gold'}`} onClick={() => onExit()}>Home</button>{view.isAdmin && <button className="k-btn gold" onClick={onAgain}>Play again</button>}</>}>
      {w.length > 0 && <p className="k-champ">{w.map((x) => (x === view.you ? 'You' : view.players[x].name)).join(' and ')} {mine || w.length > 1 ? 'win' : 'wins'} the table</p>}
      <List view={view} />
    </Panel>
  );
}
