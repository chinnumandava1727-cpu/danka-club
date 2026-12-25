// RUMMY live room: connection, waiting room, table, result, scores, final standings. The server checks every move.
import { useEffect, useMemo, useRef, useState } from 'react';
import { RM_RULES, rmIsJoker, rmPoints, verifyCommitment, type RmMode, type RmView } from '@danka/engine';
import type { Me } from '../../lib/identity';
import type { RoomClient } from '../../lib/net';
import { play } from '../../lib/sound';
import type { ToastFn } from '../../App';
import { Avatar } from '../../kit/avatar';
import { Card, preloadArt } from '../../kit/cards';
import { openLooks, tableArt } from '../../lib/looks';
import { say, snd } from '../../kit/sound';
import { Countdown, EmoDefs, NetBanner, Panel, WaitingRoom, fmt } from '../../kit/ui';
import { useRoom } from '../../kit/useRoom';
import { Table, type RmSheet } from './Table';
import { useFx } from './useFx';
import '../../kit/kit.css';
import './table.css';

export const MODE_NAME: Record<RmMode, string> = { points: 'Points', pool101: 'Pool 101', pool201: 'Pool 201' };

export function RummyRoom({ me, code, toast, onExit, onSettings, onTraining }: { me: Me; code: string; toast: ToastFn; onExit: (msg?: string) => void; onSettings: () => void; onTraining: () => void }) {
  const room = useRoom('rummy', me, code, toast, onExit);
  const { view, api } = room;
  const [sheet, setSheet] = useState<RmSheet>(null);
  const [sortTick, setSortTick] = useState(0);
  const [art, setArt] = useState(false);
  useEffect(() => { void preloadArt(tableArt('rummy')).then(() => setArt(true)); const t = setTimeout(() => setArt(true), 6000); return () => clearTimeout(t); }, []);
  const fx = useFx(view, room.events, room.tick, {
    toast, onDeal: () => setSheet((s) => (s === 'result' ? null : s)), onResult: () => setSheet((s) => (s === null || s === 'discards' ? 'result' : s)), onSorted: () => setSortTick((n) => n + 1),
  });
  // the final standings come after the last deal has been celebrated and its result closed (at once if you came back to an ended table)
  const [done, setDone] = useState(false), seen = useRef<string | null>(null);
  useEffect(() => {
    const was = seen.current, ph = view?.phase ?? null;
    seen.current = ph;
    if (ph === 'lobby') { setSheet(null); setDone(false); }
    if (ph !== 'ended') { if (ph === 'playing') setDone(false); return; }
    if (was === null) { setDone(true); return; }
    const t = setTimeout(() => setDone(true), 12_000);
    return () => clearTimeout(t);
  }, [view?.phase]);
  if (!view || (!art && view.phase !== 'lobby')) return (
    <div className="g-rummy"><section className="screen" id="lobby"><div className="center-msg"><div className="spinner" /><p>{room.status === 'reconnecting' ? 'Reconnecting…' : view ? 'Setting the table…' : `Joining table ${code}…`}</p><button className="btn line" onClick={() => onExit()}>Cancel</button></div></section></div>
  );
  const client = room.client!;
  const banner = <NetBanner status={room.status} q={room.quality} />;
  if (view.phase === 'lobby') return (
    <div className="g-rummy"><EmoDefs />
      <WaitingRoom game="Rummy" code={code} you={view.you} isAdmin={view.isAdmin} players={view.players} size={view.tableSize} min={RM_RULES.minPlayers} max={RM_RULES.maxPlayers} canStart={view.options.start}
        startLabel={`Start ${MODE_NAME[view.mode]} rummy with ${view.players.length}`} client={client} toast={toast} onSize={(n) => { api.setup({ size: n }); play('tick'); }} onExit={() => onExit()} onRules={() => setSheet('rules')} onSettings={onSettings} onTraining={onTraining}
        voice={room.voice} mic={api.mic} speaker={api.speaker} options={<Options view={view} setup={api.setup} />}
        note={<>13 cards each · {view.mode === 'points' ? 'every deal is won or lost in coins' : `reach ${view.limit} points and you are out`} · coins have no cash value.</>} />
      <RulesPanel open={sheet === 'rules'} view={view} onClose={() => setSheet(null)} />{banner}
    </div>
  );
  const ended = view.phase === 'ended';
  return (
    <div className="g-rummy"><EmoDefs />
      <Table view={view} act={api.act} now={api.now} code={code} quality={room.quality} voice={room.voice} talk={room.talk} fx={fx} errN={room.errN} onSheet={setSheet} onSettings={onSettings} mic={api.mic} speaker={api.speaker} emote={api.emote} chat={api.chat} sortTick={sortTick}>
        <ResultPanel open={sheet === 'result' && !!view.result && !fx.cele} view={view} now={api.now} onNext={api.start} onClose={() => { setSheet(null); if (view.phase === 'ended') setDone(true); }} onScores={() => setSheet('scores')} />
        <ScoresPanel open={sheet === 'scores'} view={view} onClose={() => setSheet(view.phase === 'reveal' ? 'result' : null)} />
        <RulesPanel open={sheet === 'rules'} view={view} onClose={() => setSheet(null)} />
        <Discards open={sheet === 'discards'} view={view} onClose={() => setSheet(null)} />
        <HostPanel open={sheet === 'host'} view={view} client={client} onClose={() => setSheet(null)} onSettings={onSettings} />
        <LeavePanel open={sheet === 'leave'} view={view} client={client} onExit={onExit} onClose={() => setSheet(null)} />
        {ended && done && !fx.cele && !fx.banner && sheet !== 'result' && sheet !== 'scores' && <Final view={view} onExit={onExit} onAgain={api.start} onScores={() => setSheet('scores')} />}
        {banner}
      </Table>
    </div>
  );
}

