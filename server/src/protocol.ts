import type { Action, GameEvent, LcAction, LcEvent, LcView, PkAction, PkEvent, PkView, PlayerView, RmAction, RmEvent, RmView, Tx, sessionReport } from '@danka/engine';

/** The games a room can hold. Danka rooms predate this field, so a missing value means Danka. */
export type GameKind = 'danka' | 'leastcount' | 'rummy' | 'poker';

/** Throwables from the spec (section 5.2 of the design doc). */
export const THROWABLES = ['rose', 'chai', 'fire', 'tomato', 'clap'] as const;
export type Throwable = (typeof THROWABLES)[number];

/** Table reactions in Rummy and Poker. */
export const EMOTES = ['laugh', 'wow', 'angry', 'cry', 'cool', 'clap', 'fire', 'gg'] as const;
export type Emote = (typeof EMOTES)[number];
/** Voice chat: who has the mic on and who is listening (`key` = the player's public number). */
export interface VoiceSeat { key: number; mic: boolean; listen: boolean }

/** Messages a phone sends to its room. */
export type ClientMsg =
  | { t: 'start_game' }
  | { t: 'call_off' }
  | { t: 'timer'; on: boolean }
  /** Admin: minutes in each period before Placecut (20–120). */
  | { t: 'period'; minutes: number }
  /** Well Cut 1-card game: the player on the dealer's left picks Lowest (true) or Highest (false) card wins. */
  | { t: 'choose'; low: boolean }
  | { t: 'size'; size: number }
  /** The dealer's STOP on the Well Cut timing bar: the server time at the tap (from the phone's synced clock). */
  | { t: 'cut'; at: number }
  | { t: 'deal' }
  /** `id` is a client-made unique id so a resend after a dropout is never applied twice. */
  | { t: 'act'; id: string; action: Action }
  | { t: 'loan'; id: string; amount: number }
  /** Final lending rule: ask another player (by seat) for a loan, answer one, or cancel your own. */
  | { t: 'p2p_ask'; to: number; amount: number }
  | { t: 'p2p_answer'; id: number; accept: boolean }
  | { t: 'p2p_cancel' }
  /** Admin, at the waiting room or Placecut: seat a computer player, or remove one. */
  | { t: 'add_bot' }
  | { t: 'remove_bot'; seat: number }
  | { t: 'leave' }
  | { t: 'leave_cancel' }
  | { t: 'report' }
  | { t: 'react'; to: number; kind: Throwable }
  | { t: 'chat'; text: string }
  | { t: 'ping'; c: number }
  /** Least Count: a move (declare UNDER, drop cards, pick a card). `id` makes a resend apply once. */
  | { t: 'lc_act'; id: string; action: LcAction }
  /** Least Count admin: start the tournament, or the next round after a reveal. */
  | { t: 'lc_start' }
  /** Least Count admin, before the start: the elimination limit (100/200/300/400). */
  | { t: 'limit'; limit: number }
  /* ---- Rummy and Poker (gameroom.ts) ---- */
  /** A move. `id` makes a resend after a dropout apply once. */
  | { t: 'g_act'; id: string; action: RmAction | PkAction }
  /** Host: start the game, or the next round without waiting for the clock. */
  | { t: 'g_start' }
  /** Host, before the start: seats, game type, point value (Rummy) or big blind (Poker). */
  | { t: 'g_setup'; size?: number; mode?: string; value?: number }
  | { t: 'emote'; kind: Emote }
  /** Voice chat: my mic / speaker, and set-up data for one other phone (the sound itself never passes the server). */
  | { t: 'voice_on'; mic: boolean; listen: boolean }
  | { t: 'voice'; to: number; data: unknown };

export type SessionReport = ReturnType<typeof sessionReport> & { ledger: Tx[]; code: string };

/** Messages the room sends to a phone. Every state message is personal: only that player's cards. */
export type ServerMsg =
  | { t: 'state'; seq: number; code: string; view: PlayerView; events: GameEvent[] }
  | { t: 'lc_state'; seq: number; code: string; view: LcView; events: LcEvent[] }
  | { t: 'rm_state'; seq: number; code: string; view: RmView; events: RmEvent[] }
  | { t: 'pk_state'; seq: number; code: string; view: PkView; events: PkEvent[] }
  | { t: 'emote'; from: number; kind: Emote }
  | { t: 'voice_roster'; seats: VoiceSeat[] }
  | { t: 'voice'; from: number; data: unknown }
  | { t: 'report'; report: SessionReport }
  | { t: 'react'; from: number; to: number; kind: Throwable }
  | { t: 'chat'; from: number; text: string; at: number }
  | { t: 'ack'; id: string }
  | { t: 'error'; code: string; message: string; ref?: string }
  | { t: 'pong'; c: number; s: number };

/** WebSocket close codes the app can show messages for. */
export const CLOSE = {
  REJECTED: 4000,
  REPLACED: 4001,
  LEFT: 4002,
  ROOM_CLOSED: 4003,
} as const;
