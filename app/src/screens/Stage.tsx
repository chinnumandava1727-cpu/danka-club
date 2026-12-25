// The feel of the room, shared by every game's table: a pool of light that glides to whoever's turn it is, and the
// small score bar under a name. Styles: stage.css. Both only move with transforms, so they cost nothing on a slow phone.
import { useLayoutEffect, useRef } from 'react';
import { centerOf, seatAvatar } from '../lib/fx';

/** Light on the player whose turn it is. Place it right after the table's picture. */
export function Spot({ seat }: { seat: number | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const put = () => {
      const p = seat === null ? null : centerOf(seatAvatar(seat));
      el.style.opacity = p ? '1' : '0';
      if (p) el.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0)`;
    };
    put();
    const t = setTimeout(put, 700); // once the seats have settled after sitting down
    window.addEventListener('resize', put);
    return () => { clearTimeout(t); window.removeEventListener('resize', put); };
  }, [seat]);
  return <div ref={ref} className="stage-spot" aria-hidden="true"><i /></div>;
}

/** How far a score has come toward its limit (0–1): turns warm, then red, near the end. */
export function Meter({ v }: { v: number }) {
  const x = Math.max(0, Math.min(1, v || 0));
  return <span className={`stage-meter${x >= 0.8 ? ' hot' : x >= 0.55 ? ' warm' : ''}`} aria-hidden="true"><i style={{ transform: `scaleX(${x})` }} /></span>;
}
