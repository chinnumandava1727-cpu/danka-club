// POKER practice: one guided hand on this phone (no server), on the real table with the real rules. The deck is arranged so
// a raise, a check, a call, a flush and an all-in all happen in about a minute.
import { useEffect, useMemo, useRef, useState } from 'react';
import { GameError, pkAct, pkCreate, pkDeck, pkJoin, pkStartHand, pkViewFor, type PkAction, type PkEvent, type PkState, type PkView } from '@danka/engine';
import type { Me } from '../../lib/identity';
import type { ToastFn } from '../../App';
import { play } from '../../lib/sound';
import { buzz } from '../../lib/haptics';
import { loadAvatar } from '../../kit/avatar';
import { preloadArt } from '../../kit/cards';
import { tableArt } from '../../lib/looks';
import { Coach, type Step } from '../../kit/coach';
import { HAPK, snd } from '../../kit/sound';
import { RulesPanel } from './Poker';
import { Table, type PkSheet } from './Table';
import { local, useFx } from './useFx';
import '../../kit/kit.css';
import './table.css';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function scene(name: string): { st: PkState; events: PkEvent[] } {
  const st = pkCreate({ admin: { uid: 'me', name, avatar: loadAvatar() }, now: Date.now() });
  pkJoin(st, 'cpu:1', 'Anjali', 5, 0); pkJoin(st, 'cpu:2', 'Ravi', 0, 0);
  // dealt: Anjali (small blind), Ravi (big blind), you (dealer), twice; then burn + flop, burn + turn, burn + river
  const top = 'As 9d Ah Jc 4s Kh 2c Ad 7h 2h 3c 9c 3d Jh'.split(' ');
  const events = pkStartHand(st, 'me', [...top, ...pkDeck().filter((c) => !top.includes(c))], '', '', Date.now());
  st.deadline = null;
  return { st, events };
}

export function PokerTraining({ me, toast, onDone, onPlay }: { me: Me; toast: ToastFn; onDone: () => void; onPlay: () => void }) {
  const st = useRef<PkState | null>(null);
  const queue = useRef<PkEvent[]>([]);
  const [view, setView] = useState<PkView | null>(null);
  const [tick, setTick] = useState(0);
  const [idx, setIdx] = useState(0);
  const [shake, setShake] = useState(0);
  const [errN, setErrN] = useState(0);
  const [sheet, setSheet] = useState<PkSheet>(null);
  const refresh = (ev: PkEvent[] = []) => { if (!st.current) return; st.current.deadline = null; queue.current.push(...ev); setView(pkViewFor(st.current, 'me')); setTick((t) => t + 1); };
  const bot = async (uid: string, a: PkAction, ms: number) => { await sleep(ms); try { refresh(pkAct(st.current!, uid, a, Date.now())); } catch { /* scripted */ } };

  const steps: Step<PkAction>[] = useMemo(() => [
    { title: 'Poker in one minute', text: 'You get two cards. Five more are shared by everyone. The best five of your seven win the pot.', target: ['#pk-hole'] },
    { title: 'The blinds', text: 'Two players always put chips in first: 5 and 10. That gives everyone something to play for.', target: ['[data-bet="1"]', '[data-bet="2"]'] },
    { title: 'You’re strong: raise', text: 'Ace and King of hearts is a great start. Press RAISE, choose an amount, then confirm.', target: ['.pk-acts', '.pk-raise'], expect: (a) => a.type === 'raise', hint: 'Press Raise, then the gold button' },
    { title: 'The others answer', text: 'Anjali calls. Ravi throws his cards away: a fold.', auto: async () => { await bot('cpu:1', { type: 'call' }, 1000); await bot('cpu:2', { type: 'fold' }, 1100); await sleep(2100); } },
    { title: 'The flop', text: 'Three shared cards. Your best hand is written under your cards: a pair of Aces. One more heart makes a flush!', target: ['.pk-board', '.pk-name'] },
    { title: 'Check', text: 'Anjali checked: she bet nothing. You can do the same for free. Double-tap the table, or press CHECK.', target: ['.pk-acts'], enter: () => { void bot('cpu:1', { type: 'check' }, 150); }, expect: (a) => a.type === 'check', hint: 'Double-tap the felt or press Check' },
    { title: 'The turn', text: 'A fourth card, and Anjali bets.', auto: async () => { await bot('cpu:1', { type: 'raise', to: 40 }, 1700); await sleep(1000); } },
    { title: 'Call', text: 'Put in the same amount to stay in the hand. Press CALL.', target: ['.pk-acts'], expect: (a) => a.type === 'call', hint: 'Press Call' },
    { title: 'The river', text: 'The last card…', auto: async () => { await bot('cpu:1', { type: 'check' }, 1900); await sleep(900); } },
    { title: 'A flush! Go all in', text: 'J♥ gives you five hearts. Press BET, choose All in, and push your chips.', target: ['.pk-acts', '.pk-raise', '.pk-name'], expect: (a) => a.type === 'allin' || a.type === 'raise', hint: 'Bet → All in → confirm' },
    { title: 'Showdown', text: 'Anjali calls.', auto: async () => { await bot('cpu:1', { type: 'call' }, 1300); await sleep(6800); } },
    { title: 'Bad cards?', text: 'Fold early. On your turn, flick your cards forward and they’re gone. Tap the book any time for the hand ranking.', target: ['.k-tl'] },
    { title: 'You’re ready', text: 'Play against computer players now, or make a table and invite your friends.', final: true },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);
  const step = steps[idx], go = () => setIdx((i) => Math.min(steps.length - 1, i + 1));

  useEffect(() => { void preloadArt(tableArt('poker'), '/art/chips.webp').then(() => { const s = scene(me.name); st.current = s.st; refresh(s.events); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { step.enter?.(); if (!step.auto) return; let on = true; void step.auto().then(() => { if (on) go(); }); return () => { on = false; }; }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps
  const fx = useFx(view, queue.current, tick, { toast, onHand: () => {}, onEnd: () => {} });
  const nudge = (m: string) => { local.at = 0; toast(m); play('error'); buzz(HAPK.error); setShake((n) => n + 1); setErrN((n) => n + 1); refresh(); };
  const mayRaise = () => { if (step.expect?.({ type: 'raise', to: 0 })) return true; nudge(step.expect ? step.hint ?? 'Follow the tip' : 'Read the tip first'); return false; };
  const act = (a: PkAction) => {
    if (!step.expect) return nudge('Read the tip first');
    if (!step.expect(a)) return nudge(step.hint ?? 'Follow the tip');
    try { refresh(pkAct(st.current!, 'me', a, Date.now())); setTimeout(go, 750); } catch (e) { nudge(e instanceof GameError ? e.message : 'Try again'); }
  };
  if (!view) return <div className="g-poker"><section className="screen" id="lobby"><div className="center-msg"><div className="spinner" /><p>Setting the table…</p></div></section></div>;
  return (
    <div className="g-poker">
      <Table view={view} act={act} start={() => {}} now={Date.now} code="" fx={fx} errN={errN} training onRaise={mayRaise} onSheet={(s) => { if (s === 'leave') onDone(); else if (s === 'rules') setSheet(s); }}>
        <RulesPanel open={sheet === 'rules'} onClose={() => setSheet(null)} />
        {fx.holes === null && !fx.cele && !fx.banner && sheet === null && <Coach key={idx} step={step} idx={idx} total={steps.length} shake={shake} onNext={() => { play('tap'); buzz(HAPK.tap); go(); }} onSkip={onDone} onPlay={() => { snd.celebrate(false); onPlay(); }} />}
      </Table>
    </div>
  );
}
