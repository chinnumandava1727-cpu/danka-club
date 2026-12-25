import type { CSSProperties } from 'react';
import { parseCard } from '@danka/engine';

// §12 Suit order, strongest first: Spades, Hearts, Diamonds, Clubs.
// Suits are drawn as shapes, not font characters: phone fonts drew the club like a flower and the spade
// almost the same, which was confusing. These are the conventional shapes, easy to tell apart at a glance.
const SCLASS = ['s-sp', 's-ht', 's-di', 's-cl'];
const RL: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const SUIT_NAMES = ['Spades', 'Hearts', 'Diamonds', 'Clubs'];

export function Suit({ s }: { s: number }) {
  return (
    <svg className="suit" viewBox="0 0 100 100" aria-hidden="true">
      {s === 0 && <path d="M50 4C58 20 92 38 92 60c0 14-10 22-22 22-8 0-14-4-17-9 1 10 5 17 13 23H34c8-6 12-13 13-23-3 5-9 9-17 9-12 0-22-8-22-22C8 38 42 20 50 4z" />}
      {s === 1 && <path d="M50 92C22 68 4 52 4 31 4 16 15 6 28 6c10 0 18 6 22 15 4-9 12-15 22-15 13 0 24 10 24 25 0 21-18 37-46 61z" />}
      {s === 2 && <path d="M50 3C60 20 74 36 88 50 74 64 60 80 50 97 40 80 26 64 12 50 26 36 40 20 50 3z" />}
      {s === 3 && <>
        <circle cx="50" cy="27" r="19" /><circle cx="26" cy="57" r="19" /><circle cx="74" cy="57" r="19" /><circle cx="50" cy="50" r="12" />
        <path d="M45 52c0 22-4 33-13 44h36c-9-11-13-22-13-44z" />
      </>}
    </svg>
  );
}

/** Where a card is on the picture sheet of the chosen deck (13 across, 5 down; looks.css draws it). */
export const cell = (col: number, row: number) => ({ '--c': col, '--r': row }) as CSSProperties;

export function CardFace({ code }: { code: string }) {
  const c = parseCard(code);
  return (
    <div className={`cf ${SCLASS[c.s]}`} style={cell(c.r === 14 ? 0 : c.r - 1, c.s)} aria-label={`${RL[c.r] ?? c.r} of ${SUIT_NAMES[c.s]}`}>
      <span className="cr">{RL[c.r] ?? c.r}</span>
      <span className="cs"><Suit s={c.s} /></span>
      <span className="cbig"><Suit s={c.s} /></span>
    </div>
  );
}

/** "21 cards ÷ 7 players" style helper. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
