// Your hand. Gestures: tap to lift a card · drag to move it between groups · drag or flick it up onto the open pile to
// discard · drop it on FINISH to show. The dragged card follows the finger directly (no re-render while it moves).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { rmIsJoker } from '@danka/engine';
import { Card, cardName } from '../../kit/cards';
import { HAPK, snd } from '../../kit/sound';
import { buzz } from '../../lib/haptics';
import { toLocal } from '../../lib/tableFrame';
import { CARD_H, CARD_W, dropAt, layout, same, type Groups } from './hand';

export type Zone = 'open' | 'finish';
interface Drag { id: number; card: string; el: HTMLElement; sx: number; sy: number; ox: number; oy: number; moved: boolean; zones: { z: Zone; x: number; y: number; w: number; h: number }[]; handTop: number; left: number; trail: { x: number; y: number; t: number }[]; over: Zone | null; at: Groups | null }

const KIND = { pure: 'Pure sequence', seq: 'Sequence', set: 'Set' } as const;

export function Hand({ groups, setGroups, wild, room, left, sel, setSel, shown, canDiscard, gone, fresh, onDiscard, onFinish, onOver }: {
  groups: Groups; setGroups: (g: Groups) => void; wild: string | null; room: number; left: number; sel: string[]; setSel: (f: (s: string[]) => string[]) => void;
  /** Cards already dealt (during the deal animation). */ shown: number; canDiscard: boolean; gone: string | null; fresh: string | null;
  onDiscard: (card: string, from: { x: number; y: number }) => void; onFinish: (card: string, from: { x: number; y: number }) => void; onOver: (z: Zone | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{ card: string; g: Groups } | null>(null);
  const live = useMemo(() => { const g = preview?.g ?? groups; return gone ? g.map((x) => x.filter((c) => c !== gone)).filter((x) => x.length) : g; }, [preview, groups, gone]);
  const L = useMemo(() => layout(live, room, wild), [live, room, wild]);
  const props = useRef({ groups, room, wild, canDiscard, L });
  props.current = { groups, room, wild, canDiscard, L };

  /** Put the dragged element under the finger; React keeps the others in place. */
  const paint = (d: Drag, x: number, y: number) => {
    d.el.style.transition = 'none';
    d.el.style.zIndex = '300';
    d.el.style.transform = `translate(${x - d.ox - d.left}px,${y - d.oy - d.handTop}px) scale(1.09) rotate(${Math.max(-7, Math.min(7, (x - d.sx) * 0.03))}deg)`;
  };
  useLayoutEffect(() => { const d = drag.current; if (d?.moved) { const p = d.trail[d.trail.length - 1]; if (p) paint(d, p.x, p.y); } });

  const down = (e: React.PointerEvent) => {
    if (drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = (e.target as HTMLElement).closest('[data-card]') as HTMLElement | null;
    if (!el || !box.current) return;
    const p = toLocal(e.clientX, e.clientY), rect = (q: Element) => { const r = q.getBoundingClientRect(), a = toLocal(r.left, r.top), b = toLocal(r.right, r.bottom); return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }; };
    const h = rect(box.current), card = el.dataset.card!, slot = props.current.L.slots.find((s) => s.card === card);
    if (!slot) return;
    const zones: Drag['zones'] = [];
    for (const z of ['open', 'finish'] as Zone[]) { const q = document.getElementById(`rm-${z}`); if (q) zones.push({ z, ...rect(q) }); }
    drag.current = { id: e.pointerId, card, el, sx: p.x, sy: p.y, ox: p.x - (h.x + slot.x), oy: p.y - h.y, moved: false, zones, handTop: h.y, left: h.x, trail: [{ x: p.x, y: p.y, t: e.timeStamp }], over: null, at: null };
    box.current.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const p = toLocal(e.clientX, e.clientY);
    if (!d.moved) {
      if (Math.hypot(p.x - d.sx, p.y - d.sy) < 7) return;
      d.moved = true;
      setPreview({ card: d.card, g: props.current.groups });
      snd.lift(true); buzz(HAPK.lift);
    }
    d.trail.push({ x: p.x, y: p.y, t: e.timeStamp });
    if (d.trail.length > 6) d.trail.shift();
    paint(d, p.x, p.y);
    const { canDiscard: can, groups: g, room: r, wild: w } = props.current;
    const over = can ? d.zones.find((z) => p.x > z.x - 26 && p.x < z.x + z.w + 26 && p.y > z.y - 30 && p.y < z.y + z.h + 34)?.z ?? null : null;
    if (over !== d.over) { d.over = over; onOver(over); if (over) buzz(HAPK.tap); }
    if (p.y > d.handTop - 34) {
      const next = dropAt(g, d.card, p.x - d.left, r, w);
      if (!d.at || !same(d.at, next)) { d.at = next; setPreview({ card: d.card, g: next }); }
    }
  };
  const end = (e: React.PointerEvent, cancel = false) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    onOver(null);
    d.el.style.transition = ''; d.el.style.zIndex = '';
    if (!d.moved) {
      if (cancel) return;
      const on = !sel.includes(d.card);
      snd.lift(on); buzz(HAPK.tap);
      return setSel((s) => (s.includes(d.card) ? s.filter((c) => c !== d.card) : [...s, d.card]));
    }
    const p = toLocal(e.clientX, e.clientY), a = d.trail[0], dt = Math.max(1, e.timeStamp - a.t);
    const vy = (p.y - a.y) / dt, flick = vy < -0.75 && p.y < d.handTop + 10;
    const at = { x: p.x - d.ox + CARD_W / 2, y: p.y - d.oy + CARD_H / 2 };
    const can = props.current.canDiscard && !cancel;
    if (can && d.over === 'finish') { setPreview(null); setSel(() => []); return onFinish(d.card, at); }
    if (can && (d.over === 'open' || flick)) { setPreview(null); setSel(() => []); return onDiscard(d.card, at); }
    if (d.at && !cancel) { setGroups(d.at); snd.land(); buzz(HAPK.lift); }
    setPreview(null);
  };
  useEffect(() => { if (preview && !groups.flat().includes(preview.card)) setPreview(null); }, [groups, preview]);

  let k = 0;
  return (
    <div id="rm-hand" ref={box} className="rm-hand" style={{ left, width: room, height: CARD_H }} onPointerDown={down} onPointerMove={move} onPointerUp={(e) => end(e)} onPointerCancel={(e) => end(e, true)}>
      {L.slots.slice().sort((a, b) => (a.card < b.card ? -1 : 1)).map((s) => {
        const order = L.slots.indexOf(s), on = sel.includes(s.card), moving = preview?.card === s.card;
        k++;
        return (
          <div key={s.card} data-card={s.card} className={`rm-c${on ? ' sel' : ''}${moving ? ' moving' : ''}${fresh === s.card ? ' fresh' : ''}${order >= shown ? ' wait' : ''}`} role="button" tabIndex={0} aria-pressed={on} aria-label={cardName(s.card)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSel((x) => (x.includes(s.card) ? x.filter((c) => c !== s.card) : [...x, s.card])); }}
            style={{ transform: `translate(${s.x}px,${on && !moving ? -19 : 0}px)`, zIndex: order + 1 }}>
            <Card id={s.card} w={CARD_W} wild={rmIsJoker(s.card, wild)} />
          </div>
        );
      })}
      {shown >= k && L.groups.map((g, i) => (
        <span key={i} className={`rm-lab ${g.kind ?? 'none'}`} style={{ left: g.x, width: g.w }}>{g.kind ? KIND[g.kind] : g.points}</span>
      ))}
    </div>
  );
}
