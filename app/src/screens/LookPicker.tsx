// "Table & cards": pick a table and a deck by looking at them. One tap (or a swipe on the big picture) and it is in use,
// in every game, at once, even in the middle of a round. Works upright and inside the sideways tables.
import { useRef, useState } from 'react';
import { DECKS, TABLES, lookGame, pickLook, useLook, type LookId } from '../lib/looks';
import { settings } from '../lib/settings';
import { buzz, HAP } from '../lib/haptics';
import { play } from '../lib/sound';
import { toLocal } from '../lib/tableFrame';
import { Icon } from './Icon';

/** The button that opens it, showing the look in use. */
export function LookButton({ onClick }: { onClick: () => void }) {
  const { table, deck } = useLook();
  return (
    <button className="look-open" onClick={() => { play('tap'); buzz(HAP.tick); onClick(); }}>
      <span className="pic"><img src={`/art/pick-table-${table}.webp`} alt="" /><img src={`/art/pick-deck-${deck}.webp`} alt="" /></span>
      <span><b>Table &amp; cards</b><small>5 tables and 5 card styles</small></span><Icon name="chevron" />
    </button>
  );
}

export function LookPicker({ onClose }: { onClose: () => void }) {
  const now = useLook();
  const [tab, setTab] = useState<'table' | 'deck'>('table');
  const [dir, setDir] = useState(1);
  const list = tab === 'table' ? TABLES : DECKS;
  // on the first page nothing is marked until something was picked: each game still has its own look
  const own = !settings[tab] && !lookGame();
  const at = Math.max(0, list.findIndex((x) => x.id === now[tab])), it = list[at];
  const pick = (id: LookId, d?: number) => {
    if (id === now[tab] && !own) return;
    setDir(d ?? (list.findIndex((x) => x.id === id) >= at ? 1 : -1));
    play('chime'); buzz(HAP.click);
    pickLook({ [tab]: id });
  };
  const step = (d: number) => pick(list[(at + d + list.length) % list.length].id, d);
  const down = useRef<{ x: number; id: number } | null>(null);
  return (
    <div className="look" role="dialog" aria-label="Table and cards">
      <div className="look-top">
        <div className="look-tabs" role="tablist">
          {(['table', 'deck'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => { setTab(t); play('tap'); buzz(HAP.tick); }}>{t === 'table' ? 'Table' : 'Cards'}</button>)}
        </div>
        <button className="look-done" onClick={() => { play('tap'); onClose(); }}>Done</button>
      </div>
      <div className="look-stage" onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('button')) down.current = { x: toLocal(e.clientX, e.clientY).x, id: e.pointerId }; }}
        onPointerUp={(e) => { const d = down.current; down.current = null; if (!d || d.id !== e.pointerId) return; const dx = toLocal(e.clientX, e.clientY).x - d.x; if (Math.abs(dx) > 36) step(dx < 0 ? 1 : -1); }} onPointerCancel={() => { down.current = null; }}>
        <div className="look-view">
          <img key={`t${now.table}`} className={`look-table${tab === 'table' ? (dir > 0 ? ' in-r' : ' in-l') : ''}`} src={`/art/pick-table-${now.table}.webp`} alt="" draggable={false} />
          <img key={`d${now.deck}`} className={`look-deck${tab === 'deck' ? ' big' : ''}${tab === 'deck' ? (dir > 0 ? ' in-r' : ' in-l') : ''}`} src={`/art/pick-deck-${now.deck}.webp`} alt="" draggable={false} />
          <button className="look-arrow l" aria-label="Previous" onClick={() => step(-1)}><Icon name="back" /></button>
          <button className="look-arrow r" aria-label="Next" onClick={() => step(1)}><Icon name="chevron" /></button>
        </div>
        <div className="look-name" role="status"><b>{it.name}</b><span>{it.note}</span></div>
      </div>
      <div className="look-strip" role="radiogroup" aria-label={tab === 'table' ? 'Tables' : 'Cards'}>
        {list.map((x) => { const on = !own && x.id === now[tab]; return (
          <button key={x.id} role="radio" aria-checked={on} aria-label={x.name} data-look={x.id} className={on ? 'on' : ''} onClick={() => pick(x.id)}>
            <img className={tab} src={`/art/pick-${tab}-${x.id}.webp`} alt="" draggable={false} /><small>{x.name}</small>{on && <i aria-hidden="true">✓</i>}
          </button>
        ); })}
      </div>
      <p className="look-note">{own ? 'Tap one to use it in every game. Until then, each game has its own.' : 'Used in every game. Only you see your choice.'}</p>
    </div>
  );
}
