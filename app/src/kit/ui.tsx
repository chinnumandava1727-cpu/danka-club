// Table pieces shared by Rummy and Poker: a player's seat, panels, voice and reaction buttons, invite card, waiting room.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { SERVER, type Emote, type Quality, type RoomClient, type Status, type VoiceSeat } from '../lib/net';
import { play } from '../lib/sound';
import { buzz } from '../lib/haptics';
import { Icon } from '../screens/Icon';
import type { ToastFn } from '../App';
import { Avatar } from './avatar';
import { Meter } from '../screens/Stage';
import { HAPK, snd } from './sound';
import type { Talk } from './useRoom';
import type { VoiceState } from './voice';

export const fmt = (n: number): string => (Math.abs(n) >= 100000 ? `${(n / 1000).toFixed(0)}K` : n.toLocaleString('en-IN'));

/* ---------- icons ---------- */
const P: Record<string, ReactNode> = {
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  micoff: <><path d="M9 9v2a3 3 0 0 0 5 2.200M15 10V6a3 3 0 0 0-5.800-1M5 11a7 7 0 0 0 11 5.700M19 11a7 7 0 0 1-.6 2.800M12 18v3M4 4l16 16" /></>,
  spk: <><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" /><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" /></>,
  spkoff: <><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5" /></>,
  smile: <><circle cx="12" cy="12" r="9" /><path d="M8.500 14.500a4.500 4.500 0 0 0 7 0M9 9.500v.01M15 9.500v.01" /></>,
  trophy: <><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3.500 4M17 6h3a3 3 0 0 1-3.500 4M12 14v3M8 20h8M9.500 20c0-2 1-3 2.500-3s2.500 1 2.500 3" /></>,
  book: <><path d="M4 5.500C7 4 10 4.500 12 6c2-1.500 5-2 8-.5V19c-3-1.500-6-1-8 .5-2-1.500-5-2-8-.5zM12 6v13.500" /></>,
};
export function KIcon({ n }: { n: keyof typeof P | string }) { return P[n] ? <svg viewBox="0 0 24 24" aria-hidden="true">{P[n]}</svg> : <Icon name={n as Parameters<typeof Icon>[0]['name']} />; }

