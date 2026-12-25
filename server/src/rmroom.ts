import {
  type RmAction, type RmEvent, type RmState, isBotUid, rmAct, rmAgain, rmArm, rmCallOff, rmCanStart, rmCreate, rmDeck, rmJoin, rmJoinable, rmLeave, rmNewBot, rmNextBotTask, rmOnTurnTimeout,
  rmRemovePlayer, rmResume, rmRunBot, rmSetConnected, rmSetup, rmStartDeal, rmViewFor,
} from '@danka/engine';
import { GameRoom, type Rules } from './gameroom';
import type { StatHit } from './stats';

/** One instance per Rummy room code. Everything except the rules themselves is in gameroom.ts. */
export class RummyRoom extends GameRoom<RmState, RmEvent> {
  protected rules: Rules<RmState, RmEvent> = {
    kind: 'rummy', version: 1, stateType: 'rm_state', deck: rmDeck,
    create: ({ uid, name, avatar, now, body }) => rmCreate({ admin: { uid, name, avatar }, now, tableSize: body.seats, mode: body.mode, pointValue: body.value }),
    join: rmJoin, joinable: rmJoinable, setConnected: rmSetConnected,
    act: (s, uid, a, now) => rmAct(s, uid, a as RmAction, now),
    setup: (s, uid, o) => rmSetup(s, uid, { size: o.size, mode: o.mode, pointValue: o.value }),
    start: rmStartDeal, ready: (s) => s.phase === 'reveal' && rmCanStart(s, s.adminUid),
    callOff: rmCallOff, again: rmAgain, leave: rmLeave, remove: rmRemovePlayer, timeout: rmOnTurnTimeout, resume: rmResume, arm: rmArm, view: rmViewFor, newBot: rmNewBot,
    botTask: (s, now, pace) => rmNextBotTask(s, now, Math.random, pace),
    runBot: (s, uid, now) => rmRunBot(s, uid, now),
    round: (s) => s.deal,
    hits: (events, s) => events.flatMap((e): StatHit[] => {
      if (e.e === 'deal' && e.deal === 1) return [{ game: 'rummy', metric: 'rooms_started' }];
      if (e.e === 'result') return [{ game: 'rummy', metric: 'games_played' }];
      if (e.e === 'ended') return [{ game: 'rummy', metric: 'tournaments_finished' }];
      const uid = e.e === 'joined' && !e.rejoined ? s.players[e.seat]?.uid : null;
      return uid && !isBotUid(uid) ? [{ game: 'rummy', metric: 'joins', uid }] : [];
    }),
  };
}
