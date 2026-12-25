// Everything that moves, sounds and buzzes on the Poker table when the server reports something. What you see follows the
// story in order: chips go in, are collected, the next card turns, the winner is paid.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PkEvent, PkView } from '@danka/engine';
import { cardHTML } from '../../kit/cards';
import { HAPK, loadKitSounds, panOf, say, snd, type Line } from '../../kit/sound';
import { burst, centerOf, fly, seatAvatar, type Pt } from '../../lib/fx';
import { buzz } from '../../lib/haptics';
import { settings } from '../../lib/settings';
import { play } from '../../lib/sound';
import { chipHTML } from './chips';

export type Banner = { title: string; sub: string; kind: 'info' | 'bad' } | null;
export interface Cele { title: string; sub: string; big: boolean }
const el = (id: string) => document.getElementById(id);
export const seatPt = (s: number): Pt | null => centerOf(seatAvatar(s));
export const betPt = (s: number): Pt | null => centerOf(document.querySelector(`[data-bet="${s}"]`));
/** My own move, drawn when I make it; the server's confirmation isn't drawn again. */
export const local = { at: 0 };
const mine = () => { const ok = Date.now() - local.at < 7000; local.at = 0; return ok; };
export function moveChips(from: Pt | null, to: Pt | null, amount: number, o: { delay?: number; ms?: number; n?: number } = {}): Promise<void> {
  const n = o.n ?? 1, js: Promise<void>[] = [];
  for (let k = 0; k < n; k++) js.push(fly('', chipHTML(amount), from && { x: from.x + (k % 2 ? 7 : -7) * Math.min(1, k), y: from.y + (k % 3) * 4 }, to && { x: to.x + (k % 2 ? 6 : -6) * Math.min(1, k), y: to.y }, o.ms ?? 330, { delay: (o.delay ?? 0) + k * 45, arc: 22 }));
  return Promise.all(js).then(() => {});
}
const HAND_LINE: Record<number, Line> = { 2: 'twopair', 3: 'trips', 4: 'straight', 5: 'flush', 6: 'fullhouse', 7: 'quads', 8: 'sflush', 9: 'royal' };