/* ---------- emotes (drawn, original) ---------- */
const FACE = (mouth: ReactNode, eyes: ReactNode, fill = 'url(#kf)') => <><circle cx="24" cy="24" r="21" fill={fill} stroke="#9A5B08" strokeWidth="1.500" />{eyes}{mouth}</>;
const DOTS = <><ellipse cx="17" cy="20" rx="2.600" ry="3.600" fill="#3A1D05" /><ellipse cx="31" cy="20" rx="2.600" ry="3.600" fill="#3A1D05" /></>;
const EMO: Record<Emote, ReactNode> = {
  laugh: FACE(<><path d="M12 26h24c0 8-5 12-12 12s-12-4-12-12z" fill="#5A1410" /><path d="M14 26h20v3H14z" fill="#fff" /><path d="M18 35c3-3 9-3 12 0-3 3-9 3-12 0z" fill="#E8505B" /></>, <><path d="M12 20l7-3-1 6M36 20l-7-3 1 6" stroke="#3A1D05" strokeWidth="2.600" fill="none" strokeLinecap="round" /><path d="M9 25c-4 3-3 7 0 7s3-4 0-7zM39 25c4 3 3 7 0 7s-3-4 0-7z" fill="#4DA3FF" /></>),
  wow: FACE(<ellipse cx="24" cy="33" rx="5" ry="6.500" fill="#5A1410" />, <><circle cx="16.500" cy="19" r="5" fill="#fff" /><circle cx="31.500" cy="19" r="5" fill="#fff" /><circle cx="16.500" cy="19" r="2.200" fill="#3A1D05" /><circle cx="31.500" cy="19" r="2.200" fill="#3A1D05" /><path d="M11 11c2-3 6-3 8-1M37 11c-2-3-6-3-8-1" stroke="#3A1D05" strokeWidth="2" fill="none" strokeLinecap="round" /></>),
  angry: FACE(<path d="M16 35c4-5 12-5 16 0" stroke="#3A0B05" strokeWidth="3" fill="none" strokeLinecap="round" />, <><path d="M11 15l9 4M37 15l-9 4" stroke="#3A0B05" strokeWidth="3" strokeLinecap="round" /><circle cx="17" cy="22" r="2.700" fill="#3A0B05" /><circle cx="31" cy="22" r="2.700" fill="#3A0B05" /></>, 'url(#ka)'),
  cry: FACE(<path d="M16 35c4-5 12-5 16 0" stroke="#3A1D05" strokeWidth="2.800" fill="none" strokeLinecap="round" />, <>{DOTS}<path d="M13 24h7v15c-3 3-7 1-7-2zM28 24h7v13c0 3-4 5-7 2z" fill="#4DA3FF" opacity=".9" /></>),
  cool: FACE(<path d="M16 31c4 4 11 4 15-1" stroke="#3A1D05" strokeWidth="2.800" fill="none" strokeLinecap="round" />, <path d="M7 16h34v3c0 6-3 9-8 9-4 0-7-3-7.500-7h-3C22 25 19 28 15 28c-5 0-8-3-8-9z" fill="#15161C" />),
  clap: <g stroke="#9A5B08" strokeWidth="1.500" strokeLinejoin="round"><path d="M13 27L7 17c-1-2 2-4 3.500-2l6 8-5-11c-1-2.500 2-4 3.500-1.500l6 11-3-10c-1-2.500 2.500-3.500 3.500-1l4.500 12c1-4 5-4 5-1l-2 13c-1 7-12 9-17 2z" fill="url(#kf)" /><path d="M36 9l3-5M41 14l5-2M31 7V2" stroke="#F4B63F" strokeWidth="2.600" strokeLinecap="round" /></g>,
  fire: <><path d="M24 3c2 9 13 13 13 26 0 9-6 16-13 16S11 38 11 29c0-6 4-9 5-14 3 2 4 5 4 8 4-5 5-12 4-20z" fill="url(#kr)" /><path d="M24 24c1 5 6 7 6 13 0 5-3 8-6 8s-6-3-6-8c0-5 5-7 6-13z" fill="#FFE27A" /></>,
  gg: <><rect x="3" y="11" width="42" height="26" rx="8" fill="url(#kp)" stroke="#F0C869" strokeWidth="2" /><text x="24" y="31" textAnchor="middle" fontSize="19" fontWeight="800" fill="#FFE9B0" fontFamily="Outfit Variable, system-ui">GG</text></>,
};
export const Emo = ({ k, size }: { k: Emote; size: number }) => <svg className="k-emo" width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">{EMO[k]}</svg>;
export const EmoDefs = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true"><defs>
    <radialGradient id="kf" cx=".35" cy=".28"><stop offset="0" stopColor="#FFF09A" /><stop offset="1" stopColor="#F5A81C" /></radialGradient>
    <radialGradient id="ka" cx=".35" cy=".28"><stop offset="0" stopColor="#FF9A6B" /><stop offset="1" stopColor="#D92C2C" /></radialGradient>
    <linearGradient id="kr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FF4B2B" /><stop offset="1" stopColor="#FFB02E" /></linearGradient>
    <linearGradient id="kp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6E2FC2" /><stop offset="1" stopColor="#3A1370" /></linearGradient>
  </defs></svg>
);
const EMOTE_KEYS: Emote[] = ['laugh', 'wow', 'cool', 'clap', 'angry', 'cry', 'fire', 'gg'];
const SAY = ['Good game!', 'Hurry up!', 'Nice one!', 'Next round is mine', 'Oh no!', 'Watch this'];

/* ---------- a seat ---------- */

