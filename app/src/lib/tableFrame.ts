// A card table is laid out at fixed design pixels and scaled to fit the screen, so seats, piles and the rail line up
// the same on every phone. Upright (Danka): 430 wide, 740–960 high. Sideways (Least Count): 412 high, 760–940 wide;
// when the phone is held upright the sideways table is turned 90° so the player just rotates the phone (this works
// even with the phone's rotation lock on).
import { useLayoutEffect, useState } from 'react';

export const DESIGN_W = 430;
export const LANDSCAPE_H = 412;
export const frame = { on: false, k: 1, tx: 0, ty: 0, H: 932, W: DESIGN_W, rot: 0 as 0 | 90 };

/** Screen (client) coordinates → coordinates inside #app. */
export function toLocal(x: number, y: number) {
  if (!frame.on) {
    const a = document.getElementById('app')!.getBoundingClientRect();
    return { x: x - a.left, y: y - a.top };
  }
  const px = x - frame.tx, py = y - frame.ty;
  // the sideways table turned 90° clockwise on an upright phone
  if (frame.rot === 90) return { x: py / frame.k, y: -px / frame.k };
  return { x: px / frame.k, y: py / frame.k };
}

/** The class each game's table puts on #app while it is open (Danka: 'casino'), so a game's table styles never reach another game. */
let frameClass = 'casino';
let landscape = false;

function apply(): { W: number; H: number; rot: 0 | 90 } | undefined {
  const app = document.getElementById('app');
  if (!app) return;
  const vw = window.innerWidth, vh = window.innerHeight;
  let W: number, H: number, k: number, tx: number, ty: number, rot: 0 | 90 = 0, transform: string;
  if (landscape) {
    const turn = vh > vw; // phone held upright: turn the sideways table
    const ew = turn ? vh : vw, eh = turn ? vw : vh;
    H = LANDSCAPE_H;
    W = Math.round(Math.min(940, Math.max(760, (H * ew) / eh)));
    k = Math.min(ew / W, eh / H);
    if (turn) {
      rot = 90;
      tx = (vw + k * H) / 2; ty = (vh - k * W) / 2;
      transform = `translate(${tx}px,${ty}px) rotate(90deg) scale(${k})`;
    } else {
      tx = (vw - W * k) / 2; ty = (vh - H * k) / 2;
      transform = `translate(${tx}px,${ty}px) scale(${k})`;
    }
  } else {
    W = DESIGN_W;
    H = Math.round(Math.min(960, Math.max(740, (DESIGN_W * vh) / vw)));
    k = Math.min(vw / DESIGN_W, vh / H);
    tx = (vw - DESIGN_W * k) / 2; ty = (vh - H * k) / 2;
    transform = `translate(${tx}px,${ty}px) scale(${k})`;
  }
  Object.assign(frame, { on: true, k, tx, ty, H, W, rot });
  app.classList.add(frameClass);
  app.style.width = `${W}px`;
  app.style.height = `${H}px`;
  app.style.transform = transform;
  return { W, H, rot };
}

function clear() {
  const app = document.getElementById('app');
  frame.on = false;
  frame.rot = 0;
  if (!app) return;
  app.classList.remove(frameClass);
  app.style.width = app.style.height = app.style.transform = '';
}

/** Switch #app to the upright table frame while mounted; returns the design height. `cls` names the game's frame. */
export function useTableFrame(cls = 'casino'): number {
  return useFrame(cls, false).H;
}

/** A sideways table (412 high, 760–940 wide), turned automatically on an upright phone. Returns the design size. */
export function useLandscapeFrame(cls: string): { W: number; H: number; rot: 0 | 90 } {
  return useFrame(cls, true);
}

function useFrame(cls: string, wide: boolean): { W: number; H: number; rot: 0 | 90 } {
  const [size, setSize] = useState({ W: wide ? 860 : DESIGN_W, H: wide ? LANDSCAPE_H : frame.H, rot: 0 as 0 | 90 });
  useLayoutEffect(() => {
    frameClass = cls;
    landscape = wide;
    const go = () => { const s = apply(); if (s) setSize(s); };
    go();
    const late = () => setTimeout(go, 250);
    window.addEventListener('resize', go);
    window.addEventListener('orientationchange', late);
    return () => { window.removeEventListener('resize', go); window.removeEventListener('orientationchange', late); clear(); landscape = false; };
  }, [cls, wide]);
  return size;
}