function Options({ view, setup }: { view: RmView; setup: (o: { mode?: string; value?: number }) => void }) {
  const pick = (o: { mode?: string; value?: number }) => { setup(o); play('tick'); };
  return (
    <div className="k-options">
      <small>Game type</small>
      <div className="seg">{(['points', 'pool101', 'pool201'] as RmMode[]).map((m) => <button key={m} className={view.mode === m ? 'on' : ''} disabled={!view.isAdmin} onClick={() => pick({ mode: m })}>{MODE_NAME[m]}</button>)}</div>
      {view.mode === 'points'
        ? <div className="k-optrow"><span>Coins per point</span><div className="seg slim">{RM_RULES.pointValues.map((v) => <button key={v} className={view.pointValue === v ? 'on' : ''} disabled={!view.isAdmin} onClick={() => pick({ value: v })}>{v}</button>)}</div></div>
        : <p>Points add up deal after deal. The last player under {view.limit} wins the pool.</p>}
    </div>
  );
}

const OUT = { won: 'Winner', lost: '', drop: 'First drop', middle: 'Middle drop', wrong: 'Wrong show', left: 'Left' } as const;

export function ResultPanel({ open, view, now, onNext, onClose, onScores, training }: { open: boolean; view: RmView; now: () => number; onNext: () => void; onClose: () => void; onScores?: () => void; training?: boolean }) {
  const r = view.result;
  const [fair, setFair] = useState<null | boolean>(null);
  useEffect(() => setFair(null), [r?.deal]);
  if (!r) return null;
  const next = view.phase === 'reveal' && view.deadline?.kind === 'next';
  return (
    <Panel open={open} wide title={<>Deal {r.deal} <span className="rm-rj">Joker <Card id={r.turned} w={24} /></span></>} onClose={training ? undefined : onClose} className="rm-result"
      foot={training ? undefined : <>
        {r.commit && <button className="k-fair" onClick={async () => { const ok = await verifyCommitment(r.commit, r.deck, r.salt); setFair(ok); play(ok ? 'chime' : 'error'); }}>{fair === null ? 'Check the deal was fair' : fair ? 'Fair deal ✓ matches the fingerprint' : 'Fingerprint did not match'}</button>}
        {onScores && <button className="k-btn dark" onClick={onScores}>Scores</button>}
        {view.phase === 'ended' ? <button className="k-btn gold" onClick={onClose}>Final standings</button>
          : view.isAdmin ? <button className="k-btn gold" disabled={!view.options.start} onClick={onNext}>Deal now{next && <small><Countdown at={view.deadline!.at} now={now} prefix="or in " />s</small>}</button>
          : next ? <span className="k-wait">Next deal in <Countdown at={view.deadline!.at} now={now} /></span> : <span className="k-wait">Waiting for players</span>}
      </>}>
      <div className="rm-rows">
        {r.hands.map((h) => {
          const p = view.players[h.seat];
          return (
            <div key={h.seat} className={`rm-row${h.outcome === 'won' ? ' won' : ''}`}>
              <Avatar n={p.avatar} size={34} />
              <span className="who"><b>{h.seat === view.you ? 'You' : p.name}</b>{OUT[h.outcome] && <em className={h.outcome}>{OUT[h.outcome]}</em>}{r.out.includes(h.seat) && <em className="wrong">Out</em>}</span>
              <span className="cards">
                {h.groups.map((g, i) => <span key={i} className="g">{g.map((c) => <Card key={c} id={c} w={27} wild={rmIsJoker(c, r.wild)} />)}</span>)}
                {h.loose.length > 0 && <span className="g loose">{h.loose.slice().sort((a, b) => rmPoints(b, r.wild) - rmPoints(a, r.wild)).map((c) => <Card key={c} id={c} w={27} dim wild={rmIsJoker(c, r.wild)} />)}</span>}
                {!h.groups.length && !h.loose.length && <i>cards not shown</i>}
              </span>
              <span className="pt num"><b>{h.points}</b><small>points</small></span>
              <span className={`ct num${(h.coins ?? 0) > 0 ? ' up' : ''}`}><b>{h.coins !== null ? `${h.coins > 0 ? '+' : ''}${fmt(h.coins)}` : p.total}</b><small>{h.coins !== null ? 'coins' : `of ${view.limit}`}</small></span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function ScoresPanel({ open, view, onClose }: { open: boolean; view: RmView; onClose: () => void }) {
  const ps = view.players.map((p, i) => ({ p, i })).filter(({ p, i }) => !p.left || view.history.some((h) => h.points[i] != null));
  return (
    <Panel open={open} wide title={`Scores · ${MODE_NAME[view.mode]}`} onClose={onClose}>
      <div className="k-board" style={{ gridTemplateColumns: `54px repeat(${ps.length},minmax(64px,1fr))` }}>
        <span />{ps.map(({ p, i }) => <span key={i} className="h"><Avatar n={p.avatar} size={32} /><b>{i === view.you ? 'You' : p.name}</b></span>)}
        {view.history.slice().reverse().map((h) => [<span key={`d${h.deal}`} className="d">Deal {h.deal}</span>, ...ps.map(({ i }) => <span key={`${h.deal}:${i}`} className={`num${h.winner === i ? ' w' : ''}`}>{h.points[i] ?? '·'}</span>)])}
        <span className="d t">{view.mode === 'points' ? 'Coins' : 'Total'}</span>{ps.map(({ p, i }) => <span key={i} className={`num t${view.mode === 'points' ? (p.net > 0 ? ' up' : p.net < 0 ? ' down' : '') : ''}`}>{view.mode === 'points' ? `${p.net > 0 ? '+' : ''}${fmt(p.net)}` : p.total}</span>)}
      </div>
      {!view.history.length && <p className="k-fine">Scores appear after the first deal.</p>}
    </Panel>
  );
}

function Discards({ open, view, onClose }: { open: boolean; view: RmView; onClose: () => void }) {
  return <Panel open={open} title="Last discards" onClose={onClose} className="small"><div className="rm-disc">{view.openRecent.slice().reverse().map((c) => <Card key={c} id={c} w={44} wild={!!view.wild && rmIsJoker(c, view.wild)} />)}</div><p className="k-fine">Newest first. Only the top card can be picked up; a joker can’t.</p></Panel>;
}

export function RulesPanel({ open, view, onClose }: { open: boolean; view: RmView; onClose: () => void }) {
  const w = 30, G = ({ c, l }: { c: string; l: string }) => <span className="rm-ex"><span>{c.split(' ').map((x) => <Card key={x} id={x} w={w} />)}</span><small>{l}</small></span>;
  return (
    <Panel open={open} wide title="How to play Rummy" onClose={onClose}>
      <div className="k-rules">
        <p><b>Goal.</b> Put all 13 cards into sequences and sets before anyone else.</p>
        <div className="rm-exs"><G c="5h0 6h0 7h0" l="Pure sequence" /><G c="8s0 XX0 Ts0" l="Sequence with a joker" /><G c="Kh0 Ks0 Kd0" l="Set" /></div>
        <p><b>To finish</b> you need at least two sequences, one of them pure (no joker), and everything else grouped.</p>
        <p><b>Jokers.</b> The printed Joker, and every card of the rank turned up under the deck, can stand for any card.</p>
        <p><b>Your turn.</b> Draw one card (deck or open pile), then discard one. A joker on the open pile can’t be picked up.</p>
        <p><b>Points.</b> A, K, Q, J and 10 count 10, the rest their number, jokers 0. No pure sequence: all your cards count. Never more than 80.</p>
        <p><b>Drop</b> at the start of your turn: first turn {view.mode === 'pool201' ? 25 : 20}, later {view.mode === 'pool201' ? 50 : 40}. <b>Wrong show:</b> 80. Missing three turns in a row counts as a drop.</p>
        <p><b>{MODE_NAME[view.mode]}.</b> {view.mode === 'points' ? `The winner takes every loser’s points × ${view.pointValue} in coins.` : `Points add up. Reach ${view.limit} and you are out; the last player in wins.`} Coins are free and have no cash value.</p>
      </div>
    </Panel>
  );
}

function HostPanel({ open, view, client, onClose, onSettings }: { open: boolean; view: RmView; client: RoomClient; onClose: () => void; onSettings: () => void }) {
  const [sure, setSure] = useState<number | 'off' | null>(null);
  useEffect(() => setSure(null), [open]);
  const seated = view.players.filter((p) => !p.left).length;
  return (
    <Panel open={open} title="Host controls" onClose={onClose}>
      <div className="k-host">
        {view.mode === 'points' && seated < view.tableSize && view.phase !== 'ended' && <button className="k-btn dark" onClick={() => { client.send({ t: 'add_bot' }); onClose(); }}>Add a computer player</button>}
        <button className="k-btn gold" onClick={() => { onClose(); openLooks(); }}>Table &amp; cards</button>
        <button className="k-btn dark" onClick={() => { onClose(); onSettings(); }}>Sound, vibration and announcer</button>
        <div className="rm">{view.players.map((p, i) => i !== view.you && !p.left && <button key={p.key} className={`k-btn ${sure === i ? 'red' : 'dark'}`} onClick={() => { if (sure === i) { client.send({ t: 'remove_bot', seat: i }); onClose(); } else setSure(i); }}>{sure === i ? `Remove ${p.name}?` : `Remove ${p.name}`}</button>)}</div>
        {view.phase !== 'ended' && <button className={`k-btn ${sure === 'off' ? 'red' : 'dark'}`} disabled={view.callOff} onClick={() => { if (sure === 'off') { client.send({ t: 'call_off' }); onClose(); } else setSure('off'); }}>{view.callOff ? 'This is the last deal' : sure === 'off' ? 'End the game after this deal?' : 'End the game'}</button>}
        <p className="k-fine">Nobody, the host included, can see other players’ cards.</p>
      </div>
    </Panel>
  );
}

function LeavePanel({ open, view, client, onExit, onClose }: { open: boolean; view: RmView; client: RoomClient; onExit: (m?: string) => void; onClose: () => void }) {
  return (
    <Panel open={open} title="Leave the table?" onClose={onClose} className="small"
      foot={<><button className="k-btn dark" onClick={() => onExit()}>Step away</button><button className="k-btn red" onClick={() => client.send({ t: 'leave' })}>Leave for good</button></>}>
      <p><b>Step away:</b> your seat is kept; come back with the same code. Three missed turns count as a drop.</p>
      <p><b>Leave for good:</b> your seat is closed{view.phase === 'playing' && view.players[view.you]?.inDeal ? ' and this deal counts as a drop' : ''}{view.isAdmin ? '. Someone else becomes the host' : ''}.</p>
    </Panel>
  );
}

function Final({ view, onExit, onAgain, onScores }: { view: RmView; onExit: (m?: string) => void; onAgain: () => void; onScores: () => void }) {
  const winners = view.winners ?? [];
  const list = useMemo(() => view.players.map((p, i) => ({ p, i })).sort((a, b) => Number(winners.includes(b.i)) - Number(winners.includes(a.i)) || Number(a.p.left) - Number(b.p.left) || (view.mode === 'points' ? b.p.net - a.p.net : (b.p.outDeal ?? 1e9) - (a.p.outDeal ?? 1e9) || a.p.total - b.p.total)), [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = winners.includes(view.you);
  useEffect(() => { if (winners.length) { snd.celebrate(mine); if (mine) say('champion', 500); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Panel open wide title="Final standings" foot={<><button className="k-btn dark" onClick={onScores}>Scores</button><button className={`k-btn ${view.isAdmin ? 'dark' : 'gold'}`} onClick={() => onExit()}>Home</button>{view.isAdmin && <button className="k-btn gold" onClick={onAgain}>Play again</button>}</>}>
      {winners.length > 0 && <p className="k-champ">{winners.map((w) => (w === view.you ? 'You' : view.players[w].name)).join(' and ')} {mine || winners.length > 1 ? 'win' : 'wins'} the table</p>}
      <div className="k-final">{list.map(({ p, i }, k) => <div key={i} className={winners.includes(i) ? 'w' : ''}><em className="num">{k + 1}</em><Avatar n={p.avatar} size={40} /><b>{i === view.you ? `${p.name} (you)` : p.name}</b><small>{p.wins} deal{p.wins === 1 ? '' : 's'} won{p.left ? ' · left' : p.outDeal ? ` · out in deal ${p.outDeal}` : ''}</small><span className="num">{view.mode === 'points' ? `${p.net > 0 ? '+' : ''}${fmt(p.net)}` : p.total}</span></div>)}</div>
    </Panel>
  );
}