export function useFx(view: PkView | null, events: PkEvent[], tick: number, hooks: { toast: (m: string) => void; onHand: () => void; onEnd: () => void }) {
  /** Seats whose chips are still in the air (their bet isn't shown yet). */
  const [inAir, setInAir] = useState<number[]>([]);
  /** Bets shown while they are being swept into the pot (seat → amount). */
  const [sweep, setSweep] = useState<Record<number, number> | null>(null);
  const [board, setBoard] = useState<number | null>(null);
  /** Hole cards already dealt, per seat (null = all). */
  const [holes, setHoles] = useState<number | null>(null);
  const [paid, setPaid] = useState(true);
  const [reveal, setReveal] = useState(true);
  const [potHold, setPotHold] = useState<number | null>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [cele, setCele] = useState<Cele | null>(null);
  const prev = useRef<PkView | null>(null);
  const timers = useRef<number[]>([]);
  const bt = useRef(0);
  const later = (f: () => void, ms: number) => { timers.current.push(window.setTimeout(f, ms)); };
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  useEffect(() => { const t = setTimeout(loadKitSounds, 300); return () => { clearTimeout(t); clear(); }; }, []);
  const show = (b: NonNullable<Banner>, ms = 1500) => { setBanner(b); clearTimeout(bt.current); bt.current = window.setTimeout(() => setBanner(null), ms); };

  useLayoutEffect(() => {
    const v = view;
    if (!v) return;
    const evs = events.splice(0), you = v.you, was = prev.current;
    prev.current = v;
    const name = (i: number) => (i === you ? 'You' : v.players[i]?.name ?? '');
    let t = 0; // the clock of this batch: each thing starts when the one before has been seen
    const pot = () => centerOf(el('pk-pot'));
    // a fresh start (joined or reconnected): show the table as it is
    if (!was || evs.some((e) => e.e === 'hand')) { clear(); setInAir([]); setSweep(null); setBoard(null); setHoles(null); setPaid(true); setReveal(true); setPotHold(null); setCele(null); }
    const bets: Record<number, number> = {};
    was?.players.forEach((p, i) => { if (p.bet) bets[i] = p.bet; });
    for (const e of evs) switch (e.e) {
      case 'joined': if (!e.rejoined && e.seat !== you) { play('knock'); hooks.toast(`${e.name} sat down${v.phase === 'playing' ? ' and joins the next hand' : ''}`); } break;
      case 'left': hooks.toast(`${e.name} left the table`); break;
      case 'admin': hooks.toast(e.seat === you ? 'You are the host now' : `${name(e.seat)} is the host now`); break;
      case 'setup': play('tick'); break;
      case 'call_off': hooks.toast('The host ended the game: this is the last hand'); break;
      case 'refill': snd.chips(); hooks.toast(`${name(e.seat)} took ${e.chips.toLocaleString('en-IN')} free chips`); break;
      case 'sitout': if (e.seat === you || !e.auto) hooks.toast(e.seat === you ? (e.on ? 'You are sitting out. Tap “I’m back” to play' : 'You are back in from the next hand') : `${name(e.seat)} ${e.on ? 'is sitting out' : 'is back'}`); break;
      case 'hand': {
        hooks.onHand();
        for (const k of Object.keys(bets)) delete bets[Number(k)];
        const fast = settings.reduce, from = centerOf(el('pk-pot'));
        setHoles(0); setInAir([e.sb, e.bb]);
        snd.shuffle(0);
        if (e.levelUp) { say('hurry'); show({ kind: 'info', title: `Blinds ${e.blinds[0]} / ${e.blinds[1]}`, sub: 'The blinds went up' }, 1700); }
        else if (e.hand === 1) say('start', 100);
        [e.sb, e.bb].forEach((s, k) => later(() => { snd.chips(260, panOf(seatPt(s)?.x), 0.7); void moveChips(seatPt(s), betPt(s), e.blinds[k]).then(() => setInAir((a) => a.filter((x) => x !== s))); }, 120 + k * 170));
        const lead = fast ? 100 : 620, per = fast ? 20 : Math.min(110, 900 / (e.order.length * 2));
        e.order.concat(e.order).forEach((s, k) => later(() => {
          const me = s === you, to = me ? centerOf(el('pk-hole')) : seatPt(s);
          snd.deal(panOf(to?.x));
          void fly('', cardHTML(null, me ? 58 : 26, 'blue'), from, to && { x: to.x + (me ? (k >= e.order.length ? 16 : -16) : 0), y: to.y }, fast ? 60 : 260, { arc: 18, spin: 180 }).then(() => { setHoles(k + 1); if (me) { buzz(HAPK.dealt); if (k >= e.order.length) snd.fan(); } });
        }, lead + k * per));
        t = lead + e.order.length * 2 * per + 320;
        later(() => setHoles(null), t);
        break;
      }
      case 'act': {
        const p = seatPt(e.seat), pan = panOf(p?.x), drawn = e.seat === you && !e.auto && mine();
        if (e.act === 'fold') {
          if (!drawn) { snd.fold(pan, 0.8); const c = centerOf(el('pk-pot')); for (let k = 0; k < 2; k++) void fly('', cardHTML(null, e.seat === you ? 50 : 26, 'blue'), e.seat === you ? centerOf(el('pk-hole')) : p, c, 380, { delay: k * 50, arc: 26, spin: 200 + k * 60, s1: 0.5 }); }
          if (e.auto && e.seat === you) hooks.toast('Time up: you folded');
        } else if (e.act === 'check') { if (!drawn) snd.knock(pan); if (e.seat !== you) seatAvatar(e.seat)?.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(4px)' }, { transform: 'translateY(0)' }, { transform: 'translateY(4px)' }, { transform: 'translateY(0)' }], { duration: 300 }); if (e.auto && e.seat === you) hooks.toast('Time up: you checked'); }
        else {
          bets[e.seat] = e.bet;
          if (!drawn) {
            setInAir((a) => [...a, e.seat]);
            if (e.act === 'allin') snd.allin(pan); else snd.chips(270, pan);
            void moveChips(p, betPt(e.seat), e.put, { n: e.act === 'allin' ? 4 : e.put > v.blinds[1] * 6 ? 2 : 1 }).then(() => setInAir((a) => a.filter((x) => x !== e.seat)));
          }
          if (e.act === 'allin') { say('allin'); show({ kind: 'info', title: 'ALL IN!', sub: `${name(e.seat)} ${e.seat === you ? 'push' : 'pushes'} ${e.put.toLocaleString('en-IN')}` }, 1300); buzz(e.seat === you ? HAPK.allin : HAPK.chips); }
        }
        t = 420;
        break;
      }
      case 'refund': { const s = e.seat, a = e.amount; bets[s] = Math.max(0, (bets[s] ?? 0) - a); later(() => { void moveChips(betPt(s), seatPt(s), a, { ms: 300 }); snd.chips(0, 0, 0.5); }, t); break; }
      case 'collect': {
        const snap = { ...bets };
        setSweep(snap);
        later(() => {
          snd.collect();
          for (const [s, a] of Object.entries(snap)) if (a) void moveChips(betPt(Number(s)), pot(), a, { ms: 360 });
          setSweep(null);
        }, t);
        for (const k of Object.keys(bets)) delete bets[Number(k)];
        t += 430;
        break;
      }
      case 'faceup': later(() => { say('showdown', 900); snd.fan(); }, t); t += 500; break;
      case 'street': {
        const before = v.board.length - e.cards.length;
        setBoard(before);
        e.cards.forEach((_, k) => later(() => { setBoard(before + k + 1); snd.street(); snd.slap(190, 0, 0.55); buzz(HAPK.dealt); }, t + 60 + k * 190));
        t += 60 + e.cards.length * 190 + 260;
        if (v.phase === 'runout') later(() => snd.heart(), t);
        later(() => setBoard(null), t);
        break;
      }
      case 'turn': if (e.seat === you) later(() => { snd.turn(); say('turn'); buzz(HAPK.turn); }, t + 60); break;
      case 'show': snd.fan(); break;
      case 'result': {
        const r = v.result!, total = r.pots.reduce((a, p) => a + p.amount, 0), meWon = r.won[you] ?? 0, sd = e.by === 'showdown';
        setPaid(false); setPotHold(total); setReveal(false);
        const t1 = t + (sd ? 250 : 120);
        if (sd) later(() => { setReveal(true); snd.fan(); if (was?.phase === 'playing') say('showdown'); }, t1);
        const t2 = t1 + (sd ? 1500 : 200), line = HAND_LINE[e.category];
        const topName = r.hands.find((h) => h.seat === e.top)?.name;
        later(() => {
          setPotHold(null); setPaid(true);
          snd.payout(0, panOf(seatPt(e.top)?.x));
          for (const [s, a] of Object.entries(r.won)) void moveChips(pot(), seatPt(Number(s)), a, { n: a > v.blinds[1] * 8 ? 5 : 2, ms: 480 });
          const big = meWon > 0 && (sd || total >= v.blinds[1] * 12);
          if (meWon) { setCele({ big, title: big ? 'YOU WIN!' : 'You win', sub: `${topName ? `${topName} · ` : ''}+${meWon.toLocaleString('en-IN')}` }); snd.celebrate(big); buzz(HAPK.win); }
          else { setCele({ big: false, title: `${name(e.top)} wins`, sub: `${topName ? `${topName} · ` : ''}${(r.won[e.top] ?? 0).toLocaleString('en-IN')}` }); burst(seatPt(e.top), ['#F7C948', '#FFF1C2', '#E5484D'], 20); if (sd && was?.players[you]?.inHand && !was.players[you].folded) { snd.aww(200); buzz(HAPK.lose); } }
          if (sd && line) say(line, 250); else if (total >= v.blinds[1] * 40) say('bigpot', 250); else if (meWon && big) say('youwin', 300);
          if (sd && line && meWon) say('youwin', 1900);
        }, t2);
        later(() => setCele(null), t2 + (meWon && sd ? 3400 : 1900));
        break;
      }
      case 'bust': later(() => { say('out'); hooks.toast(e.seat === you ? `You finished in place ${e.place}` : `${name(e.seat)} is knocked out (place ${e.place})`); }, 4200); break;
      case 'ended': later(() => hooks.onEnd(), evs.some((x) => x.e === 'result') ? 6200 : 100); break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  return { inAir, sweep, board, holes, paid, reveal, potHold, banner, cele };
}
export type FxState = ReturnType<typeof useFx>;
