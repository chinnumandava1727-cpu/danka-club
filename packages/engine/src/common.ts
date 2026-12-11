/**
 * Shared by every game in DANKA CLUB. Nothing game-specific belongs here: each game's rules live in its own file
 * (danka.ts + hands.ts + rules.ts + bots.ts for Danka, leastcount.ts for Least Count) and never import each other
 * (scripts/check-isolation.mjs enforces it).
 */

/** A move the rules refuse. `code` is stable for the app; `message` is shown to the player. */
export class GameError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

/** Computer players' ids start with this. */
export const BOT_PREFIX = 'cpu:';
export const isBotUid = (uid: string) => uid.startsWith(BOT_PREFIX);