/** Turn clock drawn by the browser itself (no work per frame): the ring starts part-way if the turn already began. */
export function Ring({ endsAt, total, now, size }: { endsAt: number; total: number; now: () => number; size: number }) {
  const left = Math.max(0, Math.min(total, endsAt - now()));
  const st = { '--k-ms': `${total}ms`, '--k-at': `${left - total}ms` } as CSSProperties;
  return <svg key={endsAt} className="k-ring" style={{ ...st, width: size, height: size }} viewBox="0 0 64 64" aria-hidden="true"><circle className="t" cx="32" cy="32" r="29" /><circle className="f" cx="32" cy="32" r="29" pathLength="100" /></svg>;
}

export interface SeatProps {
  seat: number; name: string; avatar: number; size?: number; style?: CSSProperties; me?: boolean; turn?: boolean; ring?: { endsAt: number; total: number; now: () => number } | null;
  line?: ReactNode; faded?: boolean; offline?: boolean; bot?: boolean; tag?: ReactNode; badge?: ReactNode; talk?: Talk; voice?: { mic: boolean; talking: boolean } | null; children?: ReactNode; side?: 'left' | 'right' | 'top' | 'bottom'; win?: boolean; /** Score bar under the name, 0–1. */ meter?: number;
}
export function Seat(p: SeatProps) {
  const size = p.size ?? 56;
  return (
    <div className={`k-seat${p.turn ? ' turn' : ''}${p.faded ? ' faded' : ''}${p.me ? ' own' : ''}${p.win ? ' win' : ''} ${p.side ?? 'top'}`} data-seat={p.seat} style={p.style}>
      <div className={`k-face${p.voice?.talking ? ' talking' : ''}`} style={{ width: size, height: size }}>
        {p.voice?.talking && <><i className="k-wave" /><i className="k-wave b" /></>}
        <span className="k-frame" data-fx="av"><Avatar n={p.avatar} size={size} /></span>
        {p.turn && p.ring && <Ring {...p.ring} size={size + 12} />}
        {p.voice?.mic && <span className="k-micdot" aria-label="Mic on"><KIcon n="mic" /></span>}
        {p.offline && <span className="k-off">Offline</span>}
        {p.badge}
      </div>
      <div className="k-plate"><b>{p.name}</b>{p.line !== undefined && <span className="num">{p.line}</span>}{p.meter !== undefined && <Meter v={p.meter} />}</div>
      {p.tag && <div className="k-tag">{p.tag}</div>}
      {p.talk && <div key={p.talk.id} className={`k-say${p.talk.text ? ' text' : ''}`}>{p.talk.text ?? <Emo k={p.talk.kind!} size={52} />}</div>}
      {p.children}
    </div>
  );
}
export const voiceOf = (v: VoiceState | null | undefined, key: number): { mic: boolean; talking: boolean } | null => {
  if (!v) return null;
  const s = v.seats.find((x: VoiceSeat) => x.key === key);
  return s?.mic ? { mic: true, talking: v.talking.includes(key) } : null;
};

/* ---------- corner buttons ---------- */

export function Btn({ icon, label, on, onClick, badge }: { icon: string; label: string; on?: boolean; onClick: () => void; badge?: boolean }) {
  return <button className={`k-ibtn${on ? ' on' : ''}`} aria-label={label} onClick={() => { play('tap'); buzz(HAPK.tap); onClick(); }}><KIcon n={icon} />{badge && <i className="k-dot" />}</button>;
}
export function VoiceButtons({ v, mic, speaker }: { v: VoiceState; mic: () => void; speaker: () => void }) {
  return (<>
    <button className={`k-ibtn mic${v.mic ? ' live' : ''}`} aria-pressed={v.mic} aria-label={v.mic ? 'Turn my mic off' : 'Turn my mic on and talk'} disabled={v.busy} onClick={() => { buzz(HAPK.tap); mic(); }}><KIcon n={v.mic ? 'mic' : 'micoff'} /></button>
    <button className={`k-ibtn${v.listen ? '' : ' muted'}`} aria-pressed={v.listen} aria-label={v.listen ? 'Mute everyone' : 'Hear everyone'} onClick={() => { buzz(HAPK.tap); speaker(); }}><KIcon n={v.listen ? 'spk' : 'spkoff'} />{v.listen && v.seats.some((s) => s.mic) && <i className="k-dot live" />}</button>
  </>);
}
export function Signal({ q }: { q: Quality }) { return <span className={`k-signal ${q}`} role="img" aria-label={q === 'offline' ? 'Offline' : `Connection ${q}`}><i /><i /><i /></span>; }

