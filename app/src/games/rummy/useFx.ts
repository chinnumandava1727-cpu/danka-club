// Everything that moves, sounds and buzzes on the Rummy table when the server reports something. Used by the live room and
// by practice, so both feel the same. Your own moves are drawn the moment you make them; the server's answer isn't drawn again.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RmEvent, RmView } from '@danka/engine';
import { cardHTML, cardShort } from '../../kit/cards';
import { HAPK, loadKitSounds, panOf, say, snd } from '../../kit/sound';
import { burst, centerOf, fly, seatAvatar, type Pt } from '../../lib/fx';
import { buzz } from '../../lib/haptics';
import { settings } from '../../lib/settings';
import { play } from '../../lib/sound';

export type Banner = { title: string; sub: string; kind: 'info' | 'joker' | 'bad' } | null;
export interface Cele { title: string; sub: string; big: boolean }
export const el = (id: string) => document.getElementById(id);
/** Moves drawn on tap, waiting for the server to confirm them. */
export const local = { draw: 0, discard: 0, show: 0, drop: 0 };
const mine = (k: keyof typeof local) => { const ok = Date.now() - local[k] < 7000; local[k] = 0; return ok; };
const seatPt = (s: number): Pt | null => centerOf(seatAvatar(s));

export function thump(id: string) { el(id)?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.07) rotate(1.2deg)' }, { transform: 'scale(1)' }], { duration: 190, easing: 'ease-out' }); }
/** A face-up card thrown onto the open pile; the slap is timed to its landing. */
export function throwCard(card: string, from: Pt | null, ms: number, w0: number, pan: number): Promise<void> {
  const to = centerOf(el('rm-open'));
  const t = settings.reduce ? 120 : ms;
  snd.slap(t, pan);
  return fly('', cardHTML(card, 62), from, to, t, { arc: 26, spin: 354 + Math.random() * 14 - 360 + 6, s0: w0 / 62, s1: 1 }).then(() => thump('rm-open'));
}

