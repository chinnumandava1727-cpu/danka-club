// LEAST COUNT training: a guided practice game on this phone (no server), played on the real table with the real
// rules engine. A coach card points at each part of the table and asks for one move at a time; the deck is arranged
// so every lesson happens: card values, the number joker, dropping, picking, the others' turns, matching the open
// card, three of a kind, UNDER, the 40-point rule and the tournament.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  GameError, type LcAction, type LcEvent, type LcState, type LcView, jokerRankOf, lcAct, lcCreate, lcDeck, lcJoin, lcStartRound, lcViewFor,
} from '@danka/engine';
import type { Me } from '../../lib/identity';
import { play } from '../../lib/sound';
import { buzz } from '../../lib/haptics';
import { frame, toLocal } from '../../lib/tableFrame';
import type { ToastFn } from '../../App';
import { LandscapeTable, ResultSheet, RulesSheet } from './LeastCount';
import type { LcPort, LcSheet } from './Table';
import { useTableFx } from './useTableFx';
import { LC_HAP } from './sfx';
import './table.css';

const ME = 'me', CHITTI = 'cpu:1', BUJJI = 'cpu:9';
const JOKER = '5h';

/** Round 1, dealt for real (with the animation): you, then Chitti, then Bujji; then the joker, the open card, the deck. */
function firstScene(name: string): { st: LcState; events: LcEvent[] } {
  const st = lcCreate({ admin: { uid: BUJJI, name: 'Bujji (CPU)' }, now: Date.now(), limit: 100, tableSize: 3 });
  lcJoin(st, ME, name, Date.now());
  lcJoin(st, CHITTI, 'Chitti (CPU)', Date.now());
  const me = ['X1', 'Ah', '5s', '8c', '8d', 'Kd', 'Qs'];
  const chitti = ['Jc', '7d', '6c', '9s', 'Th', '4d', '2h'];
  const bujji = ['9d', '8h', 'Ks', '3s', 'Jd', '6h', '7s'];
  const draws = ['2c', 'Td', '4c'];
  const top: string[] = [];
  for (let r = 0; r < 7; r++) top.push(me[r], chitti[r], bujji[r]);
  top.push(JOKER, '9c', ...draws);
  const deck = [...top, ...lcDeck().filter((c) => !top.includes(c))];
  const events = lcStartRound(st, BUJJI, deck, '', '', Date.now());
  return { st, events };
}

/** "A few turns later": a hand with three of a kind, and a deck arranged so UNDER wins. */
function secondScene(st: LcState) {
  const hands: Record<string, string[]> = {
    [ME]: ['3c', '3d', '3h', 'X2', 'Ah', '4s'],
    [CHITTI]: ['Jc', '7d', '6c', '9s', '4d'],
    [BUJJI]: ['9d', 'Jd', '6h', '7s', 'Kh'],
  };
  for (const p of st.players) p.hand = hands[p.uid].slice();
  st.open = ['2d', '7c'];
  st.jokerCard = JOKER;
  st.jokerRank = jokerRankOf(JOKER);
  const draws = ['As', 'Qc', 'Qh'];
  const used = new Set([...Object.values(hands).flat(), ...st.open, JOKER, ...draws]);
  st.closed = [...lcDeck().filter((c) => !used.has(c)), ...draws.slice().reverse()];
  st.turn = st.players.findIndex((p) => p.uid === ME);
  st.step = 'discard';
  st.pending = [];
  st.mustClosed = false;
  st.last = null;
}

