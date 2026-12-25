// RUMMY practice: a one-minute guided deal on this phone (no server), on the real table with the real rules. The cards are
// arranged so every idea happens once: sequence, set, joker, draw, discard, picking from the open pile, finishing.
import { useEffect, useMemo, useRef, useState } from 'react';
import { GameError, rmAct, rmCreate, rmDeck, rmGroupKind, rmJoin, rmStartDeal, rmViewFor, type RmAction, type RmEvent, type RmState, type RmView } from '@danka/engine';
import type { Me } from '../../lib/identity';
import type { ToastFn } from '../../App';
import { play } from '../../lib/sound';
import { buzz } from '../../lib/haptics';
import { loadAvatar } from '../../kit/avatar';
import { preloadArt } from '../../kit/cards';
import { tableArt } from '../../lib/looks';
import { Coach, type Step } from '../../kit/coach';
import { HAPK, snd } from '../../kit/sound';
import type { Groups } from './hand';
import { ResultPanel, RulesPanel } from './Rummy';
import { Table, type RmSheet } from './Table';
import { useFx } from './useFx';
import '../../kit/kit.css';
import './table.css';

const sp = (s: string) => s.split(' ');
const MINE = sp('Qh0 9s0 4h0 8c0 Kc0 Js0 5h0 XX0 Qd0 Ts0 6h0 Qc0 8d0');
const LAK = sp('Ah0 3d0 5s0 7c0 9d0 Jh0 Ks0 6d0 4c0 Td1 9c1 6s1 3h1');
const RAV = sp('Kd0 7h0 5c0 5d1 Jc0 Ac0 4s1 8s1 Th1 7d1 Qs1 3c1 9h1');