export function EmoteTray({ open, onClose, emote, chat }: { open: boolean; onClose: () => void; emote: (k: Emote) => void; chat: (t: string) => void }) {
  if (!open) return null;
  return (
    <div className="k-tray" role="dialog" aria-label="Reactions">
      <div className="k-emos">{EMOTE_KEYS.map((k) => <button key={k} aria-label={k} onClick={() => { emote(k); onClose(); buzz(HAPK.tap); }}><Emo k={k} size={38} /></button>)}</div>
      <div className="k-lines">{SAY.map((t) => <button key={t} onClick={() => { chat(t); onClose(); buzz(HAPK.tap); }}>{t}</button>)}</div>
    </div>
  );
}

/* ---------- panel ---------- */

export function Panel({ open, title, onClose, children, wide, foot, className = '' }: { open: boolean; title?: ReactNode; onClose?: () => void; children: ReactNode; wide?: boolean; foot?: ReactNode; className?: string }) {
  if (!open) return null;
  return (
    <div className="k-modal" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`k-panel${wide ? ' wide' : ''} ${className}`} role="dialog" aria-label={typeof title === 'string' ? title : undefined}>
        {(title || onClose) && <header><h3>{title}</h3>{onClose && <button className="k-x" aria-label="Close" onClick={() => { play('tap'); onClose(); }}>×</button>}</header>}
        <div className="k-body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  );
}

export function NetBanner({ status, q }: { status: Status; q: Quality }) {
  if (status !== 'reconnecting' && q !== 'offline') return null;
  return <div className="k-net" role="status">{navigator.onLine ? 'Connection lost. Reconnecting… your seat is held.' : 'No internet. Your seat is held; you will rejoin automatically.'}</div>;
}

/* ---------- waiting room ---------- */

