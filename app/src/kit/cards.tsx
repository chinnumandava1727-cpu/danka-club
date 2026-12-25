// Playing cards for Rummy and Poker: one picture sheet (public/art/cards.webp), one element per card, so a hand of 14
// costs 14 elements and drags stay at 60 frames a second on cheap phones. Ids: 'Ks' (Poker) or 'Ks0' / 'XX1' (Rummy).
import type { CSSProperties } from 'react';

const COL = 'A23456789TJQK', ROW = 'shdc';
export type Back = 'red' | 'blue';
/** Sheet position as percentages (13 × 5 cards). */
function pos(id: string | null, back: Back): string {
  let c: number, r: number;
  if (!id) { c = back === 'red' ? 2 : 3; r = 4; }
  else if (id[0] === 'X') { c = id[2] === '1' ? 1 : 0; r = 4; }
  else { c = COL.indexOf(id[0]); r = ROW.indexOf(id[1]); }
  return `${(c / 12) * 100}% ${(r / 4) * 100}%`;
}
const SUIT = ['spades', 'hearts', 'diamonds', 'clubs'], NAME: Record<string, string> = { A: 'Ace', T: '10', J: 'Jack', Q: 'Queen', K: 'King' };
export const cardName = (id: string): string => (id[0] === 'X' ? 'Joker' : `${NAME[id[0]] ?? id[0]} of ${SUIT[ROW.indexOf(id[1])]}`);
export const cardShort = (id: string): string => (id[0] === 'X' ? 'Joker' : `${id[0] === 'T' ? '10' : id[0]}${'♠♥♦♣'[ROW.indexOf(id[1])]}`);

export function Card({ id, w, back = 'red', wild = false, dim = false, glow = false, className = '', style }: {
  id: string | null; w: number; back?: Back; wild?: boolean; dim?: boolean; glow?: boolean; className?: string; style?: CSSProperties;
}) {
  return (
    <span className={`k-card${wild ? ' wild' : ''}${dim ? ' dim' : ''}${glow ? ' glow' : ''} ${className}`} role={id ? 'img' : undefined} aria-label={id ? cardName(id) : undefined}
      style={{ width: w, height: w * 1.4, backgroundPosition: pos(id, back), ...style }} />
  );
}
/** The same card as plain HTML for the flying-animation layer. */
export const cardHTML = (id: string | null, w: number, back: Back = 'red'): string =>
  `<span class="k-card" style="width:${w}px;height:${w * 1.4}px;background-position:${pos(id, back)}"></span>`;

let sheet: Promise<void> | null = null;
/** Load and decode the pictures a table needs before it is shown, so nothing pops in. */
export function preloadArt(...more: string[]): Promise<void> {
  const one = (src: string) => new Promise<void>((ok) => { const i = new Image(); i.onload = () => { (i.decode?.() ?? Promise.resolve()).then(() => ok(), () => ok()); }; i.onerror = () => ok(); i.src = src; });
  sheet ??= Promise.all([one('/art/cards.webp'), one('/art/avatars.webp')]).then(() => {});
  return Promise.all([sheet, ...more.map(one)]).then(() => {});
}
