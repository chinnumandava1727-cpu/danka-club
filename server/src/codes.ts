import { cryptoRandInt } from '@danka/engine';

/** No 0/O, 1/I/L: codes are read out loud and typed from WhatsApp. 31^6 ≈ 887 million codes. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/**
 * Every new code carries a hint of its game, so joining asks one room server instead of all of them:
 * (sum of the letters' positions) mod 8 = 7 → Least Count, 6 → Rummy, 5 → Poker; anything else → Danka. Old codes made before the hint
 * still work: when the hinted game has no such room, every game is asked.
 */
export const codeTag = (code: string): number => [...code].reduce((a, ch) => a + CODE_ALPHABET.indexOf(ch), 0) % 8;
export type CodeGame = 'danka' | 'leastcount' | 'rummy' | 'poker';
const TAGS: Record<number, CodeGame> = { 7: 'leastcount', 6: 'rummy', 5: 'poker' };
export const gameHint = (code: string): CodeGame => TAGS[codeTag(code)] ?? 'danka';

export function generateRoomCode(game: CodeGame = 'danka'): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[cryptoRandInt(CODE_ALPHABET.length)];
    if (gameHint(code) === game) return code;
  }
}

export const normaliseCode = (raw: string): string => raw.trim().toUpperCase();
export const isValidCode = (code: string): boolean => CODE_RE.test(code);

/** Rooms that never start expire after 24 hours. */
export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
