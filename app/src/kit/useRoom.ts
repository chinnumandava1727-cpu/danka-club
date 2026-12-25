// One live connection to a Rummy or Poker room: state, reconnects, voice, emotes, screen kept awake.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PkAction, PkEvent, PkView, RmAction, RmEvent, RmView } from '@danka/engine';
import { tokenFor, type Me } from '../lib/identity';
import { RoomClient, type Emote, type Quality, type ServerMsg, type Status } from '../lib/net';
import { play } from '../lib/sound';
import { buzz } from '../lib/haptics';
import type { ToastFn } from '../App';
import { loadAvatar } from './avatar';
import { HAPK, snd } from './sound';
import { Voice, type VoiceState } from './voice';

export interface GameTypes { rummy: { view: RmView; event: RmEvent; action: RmAction }; poker: { view: PkView; event: PkEvent; action: PkAction } }
export interface Talk { id: number; key: number; kind?: Emote; text?: string }
export interface Room<G extends keyof GameTypes> {
  view: GameTypes[G]['view'] | null;
  events: GameTypes[G]['event'][];
  tick: number;
  /** Goes up when the server refused a move (unlocks the buttons). */
  errN: number;
  status: Status;
  quality: Quality;
  voice: VoiceState;
  talk: Talk[];
  client: RoomClient | null;
  api: {
    act(a: GameTypes[G]['action']): void; start(): void; setup(o: { size?: number; mode?: string; value?: number }): void; now(): number;
    mic(): void; speaker(): void; emote(k: Emote): void; chat(text: string): void;
  };
}

export function useRoom<G extends keyof GameTypes>(game: G, me: Me, code: string, toast: ToastFn, onExit: (msg?: string) => void): Room<G> {
  type T = GameTypes[G];
  const [view, setView] = useState<T['view'] | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  const [quality, setQuality] = useState<Quality>('good');
  const [tick, setTick] = useState(0);
  const [errN, setErrN] = useState(0);
  const [talk, setTalk] = useState<Talk[]>([]);
  const client = useRef<RoomClient | null>(null);
  const events = useRef<T['event'][]>([]);
  const viewRef = useRef<T['view'] | null>(null);
  viewRef.current = view;
  const lastStart = useRef(0);
  const talkId = useRef(0);
  const voiceRef = useRef<Voice | null>(null);
  const [voice, setVoice] = useState<VoiceState>({ mic: false, listen: true, seats: [], talking: [], busy: false, trouble: false });

  useEffect(() => {
    const token = tokenFor(me);
    const v = new Voice(() => client.current, token, setVoice, toast);
    v.onMicOn = (key) => { const p = (viewRef.current?.players as { key: number; name: string }[] | undefined)?.find((x) => x.key === key); snd.mic(true); if (p) toast(`🎙 ${p.name} turned the mic on`); };
    voiceRef.current = v;
    const addTalk = (t: Omit<Talk, 'id'>) => {
      const id = ++talkId.current;
      setTalk((l) => [...l.filter((x) => x.key !== t.key), { ...t, id }]);
      setTimeout(() => setTalk((l) => l.filter((x) => x.id !== id)), t.text ? 4200 : 2600);
    };
    const onMsg = (m: ServerMsg) => {
      if (m.t === 'rm_state' || m.t === 'pk_state') {
        const mv = m.view as T['view'];
        setView(mv);
        events.current.push(...(m.events as T['event'][]));
        setTick((t) => t + 1);
        const mine = mv.players[mv.you];
        if (mine) v.setMe(mine.key);
      } else if (m.t === 'voice_roster') v.onRoster(m.seats);
      else if (m.t === 'voice') void v.onData(m.from, m.data);
      else if (m.t === 'emote') { addTalk({ key: m.from, kind: m.kind }); play('tap'); }
      else if (m.t === 'chat') { addTalk({ key: m.from, text: m.text }); play('tap'); }
      else if (m.t === 'error' && viewRef.current) { setErrN((n) => n + 1); play('error'); buzz(HAPK.error); toast(m.message); }
    };
    const c = new RoomClient(code, token, onMsg, (s, detail) => {
      setStatus(s);
      if (s === 'open') setTimeout(() => v.hello(), 50);
      if (s === 'rejected') onExit(detail?.message ?? 'Could not join that room.');
      if (s === 'replaced') onExit('This table is open on another phone or tab.');
      if (s === 'left') onExit(detail?.code === 'removed' ? 'The host removed you from the table.' : undefined);
      if (s === 'closed') onExit('The room was closed.');
    }, (q) => setQuality(q), game, loadAvatar());
    client.current = c;
    (window as unknown as { __voice?: Voice }).__voice = v;
    const wake = () => { if (document.visibilityState === 'visible') c.wake(); };
    const online = () => c.wake(), offline = () => c.offline();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => { v.stop(); c.stop(); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const get = async () => { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed */ } };
    const vis = () => { if (document.visibilityState === 'visible') get(); };
    get();
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); lock?.release().catch(() => {}); };
  }, []);

  const api = useMemo<Room<G>['api']>(() => ({
    act: (a) => client.current?.gAct(a),
    start: () => { const t = Date.now(); if (t - lastStart.current < 2500) return; lastStart.current = t; client.current?.send({ t: 'g_start' }); },
    setup: (o) => client.current?.send({ t: 'g_setup', ...o }),
    now: () => client.current?.serverNow() ?? Date.now(),
    mic: () => { const v = voiceRef.current; if (!v) return; if (!Voice.supported()) return toast('Voice chat isn’t supported in this browser'); snd.mic(!v.state.mic); void v.toggleMic(); },
    speaker: () => { voiceRef.current?.toggleListen(); play('tick'); },
    emote: (kind) => client.current?.send({ t: 'emote', kind }),
    chat: (text) => client.current?.send({ t: 'chat', text }),
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  return { view, events: events.current, tick, errN, status, quality, voice, talk, client: client.current, api };
}
