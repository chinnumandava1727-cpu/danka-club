// The win: turning light rays, a gold title, confetti cannons from both sides, fireworks and falling coins, drawn on one
// canvas that stops and disappears by itself. About 260 pieces, so it runs smoothly on low-end phones.
import { useEffect, useRef, type ReactNode } from 'react';
import { frame } from '../lib/tableFrame';
import { settings } from '../lib/settings';

const COLORS = ['#F7C948', '#FFF1C2', '#E5484D', '#5B8DEF', '#B061FF', '#FF8A3D', '#34C9D6'];
interface Bit { x: number; y: number; vx: number; vy: number; r: number; vr: number; w: number; h: number; c: string; t: number; life: number; kind: 0 | 1 | 2 }

export function Celebration({ title, sub, big, children }: { title: string; sub?: ReactNode; big: boolean; children?: ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || settings.reduce) return;
    const W = frame.W, H = frame.H, k = Math.min(2, (window.devicePixelRatio || 1) * frame.k);
    cv.width = W * k; cv.height = H * k;
    const g = cv.getContext('2d')!;
    g.scale(k, k);
    const bits: Bit[] = [];
    const R = Math.random, pick = () => COLORS[Math.floor(R() * COLORS.length)];
    const cannon = (x: number, dir: number, n: number) => { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + dir * (0.25 + R() * 0.75), v = 330 + R() * 420; bits.push({ x, y: H + 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: R() * 6, vr: (R() - 0.5) * 14, w: 5 + R() * 5, h: 3 + R() * 4, c: pick(), t: 0, life: 2.6 + R() * 1.4, kind: 0 }); } };
    const firework = (x: number, y: number) => { const c = pick(); for (let i = 0; i < 34; i++) { const a = (i / 34) * Math.PI * 2, v = 90 + R() * 90; bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 0, vr: 0, w: 2.2, h: 2.2, c: i % 3 ? c : '#FFF6D8', t: 0, life: 0.7 + R() * 0.5, kind: 1 }); } };
    const coins = (n: number) => { for (let i = 0; i < n; i++) bits.push({ x: W * (0.15 + R() * 0.7), y: -20 - R() * 260, vx: (R() - 0.5) * 30, vy: 120 + R() * 90, r: R() * 6, vr: 5 + R() * 7, w: 13, h: 13, c: '#F2B93B', t: 0, life: 3.4, kind: 2 }); };
    const plan: [number, () => void][] = big
      ? [[0.1, () => { cannon(0, 1, 60); cannon(W, -1, 60); }], [0.4, () => firework(W * 0.22, H * 0.28)], [0.75, () => firework(W * 0.78, H * 0.24)], [1.0, () => coins(34)], [1.25, () => firework(W * 0.5, H * 0.16)], [1.9, () => { cannon(0, 1, 30); cannon(W, -1, 30); }], [2.2, () => firework(W * 0.3, H * 0.2)], [2.45, () => firework(W * 0.7, H * 0.3)]]
      : [[0.05, () => { cannon(0, 1, 26); cannon(W, -1, 26); }]];
    let raf = 0, last = performance.now(), T = 0;
    const loop = (t: number) => {
      const dt = Math.min(0.04, (t - last) / 1000);
      last = t; T += dt;
      while (plan.length && plan[0][0] <= T) plan.shift()![1]();
      g.clearRect(0, 0, W, H);
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.t += dt;
        if (b.t > b.life || b.y > H + 30) { bits.splice(i, 1); continue; }
        const drag = b.kind === 0 ? 0.985 : b.kind === 1 ? 0.95 : 1;
        b.vx *= drag; b.vy = b.vy * drag + (b.kind === 0 ? 420 : b.kind === 1 ? 60 : 260) * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.vr * dt;
        g.globalAlpha = Math.min(1, (b.life - b.t) * (b.kind === 1 ? 2.4 : 1.6));
        g.save();
        g.translate(b.x, b.y);
        if (b.kind === 0) { g.rotate(b.r); g.scale(1, Math.cos(b.r * 1.7)); g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); }
        else if (b.kind === 1) { g.fillStyle = b.c; g.beginPath(); g.arc(0, 0, b.w * (1 - (b.t / b.life) * 0.5), 0, 7); g.fill(); }
        else { g.scale(Math.max(0.12, Math.abs(Math.cos(b.r))), 1); g.fillStyle = '#B97A14'; g.beginPath(); g.arc(0, 0, 7, 0, 7); g.fill(); g.fillStyle = '#FFD35C'; g.beginPath(); g.arc(-0.6, -0.6, 5.600, 0, 7); g.fill(); g.fillStyle = '#C98C22'; g.fillRect(-1, -3, 2, 6); }
        g.restore();
      }
      g.globalAlpha = 1;
      if (plan.length || bits.length) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [big]);
  return (
    <div className={`k-cele${big ? ' big' : ''}`} role="status">
      {big && <i className="k-rays" />}
      <div className="k-cele-in"><b>{title}</b>{sub && <span>{sub}</span>}{children}</div>
      <canvas ref={ref} />
    </div>
  );
}
