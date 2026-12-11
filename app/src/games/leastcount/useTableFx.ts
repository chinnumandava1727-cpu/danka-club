// What happens on screen, in the speaker and in the hand when the table changes: deals, drops, picks, the joker,
// UNDER and results. Used by the live room and by Training, so both feel exactly the same.
import { useEffect, useRef, useState } from 'react';
import type { LcEvent, LcView } from '@danka/engine';
import { play } from '../../lib/sound';
import { buzz } from '../../lib/haptics';
import { settings } from '../../lib/settings';
import { burst, centerOf, fly, seatAvatar, seatMinis } from '../../lib/fx';
import { frame } from '../../lib/tableFrame';
import { faceHTML, isJoker, rankLabel, rankWord, short } from './cards';
import { LC_HAP, loadLcSounds, panOf, recentLocal, sfx } from './sfx';

export type Banner = { title: string; sub: string; kind: 'good' | 'bad' | 'info' } | null;

const byId = (id: string) => document.getElementById(id);
const panAt = (el: Element | null) => panOf(centerOf(el)?.x, frame.W);

export function lcBubble(seat: number, text: string) {
  const b = document.querySelector(`[data-seat="${seat}"] .lc-bubble`) as (HTMLElement & { _t?: number }) | null;
  if (!b) return;
  b.textContent = text;
  b.classList.add('show');
  clearTimeout(b._t);
  b._t = window.setTimeout(() => b.classList.remove('show'), 1900);
}

function shuffleAnim() {
  const d = byId('lc-deck-pile');
  if (!d) return;
  d.classList.remove('shuf');
  void d.offsetWidth;
  d.classList.add('shuf');
  setTimeout(() => d.classList.remove('shuf'), 900);
}

export interface FxHooks {
  toast: (msg: string) => void;
  /** The round's result is ready to show. */
  onResult: () => void;
  /** A new round started (close the previous result). */
  onRound: () => void;
  now: () => number;
}