function scene(name: string): { st: RmState; events: RmEvent[] } {
  const st = rmCreate({ admin: { uid: 'me', name, avatar: loadAvatar() }, now: Date.now() });
  rmJoin(st, 'cpu:1', 'Lakshmi', 1, 0); rmJoin(st, 'cpu:2', 'Ravi', 0, 0);
  const top: string[] = [];
  for (let r = 0; r < 13; r++) top.push(MINE[r], LAK[r], RAV[r]);
  top.push('2d0', 'Tc1', ...sp('3s0 8h1 Jd1'));
  const events = rmStartDeal(st, 'me', [...top, ...rmDeck().filter((c) => !top.includes(c))], '', '', Date.now());
  st.deadline = null; // no clock while you learn
  return { st, events };
}
const has = (g: Groups, cards: string) => g.some((x) => x.length === sp(cards).length && sp(cards).every((c) => x.includes(c)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function RummyTraining({ me, toast, onDone, onPlay }: { me: Me; toast: ToastFn; onDone: () => void; onPlay: () => void }) {
  const st = useRef<RmState | null>(null);
  const queue = useRef<RmEvent[]>([]);
  const arr = useRef<Groups>([]);
  const [view, setView] = useState<RmView | null>(null);
  const [tick, setTick] = useState(0);
  const [idx, setIdx] = useState(0);
  const [shake, setShake] = useState(0);
  const [errN, setErrN] = useState(0);
  const [sheet, setSheet] = useState<RmSheet>(null);
  const [sortTick, setSortTick] = useState(0);
  const [force, setForce] = useState<Groups | null>(null);

  const refresh = (ev: RmEvent[] = []) => { if (!st.current) return; st.current.deadline = null; queue.current.push(...ev); setView(rmViewFor(st.current, 'me')); setTick((t) => t + 1); };
  const bot = async (uid: string, a: RmAction, ms: number) => { await sleep(ms); try { refresh(rmAct(st.current!, uid, a, Date.now())); } catch { /* scripted */ } };

  const steps: Step<RmAction>[] = useMemo(() => [
    { title: 'Rummy in one minute', text: 'You have 13 cards. Put them all into groups before anyone else and you win. Let’s play one deal.' },
    { title: 'A pure sequence', text: '9, 10, J of the same suit, in a row, no joker. You must have at least one of these.', target: ['[data-card="9s0"]', '[data-card="Ts0"]', '[data-card="Js0"]'] },
    { title: 'Jokers', text: 'This card makes every 2 a joker this deal. Jokers, and the printed Joker, can stand for any card.', target: ['#rm-closed', '[data-card="XX0"]'] },
    { title: 'Make a set', text: 'Same rank, different suits. Tap Q♥, Q♦ and Q♣, then press GROUP.', target: ['[data-card="Qh0"]', '[data-card="Qd0"]', '[data-card="Qc0"]', '.rm-acts'], hint: 'Tap all three Queens, then Group 3', until: () => has(arr.current, 'Qh0 Qd0 Qc0') },
    { title: 'A joker completes a group', text: 'Two 8s plus the Joker make a set too. We grouped them for you.', target: ['[data-card="8c0"]', '[data-card="8d0"]', '[data-card="XX0"]'],
      enter: () => setForce([sp('4h0 5h0 6h0'), sp('9s0 Ts0 Js0'), sp('Qh0 Qd0 Qc0'), sp('8c0 8d0 XX0'), sp('Kc0')]) },
    { title: 'Draw a card', text: 'Every turn starts with one card. Tap the closed deck.', target: ['#rm-closed'], expect: (a) => a.type === 'draw' && a.from === 'closed', hint: 'Tap the closed deck' },
    { title: 'Throw one away', text: 'K♣ fits nowhere and costs 10 points. Flick it up onto the open pile.', target: ['[data-card="Kc0"]', '#rm-open'], expect: (a) => a.type === 'discard' && a.card === 'Kc0', hint: 'Flick K♣ upwards, or tap it and press Discard' },
    { title: 'The others play', text: 'Watch what they throw: it may be the card you need.', auto: async () => {
      await bot('cpu:1', { type: 'draw', from: 'closed' }, 900); await bot('cpu:1', { type: 'discard', card: 'Jh0' }, 900);
      await bot('cpu:2', { type: 'draw', from: 'closed' }, 1000); await bot('cpu:2', { type: 'discard', card: '7h0' }, 900); await sleep(900);
    } },
    { title: '7♥ is yours!', text: 'It extends your 4-5-6 of hearts. Take it from the open pile.', target: ['#rm-open'], expect: (a) => a.type === 'draw' && a.from === 'open', hint: 'Tap the 7♥ on the open pile' },
    { title: 'Move it into place', text: 'Drag 7♥ next to 6♥.', target: ['[data-card="7h0"]', '[data-card="6h0"]'], hint: 'Hold 7♥ and slide it beside 6♥', until: () => has(arr.current, '4h0 5h0 6h0 7h0') },
    { title: 'Finish!', text: 'All 13 are grouped and only 3♠ is left over. Press FINISH.', target: ['.rm-acts', '#rm-finish'], expect: (a) => a.type === 'show', hint: 'Press the gold Finish button' },
    { title: 'You win', text: 'Everyone’s cards are shown.', auto: async () => { await sleep(5200); } },
    { title: 'Counting points', text: 'Losers count the cards they couldn’t group: A K Q J 10 are 10 each, jokers 0, at most 80.', target: ['.rm-result .rm-rows'] },
    { title: 'A bad hand?', text: 'Press DROP at the start of your turn: only 20 points on your first turn, 40 later. A wrong show costs 80.' },
    { title: 'You’re ready', text: 'Play against computer players now, or make a table and invite your friends.', final: true },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);
  const step = steps[idx];
  const go = () => setIdx((i) => Math.min(steps.length - 1, i + 1));

  useEffect(() => { void preloadArt(tableArt('rummy')).then(() => { const s = scene(me.name); st.current = s.st; refresh(s.events); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    step.enter?.();
    if (!step.auto) return;
    let on = true;
    void step.auto().then(() => { if (on) go(); });
    return () => { on = false; };
  }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps

  const fx = useFx(view, queue.current, tick, { toast, onDeal: () => {}, onResult: () => setSheet('result'), onSorted: () => setSortTick((n) => n + 1) });
  const act = (a: RmAction) => {
    const nudge = (m: string) => { toast(m); play('error'); buzz(HAPK.error); setShake((n) => n + 1); setErrN((n) => n + 1); refresh(); };
    if (!step.expect) return nudge(step.hint ?? 'Read the tip first');
    if (!step.expect(a)) return nudge(step.hint ?? 'Follow the tip');
    try { refresh(rmAct(st.current!, 'me', a, Date.now())); setTimeout(go, a.type === 'show' ? 300 : 700); } catch (e) { nudge(e instanceof GameError ? e.message : 'Try again'); }
  };
  const onArrange = (g: Groups) => { arr.current = g; if (step.until?.()) { play('chime'); buzz(HAPK.draw); setTimeout(() => setIdx((i) => (i === idx ? i + 1 : i)), 550); } };
  void rmGroupKind;

  if (!view) return <div className="g-rummy"><section className="screen" id="lobby"><div className="center-msg"><div className="spinner" /><p>Setting the table…</p></div></section></div>;
  return (
    <div className="g-rummy">
      <Table view={view} act={act} now={Date.now} code="" fx={fx} errN={errN} sortTick={sortTick} training force={force} onArrange={onArrange} onSheet={(s) => { if (s === 'leave') onDone(); else if (s === 'rules') setSheet(s); }}>
        <ResultPanel open={sheet === 'result' && !fx.cele && idx < 13} view={view} now={Date.now} onNext={() => {}} onClose={() => {}} training />
        <RulesPanel open={sheet === 'rules'} view={view} onClose={() => setSheet(null)} />
        {!fx.dealing && !fx.cele && !fx.banner && <Coach key={idx} step={step} idx={idx} total={steps.length} shake={shake} onNext={() => { play('tap'); buzz(HAPK.tap); go(); }} onSkip={onDone} onPlay={() => { snd.celebrate(false); onPlay(); }} />}
      </Table>
    </div>
  );
}