export function Invite({ code, game, toast }: { code: string; game: string; toast: ToastFn }) {
  const share = async () => {
    const text = `Join my ${game} table on DANKA CLUB! Room code: ${code}`, link = `${SERVER}/j/${code}`;
    try {
      if (navigator.share) { await navigator.share({ title: `DANKA CLUB · ${game}`, text, url: link }); return; }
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

export interface LobbySeat { key: number; name: string; avatar: number; bot: boolean; connected: boolean; isAdmin: boolean }
export function WaitingRoom(p: {
  game: string; code: string; you: number; isAdmin: boolean; players: LobbySeat[]; size: number; min: number; max: number; canStart: boolean; startLabel: string; client: RoomClient; toast: ToastFn;
  onSize: (n: number) => void; onExit: () => void; onRules: () => void; onSettings: () => void; onTraining: () => void; voice: VoiceState; mic: () => void; speaker: () => void; options: ReactNode; note: ReactNode;
}) {
  const n = p.players.length;
  const [removing, setRemoving] = useState<number | null>(null);
  return (
    <section className="screen k-lobby" id="lobby" aria-label={`${p.game} waiting room`}>
      <div className="bar">
        <button className="icon-btn" aria-label="Leave waiting room" onClick={() => { play('tap'); if (n > 1 && !p.isAdmin) p.client.send({ t: 'leave' }); else p.onExit(); }}><Icon name="back" /></button>
        <h2>{p.game}</h2>
        <span className="k-lobby-voice"><VoiceButtons v={p.voice} mic={p.mic} speaker={p.speaker} /></span>
        <button className="icon-btn" aria-label="Settings" onClick={p.onSettings}><Icon name="sliders" /></button>
      </div>
      <Invite code={p.code} game={p.game} toast={p.toast} />
      {p.options}
      <div className="lobby-status"><span>{n < p.size ? `${p.size - n} seat${p.size - n === 1 ? '' : 's'} open` : 'Table full'}</span>
        {p.isAdmin ? <span className="stepper">
          <button aria-label="One seat fewer" disabled={p.size <= Math.max(p.min, n)} onClick={() => p.onSize(p.size - 1)}>−</button><b className="num">{p.size} seats</b>
          <button aria-label="One seat more" disabled={p.size >= p.max} onClick={() => p.onSize(p.size + 1)}>+</button></span> : <b className="num">{n}/{p.size}</b>}
      </div>
      <div className="seat-list">
        {Array.from({ length: p.size }, (_, i) => {
          const s = p.players[i];
          if (!s) return <div key={`e${i}`} className="lrow empty"><span className="k-empty">+</span>Open seat{p.isAdmin && <button className="add-bot" onClick={() => { p.client.send({ t: 'add_bot' }); play('tap'); buzz(HAPK.tap); }}><Icon name="robot" />Add computer</button>}</div>;
          const v = voiceOf(p.voice, s.key);
          return (
            <div key={s.key} className="lrow pop">
              <span className={`k-lav${v?.talking ? ' talking' : ''}`}><Avatar n={s.avatar} size={42} /></span>
              <span className="who"><b>{i === p.you ? `${s.name} (you)` : s.name}</b>
                <span className="badges">{s.isAdmin && <span className="badge deal">Host</span>}{s.bot && <span className="badge cpu">Computer</span>}{v && <span className="badge">Mic on</span>}{!s.connected && !s.bot && <span className="badge">Offline</span>}</span></span>
              {p.isAdmin && i !== p.you && (removing === i
                ? <button className="rm-bot sure" onClick={() => { p.client.send({ t: 'remove_bot', seat: i }); setRemoving(null); play('tap'); }}>Remove</button>
                : <button className="rm-bot" aria-label={`Remove ${s.name}`} onClick={() => { if (s.bot) { p.client.send({ t: 'remove_bot', seat: i }); play('tap'); } else setRemoving(i); }}>×</button>)}
            </div>
          );
        })}
      </div>
      <p className="rule-note">{p.note} <button className="k-link" onClick={p.onTraining}>Learn in 1 minute</button> · <button className="k-link" onClick={p.onRules}>Rules</button></p>
      <div className="lobby-actions" style={{ gridTemplateColumns: '1fr' }}>
        {p.isAdmin
          ? <button className="btn gold" disabled={!p.canStart} onClick={() => { p.client.send({ t: 'g_start' }); buzz(HAPK.tap); snd.shuffle(); }}>{n < p.min ? `Waiting for players (${n}/${p.min})` : p.startLabel}</button>
          : <button className="btn gold" disabled>Waiting for the host to start</button>}
      </div>
    </section>
  );
}

/** Counts down to a server time without re-rendering the table: only this number changes. */
export function Countdown({ at, now, prefix = '' }: { at: number; now: () => number; prefix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const f = () => { if (ref.current) ref.current.textContent = `${prefix}${Math.max(0, Math.ceil((at - now()) / 1000))}`; };
    f();
    const t = setInterval(f, 250);
    return () => clearInterval(t);
  }, [at, now, prefix]);
  return <span ref={ref} className="num" />;
}

/** The last seconds of your own turn: ticks, then an alarm, and the announcer once. */
export function useTurnAlarm(mine: boolean, at: number | undefined, now: () => number, onHurry: () => void): void {
  useEffect(() => {
    if (!mine || !at) return;
    const ts: number[] = [], left = at - now();
    const add = (before: number, f: () => void) => { const d = left - before; if (d > 0) ts.push(window.setTimeout(f, d)); };
    add(10_000, () => { onHurry(); buzz(HAPK.alarm); });
    for (let k = 5; k >= 1; k--) add(k * 1000, () => { play('alarm', 6 - k); buzz(HAPK.alarm); });
    return () => ts.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, at]);
}