export function useFx(view: RmView | null, events: RmEvent[], tick: number, hooks: { toast: (m: string) => void; onDeal: () => void; onResult: () => void; onSorted: () => void }) {
  const [dealing, setDealing] = useState(false);
  const [landed, setLanded] = useState(0);
  const [jokerUp, setJokerUp] = useState(true);
  const [openUp, setOpenUp] = useState(true);
  /** While a card is in the air the pile still shows what was under it. */
  const [air, setAir] = useState(0);
  const [banner, setBanner] = useState<Banner>(null);
  const [cele, setCele] = useState<Cele | null>(null);
  const timers = useRef<number[]>([]);
  const bt = useRef(0);
  const later = (f: () => void, ms: number) => { timers.current.push(window.setTimeout(f, ms)); };
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  useEffect(() => { const t = setTimeout(loadKitSounds, 300); return () => { clearTimeout(t); clear(); }; }, []);
  const show = (b: NonNullable<Banner>, ms = 1900) => { setBanner(b); clearTimeout(bt.current); bt.current = window.setTimeout(() => setBanner(null), ms); };

  useLayoutEffect(() => {
    const v = view;
    if (!v) return;
    const evs = events.splice(0), you = v.you;
    const name = (i: number) => (i === you ? 'You' : v.players[i]?.name ?? '');
    const dealt = evs.some((e) => e.e === 'deal');
    let wait = 0;
    for (const e of evs) switch (e.e) {
      case 'joined': if (!e.rejoined && e.seat !== you) { play('knock'); hooks.toast(`${e.name} sat down${v.phase === 'playing' ? ' and joins the next deal' : ''}`); } break;
      case 'left': hooks.toast(`${e.name} left the table`); break;
      case 'admin': hooks.toast(e.seat === you ? 'You are the host now' : `${name(e.seat)} is the host now`); break;
      case 'setup': play('tick'); break;
      case 'call_off': hooks.toast('The host ended the game: this is the last deal'); break;
      case 'refill': if (e.seat === you) hooks.toast(`${e.coins} free coins added so you can play on`); break;
      case 'deal': {
        clear(); hooks.onDeal(); setCele(null); setBanner(null); setAir(0);
        const fast = settings.reduce, inDeal = !!v.players[you]?.inDeal, n = 13;
        setDealing(true); setLanded(0); setJokerUp(false); setOpenUp(false);
        snd.shuffle(120);
        say('deal', 200);
        el('rm-closed')?.classList.add('shuf');
        later(() => el('rm-closed')?.classList.remove('shuf'), 900);
        const lead = fast ? 200 : 950, per = fast ? 25 : 145, deck = () => centerOf(el('rm-closed'));
        for (let r = 0; r < n; r++) later(() => {
          e.order.forEach((s, k) => {
            const me = s === you;
            // everyone else gets their cards in little packets; yours arrive one by one
            if (!me && r % 3) return;
            const to = me ? centerOf(el('rm-hand')) : seatPt(s), d = k * 16;
            if (to && me) to.x += (r - 6) * 24;
            snd.deal(me ? 0 : panOf(to?.x), d);
            void fly('', cardHTML(null, 44), deck(), to, fast ? 60 : 250, { delay: d, arc: 22, spin: me ? 0 : 180, s1: me ? 1.6 : 0.6 }).then(() => { if (me) buzz(HAPK.dealt); });
          });
          later(() => setLanded(r + 1), fast ? 40 : 210);
        }, lead + r * per);
        const t1 = lead + n * per + (fast ? 60 : 260);
        later(() => { setDealing(false); setLanded(99); if (inDeal) { snd.fan(); hooks.onSorted(); } }, t1);
        later(() => { snd.deal(); void fly('', cardHTML(e.turned, 62), deck(), centerOf(el('rm-wild')), 300, { arc: 16 }).then(() => { setJokerUp(true); snd.land(); }); }, t1 + 250);
        later(() => { snd.deal(); void fly('', cardHTML(e.open, 62), deck(), centerOf(el('rm-open')), 300, { arc: 20 }).then(() => { setOpenUp(true); snd.slap(0, 0, 0.7); thump('rm-open'); }); }, t1 + 560);
        later(() => { snd.joker(); show({ kind: 'joker', title: e.wild === 'T' ? '10' : e.wild, sub: e.turned[0] === 'X' ? 'A printed Joker turned up: every Ace is a joker' : `Every ${{ A: 'Ace', T: '10', J: 'Jack', Q: 'Queen', K: 'King' }[e.wild] ?? e.wild} is a joker this deal` }, 1700); }, t1 + 950);
        wait = t1 + 1500;
        break;
      }
      case 'turn': if (e.seat === you) later(() => { snd.turn(); say('turn'); buzz(HAPK.turn); }, dealt ? wait : 380); break;
      case 'draw': {
        if (e.seat === you) { if (mine('draw') && !e.auto) break; }
        const to = e.seat === you ? centerOf(el('rm-hand')) : seatPt(e.seat), open = e.from === 'open';
        snd.draw(open, panOf(to?.x));
        void fly('', cardHTML(open ? e.card : null, 62), centerOf(el(open ? 'rm-open' : 'rm-closed')), to, 330, { arc: 24, s1: e.seat === you ? 1.2 : 0.4, spin: e.seat === you ? 0 : 20 });
        if (open && e.seat !== you) hooks.toast(`${name(e.seat)} took ${cardShort(e.card!)}`);
        break;
      }
      case 'discard': {
        if (e.seat === you && mine('discard') && !e.auto) break;
        const from = seatPt(e.seat);
        setAir((n) => n + 1);
        void throwCard(e.card, from, 340, 30, panOf(from?.x)).then(() => setAir((n) => Math.max(0, n - 1)));
        if (e.auto && e.seat === you) hooks.toast(`Time up: ${cardShort(e.card)} was discarded for you`);
        break;
      }
      case 'missed': hooks.toast(e.seat === you ? `You missed your turn (${e.count} of 3)` : `${name(e.seat)} missed the turn`); break;
      case 'drop': {
        const p = seatPt(e.seat), drawn = e.seat === you && mine('drop') && !e.auto;
        if (!drawn) { snd.drop(panOf(p?.x)); for (let k = 0; k < 5; k++) void fly('', cardHTML(null, 40), p, centerOf(el('rm-closed')), 460, { delay: k * 45, arc: 44, spin: 260 + k * 40, s1: 0.7 }); }
        if (e.seat === you) buzz(HAPK.drop);
        say('dropped', 250);
        show({ kind: 'bad', title: 'DROPPED', sub: `${name(e.seat)}: ${e.points} points${e.auto ? ' (missed turns)' : ''}` }, 1500);
        break;
      }
      case 'reshuffle': snd.shuffle(); el('rm-closed')?.classList.add('shuf'); later(() => el('rm-closed')?.classList.remove('shuf'), 900); hooks.toast('The deck ran out: the discards were shuffled into a new one'); break;
      case 'show': {
        const drawn = e.seat === you && mine('show');
        if (!drawn) void fly('', cardHTML(e.card, 62), seatPt(e.seat), centerOf(el('rm-finish')), 380, { arc: 36, s0: 0.5 });
        later(() => { snd.finish(); thump('rm-finish'); buzz(HAPK.finish); }, drawn ? 60 : 380);
        if (!e.ok) later(() => { snd.aww(); say('wrong'); show({ kind: 'bad', title: 'WRONG SHOW', sub: `${name(e.seat)}: 80 points. ${e.why}` }, 2600); if (e.seat === you) buzz(HAPK.lose); }, 950);
        break;
      }
      case 'result': {
        const r = v.result!, won = r.hands[0], bad = evs.some((x) => x.e === 'show' && !x.ok), t0 = bad ? 3000 : e.by === 'show' ? 900 : 700, meWin = e.winner === you;
        const gain = won.coins !== null ? `+${won.coins} coins` : '0 points';
        later(() => {
          setCele({ big: meWin, title: meWin ? 'YOU WIN!' : `${name(e.winner)} wins`, sub: e.by === 'show' ? `Rummy! ${gain}` : `Everyone else is out · ${gain}` });
          snd.celebrate(meWin);
          if (meWin) buzz(HAPK.win);
          if (e.by === 'show') say('rummy', 350); else if (meWin) say('youwin', 350);
          if (!meWin) burst(seatPt(e.winner), ['#F7C948', '#FFF1C2', '#B061FF'], 22);
          if (meWin && e.by === 'show') say('youwin', 2300);
        }, t0);
        later(() => { setCele(null); hooks.onResult(); }, t0 + (meWin ? 3600 : 2100));
        break;
      }
      case 'out': later(() => { say('out'); hooks.toast(e.seat === you ? `You are out with ${e.total} points` : `${name(e.seat)} is out with ${e.total} points`); }, 4600); break;
      case 'ended': break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  return { dealing, landed, jokerUp, openUp, air: air > 0, banner, cele };
}
