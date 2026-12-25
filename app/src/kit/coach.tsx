// The practice coach used by Rummy and Poker: dims the table, lights up what it talks about and shows one short tip at a
// time. Steps either wait for "Next", for the right move, or play by themselves.
import { useEffect, useLayoutEffect, useState } from 'react';
import { frame, toLocal } from '../lib/tableFrame';

export interface Step<A> {
  title: string; text: string;
  /** CSS selectors of what to light up. */
  target?: string[];
  /** The move the player must make. */
  expect?: (a: A) => boolean;
  hint?: string;
  /** Plays by itself, then moves on. */
  auto?: () => Promise<void>;
  /** Something other than a table move finishes the step (e.g. pressing SORT): checked after every change. */
  until?: () => boolean;
  final?: boolean;
  /** Runs when the step begins. */
  enter?: () => void;
}
type Box = { x: number; y: number; w: number; h: number };

export function Coach<A>({ step, idx, total, shake, onNext, onSkip, onPlay }: { step: Step<A>; idx: number; total: number; shake: number; onNext: () => void; onSkip: () => void; onPlay: () => void }) {
  const [boxes, setBoxes] = useState<Box[]>([]);
  useLayoutEffect(() => {
    const measure = () => {
      const out: Box[] = [];
      for (const sel of step.target ?? []) for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        const ps = [toLocal(r.left, r.top), toLocal(r.right, r.bottom)], x = Math.min(ps[0].x, ps[1].x) - 6, y = Math.min(ps[0].y, ps[1].y) - 6;
        out.push({ x, y, w: Math.abs(ps[1].x - ps[0].x) + 12, h: Math.abs(ps[1].y - ps[0].y) + 12 });
      }
      setBoxes(out);
    };
    measure();
    const ts = [60, 350, 800, 1500].map((ms) => setTimeout(measure, ms));
    window.addEventListener('resize', measure);
    return () => { ts.forEach(clearTimeout); window.removeEventListener('resize', measure); };
  }, [step]);
  const [shook, setShook] = useState(false);
  useEffect(() => { if (!shake) return; setShook(true); const t = setTimeout(() => setShook(false), 500); return () => clearTimeout(t); }, [shake]);

  const W = frame.W, H = frame.H, cw = 296, ch = 138;
  let left = (W - cw) / 2, top = (H - ch) / 2 - 20;
  if (boxes.length) {
    const u = boxes.reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), r: Math.max(a.r, b.x + b.w), b: Math.max(a.b, b.y + b.h) }), { x: 1e9, y: 1e9, r: -1e9, b: -1e9 });
    // the spot, out of a few, that covers the least of what is lit up
    const cx = Math.max(8, Math.min(W - cw - 8, (u.x + u.r) / 2 - cw / 2)), cy = Math.max(8, Math.min(H - ch - 8, (u.y + u.b) / 2 - ch / 2));
    const spots = [[cx, u.y - ch - 10], [cx, u.b + 10], [u.r + 12, cy], [u.x - cw - 12, cy], [8, 8], [W - cw - 8, 8], [(W - cw) / 2, 8], [(W - cw) / 2, 70]].filter(([x, y]) => x >= 6 && y >= 6 && x + cw <= W - 6 && y + ch <= H - 6);
    const cover = ([x, y]: number[]) => boxes.reduce((a, b) => a + Math.max(0, Math.min(x + cw, b.x + b.w) - Math.max(x, b.x)) * Math.max(0, Math.min(y + ch, b.y + b.h) - Math.max(y, b.y)), 0);
    const best = spots.length ? spots.reduce((a, b) => (cover(b) < cover(a) ? b : a)) : [left, top];
    [left, top] = best;
  }
  const waiting = !!(step.expect || step.until);
  return (<>
    <svg className="k-mask" width={W} height={H} aria-hidden="true"><defs><mask id="k-holes"><rect width={W} height={H} fill="#fff" />{boxes.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx="12" fill="#000" />)}</mask></defs><rect width={W} height={H} fill="rgba(4,3,10,.62)" mask="url(#k-holes)" /></svg>
    {boxes.map((b, i) => <i key={i} className="k-hole" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />)}
    <div className={`k-coach${shook ? ' shake' : ''}`} role="dialog" aria-label={step.title} style={{ left, top, width: cw }}>
      <div className="k-prog"><i style={{ width: `${((idx + 1) / total) * 100}%` }} /></div>
      <h4>{step.title}</h4>
      <p>{shook && step.hint ? step.hint : step.text}</p>
      <div className="k-row">
        <button className="skip" onClick={onSkip}>{step.final ? 'Back' : 'Skip'}</button>
        {step.final ? <button className="next" onClick={onPlay}>Play with computer</button> : waiting ? <span className="doit">Your move</span> : step.auto ? <span className="doit">Watch…</span> : <button className="next" onClick={onNext}>Next</button>}
      </div>
    </div>
  </>);
}
