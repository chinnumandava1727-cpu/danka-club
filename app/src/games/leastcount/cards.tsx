// Least Count card helpers: values, names, sorting, and how a card is drawn on this game's table.
import { CardFace, cell } from '../../lib/cards';

export const COLORS = ['#F4A300', '#81B29A', '#E07A5F', '#F2CC8F', '#B8A1D9', '#6FB7E0'];
export const colorOf = (i: number) => COLORS[i % COLORS.length];
export const ini = (name: string) => name.replace(/\(CPU\)/, '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?';

export const isJoker = (c: string) => c[0] === 'X';
export const rankOf = (c: string) => (isJoker(c) ? 'X' : c.slice(0, -1));
const ORDER: Record<string, number> = { X: 0, A: 1, T: 10, J: 11, Q: 12, K: 13 };
const rankNo = (c: string) => ORDER[rankOf(c)] ?? Number(rankOf(c));
/** A card's points this round: printed Jokers and the number joker's rank are 0. */
export const pts = (c: string, jr: string | null = null) =>
  isJoker(c) || (jr !== null && rankOf(c) === jr) ? 0 : rankOf(c) === 'A' ? 1 : 'TJQK'.includes(rankOf(c)) ? 10 : Number(rankOf(c));
export const rankLabel = (r: string) => (r === 'T' ? '10' : r);
const RANK_WORD: Record<string, [string, string]> = {
  X: ['Joker', 'Jokers'], A: ['Ace', 'Aces'], T: ['10', '10s'], J: ['Jack', 'Jacks'], Q: ['Queen', 'Queens'], K: ['King', 'Kings'],
};
export const rankWord = (r: string, n: number) => (RANK_WORD[r] ? RANK_WORD[r][n === 1 ? 0 : 1] : n === 1 ? r : `${r}s`);
const SUIT_CH = ['♠', '♥', '♦', '♣'];
export const short = (c: string) => (isJoker(c) ? 'Joker' : `${rankOf(c) === 'T' ? '10' : rankOf(c)}${SUIT_CH['shdc'.indexOf(c.slice(-1))]}`);
/** Sorted so equal ranks sit together (easy to drop a pair): Jokers and number jokers first, then Aces, 2 … K. */
export const sortHand = (h: string[], jr: string | null = null) => {
  const key = (c: string) => (jr !== null && rankOf(c) === jr ? -1 : rankNo(c));
  return h.slice().sort((a, b) => key(a) - key(b) || a.localeCompare(b));
};

export type CardSize = 'xs' | 'sm' | 'md' | 'lg';

export function LcCard({ code, size = 'md', className = '', wild = false }: { code: string; size?: CardSize; className?: string; wild?: boolean }) {
  return (
    <div className={`lcc ${size} ${className}${wild ? ' wild' : ''}`}>
      {isJoker(code)
        ? <div className="cf jkr" style={cell(0, 4)} aria-label="Joker"><span className="jk-star">★</span><span className="jk-word">JOKER</span><span className="jk-zero">0</span></div>
        : <CardFace code={code} />}
      {wild && <span className="wild-0" aria-label="number joker, 0 points">0</span>}
    </div>
  );
}

/** A face-up card for the flying animation layer (plain HTML: the layer sits outside React). Wrapped in the game's root class. */
const SUIT_PATH = [
  '<path d="M50 4C58 20 92 38 92 60c0 14-10 22-22 22-8 0-14-4-17-9 1 10 5 17 13 23H34c8-6 12-13 13-23-3 5-9 9-17 9-12 0-22-8-22-22C8 38 42 20 50 4z"/>',
  '<path d="M50 92C22 68 4 52 4 31 4 16 15 6 28 6c10 0 18 6 22 15 4-9 12-15 22-15 13 0 24 10 24 25 0 21-18 37-46 61z"/>',
  '<path d="M50 3C60 20 74 36 88 50 74 64 60 80 50 97 40 80 26 64 12 50 26 36 40 20 50 3z"/>',
  '<circle cx="50" cy="27" r="19"/><circle cx="26" cy="57" r="19"/><circle cx="74" cy="57" r="19"/><circle cx="50" cy="50" r="12"/><path d="M45 52c0 22-4 33-13 44h36c-9-11-13-22-13-44z"/>',
];
export function faceHTML(c: string): string {
  if (isJoker(c)) return '<div class="g-leastcount"><div class="lcc sm"><div class="cf jkr" style="--c:0;--r:4"><span class="jk-star">★</span><span class="jk-word">JOKER</span><span class="jk-zero">0</span></div></div></div>';
  const s = 'shdc'.indexOf(c.slice(-1));
  const r = rankOf(c) === 'T' ? '10' : rankOf(c);
  const svg = `<svg class="suit" viewBox="0 0 100 100">${SUIT_PATH[s]}</svg>`;
  return `<div class="g-leastcount"><div class="lcc sm"><div class="cf ${['s-sp', 's-ht', 's-di', 's-cl'][s]}" style="--c:${'A23456789TJQK'.indexOf(rankOf(c))};--r:${s}"><span class="cr">${r}</span><span class="cs">${svg}</span><span class="cbig">${svg}</span></div></div></div>`;
}