/** Feed it every state change (view + its events). Returns whether the deal animation is running and how far it got. */
export function useTableFx(view: LcView | null, events: LcEvent[], tick: number, hooks: FxHooks) {
  const [dealing, setDealing] = useState(false);
  const [landed, setLanded] = useState(0);
  const [banner, setBanner] = useState<Banner>(null);
  const bannerTimer = useRef(0);
  const dealingRef = useRef(false);
  /** result / knocked-out / tournament-end pop-ups waiting to show; dropped when a new round starts so nothing from
   *  the old round can open over the new table */
  const roundTimers = useRef<number[]>([]);
  const later = (fn: () => void, ms: number) => { roundTimers.current.push(window.setTimeout(fn, ms)); };
  dealingRef.current = dealing;

  // card sounds load just after the table is up, so they never compete with joining on a slow connection
  useEffect(() => { const t = setTimeout(loadLcSounds, 1200); return () => clearTimeout(t); }, []);

  useEffect(() => () => roundTimers.current.forEach(clearTimeout), []);

  const showBanner = (b: NonNullable<Banner>, ms = 2400) => {
    setBanner(b);
    clearTimeout(bannerTimer.current);
    bannerTimer.current = window.setTimeout(() => setBanner(null), settings.reduce ? 1400 : ms);
  };

  useEffect(() => {
    const v = view;
    if (!v) return;
    const evs = events.splice(0);
    const you = v.you;
    const name = (i: number) => (i === you ? 'You' : v.players[i]?.name ?? '');
    const handEl = () => byId('lc-hand');
    const deck = () => byId('lc-deck-pile');
    const openEl = () => byId('lc-open-pile');
    let dealEnds = 0;
    for (const e of evs) {
      switch (e.e) {
        case 'joined': if (!e.rejoined && e.seat !== you) { play('knock'); buzz(LC_HAP.tick); hooks.toast(`${e.name} joined the table`); } break;
        case 'left': if (e.seat !== you) hooks.toast(`${e.name} left the tournament`); break;
        case 'limit': case 'size': play('tick'); break;
        case 'timer': hooks.toast(`The admin switched the turn timer ${e.on ? `on (${v.rules.turnSeconds} s)` : 'off'}`); break;
        case 'call_off': hooks.toast('The admin called off the tournament. It ends after this round.'); break;
        case 'round':
          roundTimers.current.forEach(clearTimeout); roundTimers.current = [];
          hooks.onRound();
          sfx.round();
          buzz(LC_HAP.tick);
          showBanner({ kind: 'info', title: `ROUND ${e.round}`, sub: `${name(e.dealer)} ${e.dealer === you ? 'deal' : 'deals'} · ${v.rules.cardsEach} cards each` }, 1700);
          break;
        case 'deal': {
          setDealing(true); setLanded(0);
          const lead = settings.reduce ? 0 : 1000;
          setTimeout(() => { shuffleAnim(); sfx.shuffle(); }, settings.reduce ? 0 : 250);
          const per = settings.reduce ? 10 : 46, fly1 = settings.reduce ? 60 : 240, gap = settings.reduce ? 10 : 40;
          let t = lead;
          for (let r = 0; r < e.cardsEach; r++) {
            const st = t;
            e.order.forEach((s, k) => {
              const delay = st + k * per;
              const target = s === you ? centerOf(handEl()) : centerOf(seatMinis(s));
              sfx.deal(s === you ? 0 : panAt(seatMinis(s)), delay);
              fly('fly-card back', '', centerOf(deck()), target, fly1, { delay, arc: 24, spin: s === you ? 0 : 160, s1: s === you ? 1.3 : 0.5 })
                .then(() => { if (s === you) buzz(LC_HAP.dealt); });
            });
            t = st + e.order.length * per + fly1;
            setTimeout(() => setLanded(r + 1), t);
            t += gap;
          }
          // the number joker is turned up under the deck, then the first open card
          setTimeout(() => { sfx.deal(0); fly('', faceHTML(e.joker), centerOf(deck()), centerOf(byId('lc-wild')), 320, { arc: 18 }).then(() => sfx.drop()); }, t);
          setTimeout(() => { sfx.deal(0.3); fly('', faceHTML(e.open), centerOf(deck()), centerOf(openEl()), 320, { arc: 22 }).then(() => sfx.drop()); }, t + 300);
          setTimeout(() => {
            play('chime');
            buzz(LC_HAP.match);
            showBanner({ kind: 'good', title: `JOKER  ${rankLabel(e.jokerRank)}`, sub: isJoker(e.joker) ? 'A printed Joker was turned up, so every Ace is 0 points this round' : `Every ${rankWord(e.jokerRank, 1)} is 0 points this round` }, 2300);
          }, t + 700);
          t += 300;
          setTimeout(() => setDealing(false), t + 360);
          dealEnds = t + 360;
          break;
        }
        case 'turn':
          if (e.seat === you) setTimeout(() => { play('chime'); buzz(LC_HAP.turn); }, dealEnds);
          break;
        case 'discard': {
          const drawn = e.seat === you && !e.auto && recentLocal('dropAt'); // already flown when you tapped DROP
          if (!drawn) {
            const from = e.seat === you ? centerOf(handEl()) : centerOf(seatAvatar(e.seat));
            const to = centerOf(byId('lc-pending') ?? openEl());
            e.cards.forEach((c, k) => fly('', faceHTML(c), from, to, 330, { delay: k * 80, arc: 34, spin: k * 9 - 9 }));
            setTimeout(() => sfx.drop(e.cards.length), 260);
          }
          if (e.auto && e.seat === you && v.timerOn) hooks.toast('Time up! Your highest card was dropped for you');
          if (e.seat === you && !drawn) buzz(LC_HAP.drop);
          if (e.triple) {
            if (e.seat === you) hooks.toast('Three of a kind: you must pick from the closed deck');
            else lcBubble(e.seat, 'Three of a kind!');
            play('chime');
          } else if (e.matched) {
            lcBubble(e.seat, 'Matched! No pickup');
            setTimeout(() => play('fanfare', false), 300);
            if (e.seat === you) buzz(LC_HAP.match);
          } else if (e.auto) lcBubble(e.seat, 'Time up');
          break;
        }
        case 'pick': {
          if (e.seat === you && !e.auto && recentLocal('pickAt')) break; // already drawn when you tapped
          const to = e.seat === you ? centerOf(handEl()) : centerOf(seatMinis(e.seat));
          const open = e.from === 'open';
          const src = open ? centerOf(openEl()) : centerOf(deck());
          sfx.pick(open, e.seat === you ? 0 : panAt(seatMinis(e.seat)));
          fly(open && e.card ? '' : 'fly-card back', open && e.card ? faceHTML(e.card) : '', src, to, 360, { arc: 26, s1: e.seat === you ? 1.2 : 0.6 })
            .then(() => { if (e.seat === you) { sfx.land(); buzz(LC_HAP.pick); } });
          if (e.seat !== you) lcBubble(e.seat, open ? `Took ${short(e.card ?? '')}` : 'From the deck');
          break;
        }
        case 'reshuffle': shuffleAnim(); sfx.shuffle(); hooks.toast('The closed deck ran out: the open pile was shuffled into a new deck'); break;
        case 'declare': {
          play('drum'); buzz(LC_HAP.under);
          showBanner({ kind: 'info', title: 'UNDER!', sub: `${name(e.seat)} ${e.seat === you ? 'declare' : 'declares'} with ${e.points} point${e.points === 1 ? '' : 's'} · all cards are shown` }, 2000);
          break;
        }
        case 'result': {
          const ok = e.success;
          later(() => {
            if (ok) { play('fanfare', true); buzz(e.caller === you ? LC_HAP.win : LC_HAP.tick); burst(centerOf(seatAvatar(e.caller)), ['#F4B63F', '#FFF3D6', '#E9D5A1', '#C8963E'], 24); }
            else { play('lose'); buzz(LC_HAP.lose); }
            hooks.onResult();
          }, settings.reduce ? 600 : 2000);
          break;
        }
        case 'out': later(() => hooks.toast(e.seat === you ? `You are out: ${e.total} points reached the limit` : `${v.players[e.seat]?.name} is out with ${e.total} points`), 2600); break;
        case 'ended': later(() => { play('fanfare', true); buzz(LC_HAP.win); }, 2400); break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  /* your turn: a reminder every 12 s, three times */
  const myTurn = !!view && view.phase === 'playing' && view.turn === view.you;
  const turnKey = myTurn ? `${view!.round}:${view!.turn}:${view!.step}:${view!.closedCount}:${view!.openCount}` : '';
  useEffect(() => {
    if (!turnKey || dealing || view?.timerOn) return; // with the turn timer on, the alarm does the reminding
    let n = 0;
    const id = setInterval(() => { if (++n > 3) return clearInterval(id); play('chime'); buzz(LC_HAP.nudge); }, 12_000);
    return () => clearInterval(id);
  }, [turnKey, dealing]);

  /* turn timer: ring shrinks round the player's avatar; seconds badge in the last 10 s;
     on your own turn a "hurry" chime at 10 s and an alarm bell every second for the last 5 */
  useEffect(() => {
    if (!view || view.phase !== 'playing' || !view.deadline || view.turn < 0 || dealing) return;
    const C = 2 * Math.PI * 28, total = view.rules.turnSeconds * 1000, at = view.deadline.at, turn = view.turn, mine = turn === view.you;
    const q = (sel: string) => document.querySelector(`[data-seat="${turn}"] ${sel}`) as HTMLElement | null;
    let raf = 0, lastSec = -1;
    const loop = () => {
      const rem = Math.max(0, at - hooks.now()), sec = Math.ceil(rem / 1000);
      const fg = q('.lc-ring .fg') as unknown as SVGCircleElement | null, badge = q('.lc-secs'), seat = document.querySelector(`[data-seat="${turn}"]`);
      if (fg) { fg.style.strokeDasharray = String(C); fg.style.strokeDashoffset = String(C * (1 - rem / total)); fg.classList.toggle('low', rem < 5000); }
      if (badge) { badge.textContent = String(sec); badge.classList.toggle('on', rem > 0 && rem <= 10_000); badge.classList.toggle('low', rem > 0 && rem <= 5000); }
      seat?.classList.toggle('alarm', rem > 0 && rem <= 5000);
      if (mine && sec !== lastSec && rem > 0) {
        if (sec === 10) { play('chime'); buzz(LC_HAP.hurry); }
        else if (sec <= 5) { play('alarm', 6 - sec); buzz(LC_HAP.alarm); }
      }
      lastSec = sec;
      if (rem > 0) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      const fg = q('.lc-ring .fg') as unknown as SVGCircleElement | null, badge = q('.lc-secs');
      if (fg) { fg.style.strokeDasharray = ''; fg.style.strokeDashoffset = ''; fg.classList.remove('low'); }
      if (badge) badge.classList.remove('on', 'low');
      document.querySelector(`[data-seat="${turn}"]`)?.classList.remove('alarm');
    };
  }, [view?.turn, view?.deadline?.at, view?.phase, dealing]); // eslint-disable-line react-hooks/exhaustive-deps

  return { dealing, landed, banner };
}
