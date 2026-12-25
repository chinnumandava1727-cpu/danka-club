import {
  type PkAction, type PkEvent, type PkState, isBotUid, pkAct, pkAgain, pkCallOff, pkCreate, pkDeck, pkJoin, pkJoinable, pkLeave, pkNewBot, pkNextBotTask, pkOnBoard, pkOnTurnTimeout, pkReady,
  pkRemovePlayer, pkResume, pkRunBot, pkSetConnected, pkSetup, pkStartHand, pkViewFor,
} from '@danka/engine';
import { GameRoom, type Rules } from './gameroom';
import type { StatHit } from './stats';

/** One instance per Poker room code. Everything except the rules themselves is in gameroom.ts. */
export class PokerRoom extends GameRoom<PkState, PkEvent> {
  protected rules: Rules<PkState, PkEvent> = {
    kind: 'poker', version: 1, stateType: 'pk_state', deck: pkDeck,
    create: ({ uid, name, avatar, now, body }) => pkCreate({ admin: { uid, name, avatar }, now, tableSize: body.seats, mode: body.mode, blind: body.value }),
    join: pkJoin, joinable: pkJoinable, setConnected: pkSetConnected,
    act: (s, uid, a, now) => pkAct(s, uid, a as PkAction, now),
    setup: (s, uid, o) => pkSetup(s, uid, { size: o.size, mode: o.mode, blind: o.value }),
    start: pkStartHand, ready: pkReady,
    callOff: pkCallOff, again: pkAgain, leave: pkLeave, remove: pkRemovePlayer,
    timeout: (s, now) => (s.deadline?.kind === 'board' ? pkOnBoard(s, now) : pkOnTurnTimeout(s, now)),
    resume: pkResume, arm: () => {}, view: pkViewFor, newBot: pkNewBot,
    botTask: (s, now, pace) => pkNextBotTask(s, now, Math.random, pace),
    runBot: (s, uid, now) => pkRunBot(s, uid, now),
    round: (s) => s.hand,
    hits: (events, s) => events.flatMap((e): StatHit[] => {
      if (e.e === 'hand' && e.hand === 1) return [{ game: 'poker', metric: 'rooms_started' }];
      if (e.e === 'result') return [{ game: 'poker', metric: 'games_played' }];
      if (e.e === 'ended') return [{ game: 'poker', metric: 'tournaments_finished' }];
      const uid = e.e === 'joined' && !e.rejoined ? s.players[e.seat]?.uid : null;
      return uid && !isBotUid(uid) ? [{ game: 'poker', metric: 'joins', uid }] : [];
    }),
  };
}