interface Step {
  title: string;
  text: string;
  /** CSS selectors of what to point at. */
  target?: string[];
  /** A move the player must make (anything else gets a hint). */
  expect?: (a: LcAction) => boolean;
  hint?: string;
  /** Runs when the step starts; resolving moves on to the next step. */
  auto?: () => Promise<void>;
  /** Show a Next button. */
  next?: boolean;
  final?: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isDrop = (a: LcAction, ok: (cards: string[]) => boolean) => a.type === 'discard' && ok(a.cards);

export function Training({ me, toast, onDone, onPlay }: { me: Me; toast: ToastFn; onDone: () => void; onPlay: () => void }) {
  const st = useRef<LcState | null>(null);
  const queue = useRef<LcEvent[]>([]);
  const [view, setView] = useState<LcView | null>(null);
  const [tick, setTick] = useState(0);
  const [sheet, setSheet] = useState<LcSheet>(null);
  const [idx, setIdx] = useState(0);
  const [shake, setShake] = useState(0);

  const refresh = (events: LcEvent[] = []) => {
    if (!st.current) return;
    queue.current.push(...events);
    setView(lcViewFor(st.current, ME));
    setTick((t) => t + 1);
  };
  const botMove = async (uid: string, a: LcAction, wait = 950) => {
    await sleep(wait);
    try { refresh(lcAct(st.current!, uid, a, Date.now())); } catch { /* the script keeps the deck consistent */ }
  };

  const steps: Step[] = useMemo(() => [
    { title: 'Welcome to Least Count', text: 'The goal is simple: keep the LOWEST points in your hand. This quick practice game shows you everything, one move at a time.', next: true },
    { title: 'Your cards', text: 'Ace = 1 point. 2 to 9 = their number. 10, J, Q, K = 10 points. Joker = 0. Your cards are sorted so equal ranks sit together.', target: ['#lc-hand'], next: true },
    { title: 'The number joker', text: 'This card under the closed deck is the JOKER for this round: 5. Every 5 is worth 0 points now. Look for the gold 0 on your 5♠.', target: ['.lc-piles > .lc-pile-col:nth-child(1)', '[data-card="5s"]'], next: true },
    { title: 'Your count', text: 'This box adds up your cards: 37 right now. You can call UNDER when it is 10 or less. Let’s bring it down.', target: ['.lc-count'], next: true },
    { title: 'Drop a high card', text: 'It’s your turn. Tap the K♦ (10 points) to select it, then tap DROP.', target: ['[data-card="Kd"]', '.lc-drop'],
      expect: (a) => isDrop(a, (c) => c.length === 1 && (c[0] === 'Kd' || c[0] === 'Qs')), hint: 'Tap the K♦, then DROP' },
    { title: 'Pick one card', text: 'After dropping you always pick ONE card: the closed deck (a surprise) or the open card on top (9♣ = 9 points). Tap the CLOSED DECK.', target: ['#lc-deck-pile', '#lc-open-pile'],
      expect: (a) => a.type === 'pick', hint: 'Tap the closed deck' },
    { title: 'The others play', text: 'You got a 2♣. Now the others play the same way, one after another, clockwise. Watch their cards.',
      auto: async () => {
        await botMove(CHITTI, { type: 'discard', cards: ['Jc'] }, 1400);
        await botMove(CHITTI, { type: 'pick', from: 'closed' }, 800);
        await botMove(BUJJI, { type: 'discard', cards: ['8h'] }, 1000);
        await botMove(BUJJI, { type: 'pick', from: 'closed' }, 800);
        await sleep(900);
      } },
    { title: 'Match: no pickup!', text: 'The open card is 8♥ and you hold two 8s. Cards of the same rank can be dropped together, and when they MATCH the open card you don’t pick up. Tap both 8s, then DROP.',
      target: ['#lc-open-pile', '[data-card="8c"]', '[data-card="8d"]', '.lc-drop'],
      expect: (a) => isDrop(a, (c) => c.length > 0 && c.every((x) => x[0] === '8')), hint: 'Tap the 8♣ and the 8♦, then DROP' },
    { title: 'Nice!', text: 'Cards gone and nothing picked up: your count fell to 13. Let’s jump a few turns ahead.', target: ['.lc-count'], next: true },
    { title: 'Three of a kind', text: 'House rule: drop EXACTLY three of a kind and you MUST pick from the closed deck, even if they match the open card. Tap the three 3s, then DROP.',
      target: ['[data-card="3c"]', '[data-card="3d"]', '[data-card="3h"]', '.lc-drop'],
      expect: (a) => isDrop(a, (c) => c.length === 3 && c.every((x) => x[0] === '3')), hint: 'Tap all three 3s, then DROP' },
    { title: 'Closed deck only', text: 'See? The open card is locked after three of a kind. Tap the CLOSED DECK.', target: ['#lc-deck-pile'],
      expect: (a) => a.type === 'pick', hint: 'Tap the closed deck' },
    { title: 'The others play', text: 'You picked an Ace (1 point). The others take their turns…',
      auto: async () => {
        await botMove(CHITTI, { type: 'discard', cards: ['Jc'] }, 1400);
        await botMove(CHITTI, { type: 'pick', from: 'closed' }, 800);
        await botMove(BUJJI, { type: 'discard', cards: ['Jd'] }, 1000);
        await botMove(BUJJI, { type: 'pick', from: 'closed' }, 800);
        await sleep(900);
      } },
    { title: 'Call UNDER', text: 'Your count is 6: that’s 10 or less! At the START of your turn, before you drop anything, you can call UNDER. Tap UNDER.',
      target: ['.lc-count', '.lc-under'], expect: (a) => a.type === 'declare', hint: 'Tap UNDER' },
    { title: 'Everyone shows', text: 'All cards are revealed. You had the lowest count, so you score 0, and everyone else adds their count to their total.',
      auto: async () => { await sleep(3200); } },
    { title: 'Everyone shows', text: 'All cards are revealed. You had the lowest count, so you score 0, and everyone else adds their count to their total.', target: ['.lc-result .lc-res-table'], next: true },
    { title: 'Careful: +40', text: 'House rule: you must be LOWER than everyone. If anyone has the same count or less, YOU get a 40-point penalty and the lowest player gets 0. A tie counts as wrong.', target: ['.lc-result .lc-verdict'], next: true },
    { title: 'The tournament', text: 'Scores add up round after round. Reach the limit (100, 200, 300 or 400, chosen before the start) and you are out. The last player left wins.', next: true },
    { title: 'You’re ready!', text: 'That’s all of Least Count. Play against computer players now, or create a room and invite your friends.', final: true },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);
  const step = steps[idx];

  // start: deal round 1 for real
  useEffect(() => {
    const s = firstScene(me.name);
    st.current = s.st;
    refresh(s.events);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // steps that run by themselves
  useEffect(() => {
    if (!step.auto) return;
    let live = true;
    step.auto().then(() => { if (live) setIdx((i) => i + 1); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx]);

  const next = () => {
    play('tap'); buzz(LC_HAP.tick);
    if (steps[idx].title === 'Nice!' && st.current) { secondScene(st.current); setSheet(null); refresh(); }
    setIdx((i) => Math.min(steps.length - 1, i + 1));
  };

  const fx = useTableFx(view, queue.current, tick, {
    toast,
    onResult: () => setSheet('result'),
    onRound: () => setSheet(null),
    now: () => Date.now(),
  });

  const port: LcPort = {
    act: (a) => {
      const s = steps[idx];
      const nudge = (msg: string) => { toast(msg); play('error'); buzz(LC_HAP.error); setShake((k) => k + 1); refresh(); };
      if (!s.expect) return nudge(s.auto ? 'Watch the others play first' : 'Read the tip, then tap Next');
      if (!s.expect(a)) return nudge(s.hint ?? 'Follow the tip');
      try {
        refresh(lcAct(st.current!, ME, a, Date.now()));
        play('chime');
        setTimeout(() => setIdx((i) => i + 1), a.type === 'declare' ? 400 : 750);
      } catch (e) {
        nudge(e instanceof GameError ? e.message : 'Try again');
      }
    },
    start: () => {},
    now: () => Date.now(),
  };

  if (!view) return null;
  return (
    <div className="g-leastcount">
      <LandscapeTable view={view} port={port} dealing={fx.dealing} landed={fx.landed} banner={fx.banner} training
        onSheet={(s) => { if (s === 'leave') onDone(); else setSheet(s); }}>
        {!fx.dealing && <Coach key={idx} step={step} idx={idx} total={steps.length} shake={shake} onNext={next} onSkip={onDone} onPlay={onPlay} />}
      </LandscapeTable>
      <div className={`scrim${sheet && sheet !== 'result' ? ' on' : ''}`} onClick={() => setSheet(null)} />
      <ResultSheet open={sheet === 'result'} view={view} port={port} onScores={() => {}} onClose={() => setSheet(null)} />
      <RulesSheet open={sheet === 'rules'} view={view} onClose={() => setSheet(null)} />
    </div>
  );
}

type Box = { x: number; y: number; w: number; h: number };

/** The coach: dims the table, cuts a glowing window around what it talks about, and shows a tip card beside it. */
function Coach({ step, idx, total, shake, onNext, onSkip, onPlay }: { step: Step; idx: number; total: number; shake: number; onNext: () => void; onSkip: () => void; onPlay: () => void }) {
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [shook, setShook] = useState(false);
  useEffect(() => { if (!shake) return; setShook(true); const t = setTimeout(() => setShook(false), 450); return () => clearTimeout(t); }, [shake]);

  useLayoutEffect(() => {
    const measure = () => {
      const out: Box[] = [];
      for (const sel of step.target ?? []) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const pts = [toLocal(r.left, r.top), toLocal(r.right, r.top), toLocal(r.left, r.bottom), toLocal(r.right, r.bottom)];
        const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
        const pad = 6;
        out.push({ x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 });
      }
      setBoxes(out);
    };
    measure();
    const t1 = setTimeout(measure, 80), t2 = setTimeout(measure, 450), t3 = setTimeout(measure, 1200);
    window.addEventListener('resize', measure);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); window.removeEventListener('resize', measure); };
  }, [step]);

  const W = frame.W, H = frame.H;
  // place the tip card away from the highlighted parts
  const u = boxes.length
    ? boxes.reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), r: Math.max(a.r, b.x + b.w), b: Math.max(a.b, b.y + b.h) }), { x: Infinity, y: Infinity, r: -Infinity, b: -Infinity })
    : null;
  const cw = 300, ch = 150;
  let left = (W - cw) / 2, top = (H - ch) / 2 - 10;
  if (u) {
    const cx = (u.x + u.r) / 2;
    const roomAbove = u.y, roomBelow = H - u.b;
    if (roomAbove >= ch + 12 && roomAbove >= roomBelow) top = u.y - ch - 10;
    else if (roomBelow >= ch + 12) top = u.b + 10;
    else top = Math.max(8, Math.min(H - ch - 8, (u.y + u.b) / 2 - ch / 2));
    left = Math.max(8, Math.min(W - cw - 8, cx - cw / 2));
    if (top === Math.max(8, Math.min(H - ch - 8, (u.y + u.b) / 2 - ch / 2))) {
      // beside the highlight when there's no room above or below
      left = u.x > W / 2 ? Math.max(8, u.x - cw - 14) : Math.min(W - cw - 8, u.r + 14);
    }
  }

  return (
    <>
      <svg className="lc-coach-mask" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <defs>
          <mask id="lc-coach-holes">
            <rect x="0" y="0" width={W} height={H} fill="white" />
            {boxes.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx="12" fill="black" />)}
          </mask>
        </defs>
        <rect x="0" y="0" width={W} height={H} fill="rgba(3,6,14,0.6)" mask="url(#lc-coach-holes)" />
      </svg>
      {boxes.map((b, i) => <div key={i} className="lc-coach-hole" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />)}
      <div className={`lc-coach${shook ? ' shake' : ''}`} role="dialog" aria-label={step.title} style={{ left, top }}>
        <div className="step">LESSON {Math.min(idx + 1, total)} OF {total}</div>
        <h4>{step.title}</h4>
        <p>{step.text}</p>
        <div className="row">
          {step.final ? (
            <>
              <button className="skip" onClick={onSkip}>Back</button>
              <button className="next" onClick={() => { play('fanfare', true); buzz(LC_HAP.win); onPlay(); }}>Play with computer</button>
            </>
          ) : (
            <>
              <button className="skip" onClick={onSkip}>Skip training</button>
              <span className="dots">{Array.from({ length: 6 }, (_, i) => <i key={i} className={Math.floor((idx / total) * 6) === i ? 'on' : ''} />)}</span>
              {step.next ? <button className="next" onClick={onNext}>Next</button>
                : step.expect ? <span className="doit">{shook ? (step.hint ?? 'Follow the tip') : 'Your move'}</span>
                : <span className="doit" style={{ color: '#9C6E22' }}>Watch…</span>}
            </>
          )}
        </div>
      </div>
    </>
  );
}
