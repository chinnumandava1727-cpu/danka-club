import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { loadMe, saveMe, tokenFor, type Me } from './lib/identity';
import { createRoom, roomInfo, type GameKind } from './lib/net';
import { ensureAudio, play } from './lib/sound';
import { buzz, HAP } from './lib/haptics';
import { applySettings } from './lib/settings';
import { applyLook, openLooks, picture, warmLook } from './lib/looks';
import { LookButton, LookPicker } from './screens/LookPicker';
import { Room } from './screens/Room';
// Least Count loads only when someone opens a Least Count room, so Danka players download nothing extra.
const LeastCountRoom = lazy(() => import('./games/leastcount/LeastCount').then((m) => ({ default: m.LeastCountRoom })));
// Fetch the Least Count screens in the background once the app is idle, so entering a room never waits for them.
const preloadLc = () => { import('./games/leastcount/LeastCount').catch(() => {}); };
if (typeof window !== 'undefined') {
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  window.addEventListener('load', () => (ric ? ric(preloadLc, { timeout: 4000 }) : setTimeout(preloadLc, 2500)), { once: true });
}
const LeastCountTraining = lazy(() => import('./games/leastcount/Training').then((m) => ({ default: m.Training })));
// Rummy and Poker load only when someone picks them, so the other games download nothing extra.
const loadRummy = () => import('./games/rummy/Rummy'), loadPoker = () => import('./games/poker/Poker');
const loadRummyT = () => import('./games/rummy/Training'), loadPokerT = () => import('./games/poker/Training');
const RummyRoom = lazy(() => loadRummy().then((m) => ({ default: m.RummyRoom })));
const PokerRoom = lazy(() => loadPoker().then((m) => ({ default: m.PokerRoom })));
const RummyTraining = lazy(() => loadRummyT().then((m) => ({ default: m.RummyTraining })));
const PokerTraining = lazy(() => loadPokerT().then((m) => ({ default: m.PokerTraining })));
/** Picking a game fetches its screens and pictures while the player reads the page. */
const warm = (g: GameKind) => {
  warmLook(g);
  if (g !== 'rummy' && g !== 'poker') return;
  (g === 'rummy' ? loadRummy() : loadPoker()).catch(() => {});
  (g === 'rummy' ? loadRummyT() : loadPokerT()).catch(() => {});
  for (const n of g === 'poker' ? ['chips', 'avatars'] : ['avatars']) void picture(`/art/${n}.webp`);
};
import { SettingsSheet } from './screens/SettingsSheet';
import { Icon } from './screens/Icon';
import { AVATARS, Avatar, loadAvatar, saveAvatar } from './kit/avatar';

export type ToastFn = (text: string) => void;

const ALPH = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

interface GameInfo { id: GameKind; name: string; tag: string; min: number; max: number; rules: string[]; /** Prefix of this game's saved choices on the phone. */ key: string; seats: number; bots: number; learn?: string; cpuNote: string; isNew?: boolean }
/** The games in DANKA CLUB. More are added here one at a time. */
export const GAMES: GameInfo[] = [
  { id: 'danka', name: 'Danka', tag: 'The house game', min: 2, max: 10, key: 'danka', seats: 7, bots: 4,
    rules: ['100 coins each · Blind 1 · Seen 2 · Bank loan up to 100', 'Well Cut → 4 games of 4, 3, 2, 1 cards · Placecut every 20 minutes'],
    cpuNote: 'They play by your house rules, pause like real players and bet by their cards. You are the admin: you start the games. Friends can still join with the room code at a Placecut.' },
  { id: 'rummy', name: 'Rummy', tag: '13-card classic', min: 2, max: 6, key: 'rm', seats: 6, bots: 3, isNew: true, learn: 'Learn in 1 minute with a guided deal',
    rules: ['Group all 13 cards into sequences and sets, with at least one pure sequence', 'Points, Pool 101 or Pool 201 · drop 20 or 40 · wrong show 80'],
    cpuNote: 'They play fair: they see only their own cards. Friends can join the same room with its code.' },
  { id: 'poker', name: 'Poker', tag: 'Texas Hold’em', min: 2, max: 9, key: 'pk', seats: 9, bots: 4, isNew: true, learn: 'Learn in 1 minute with a guided hand',
    rules: ['Two cards each, five shared: the best five of seven wins the pot', 'No limit · ring game or knockout · side pots · free chips'],
    cpuNote: 'They play fair: they see only their own cards. Friends can join the same room with its code.' },
  { id: 'leastcount', name: 'Least Count', tag: 'Lowest points wins', min: 2, max: 6, key: 'lc', seats: 4, bots: 3, learn: 'Learn in 2 minutes with a guided round',
    rules: ['7 cards · A=1 · 2–9 face value · 10/J/Q/K=10 · Joker 0 · number joker under the deck = 0', 'UNDER at 10 or less · wrong UNDER or a tie = 40 · three of a kind must pick from the deck'],
    cpuNote: 'They play Least Count by your house rules and pause like real players. You are the admin: you choose the elimination limit and start each round.' },
];
const asGame = (v: unknown): GameKind => (GAMES.some((g) => g.id === v) ? (v as GameKind) : 'danka');
const loadGame = (key: string): GameKind => { try { return asGame(localStorage.getItem(key)); } catch { return 'danka'; } };

export function App() {
  const [me, setMe] = useState<Me | null>(loadMe());
  const [screen, setScreen] = useState<'home' | 'hub' | 'join' | 'room' | 'training'>('home');
  const [avatar, setAvatar] = useState(loadAvatar);
  const [code, setCode] = useState<string | null>(null);
  const [game, setGame] = useState<GameKind>('danka');
  const [homeGame, setHomeGame] = useState<GameKind>(() => loadGame('danka-home-game'));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [looks, setLooks] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toastTimer = useRef(0);
  const prefill = useRef<string>(new URLSearchParams(location.search).get('join')?.toUpperCase() ?? '');

  const showToast: ToastFn = useCallback((text) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    // Back into your seat after a refresh or the browser closing the tab.
    const saved = sessionOrLocal('danka-room');
    if (loadMe() && saved && ALPH.test(saved) && !prefill.current) { setGame(loadGame('danka-room-game')); setCode(saved); setScreen('room'); }
    applySettings();
    const unlock = () => ensureAudio();
    document.addEventListener('pointerdown', unlock, { once: true });
    const look = () => { setSettingsOpen(false); setLooks(true); };
    window.addEventListener('danka-looks', look);
    if (prefill.current && loadMe()) setScreen('join');
    return () => window.removeEventListener('danka-looks', look);
  }, []);

  const enterRoom = (c: string, g: GameKind) => {
    try { localStorage.setItem('danka-room', c); localStorage.setItem('danka-room-game', g); } catch { /* ignore */ }
    setGame(g);
    setCode(c);
    setScreen('room');
    history.replaceState(null, '', location.pathname);
  };

  const onCreateGame = async (seats: number, bots: number, g: GameKind) => {
    if (!me || busy) return;
    play('tap'); buzz(HAP.click); setBusy(true);
    const pre = GAMES.find((x) => x.id === g)!.key;
    try { localStorage.setItem(bots ? `${pre}-bots` : `${pre}-seats`, String(bots || seats)); } catch { /* ignore */ }
    try {
      enterRoom(await createRoom(tokenFor(me), seats, bots, g, { avatar }), g);
    } catch (e) {
      play('error'); buzz(HAP.error); showToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const onCreate = (seats: number, bots = 0) => onCreateGame(seats, bots, homeGame);

  // the chosen table and cards for the game on screen, set before its table is drawn
  applyLook(me && ((screen === 'room' && code) || screen === 'training') ? game : null);

  return (
    <div id="app">
      {!me && <NameScreen avatar={avatar} onAvatar={(n) => { saveAvatar(n); setAvatar(n); }} onDone={(name) => { const m = saveMe(name); setMe(m); if (prefill.current) setScreen('join'); }} />}
      {me && screen === 'home' && (
        <Home me={me} avatar={avatar}
          onGame={(g) => { setHomeGame(g); play('tap'); buzz(HAP.tick); warm(g); setScreen('hub'); try { localStorage.setItem('danka-home-game', g); } catch { /* ignore */ } }}
          onJoin={() => { play('tap'); buzz(HAP.tick); setScreen('join'); }}
          onSettings={() => { play('tap'); setSettingsOpen(true); }}
          onLooks={openLooks} onRename={() => { setMe(null); }} />
      )}
      {me && screen === 'hub' && (
        <GameHub key={homeGame} game={homeGame} busy={busy} onBack={() => { play('tap'); setScreen('home'); }} onCreate={onCreate}
          onTraining={() => { play('tap'); buzz(HAP.tick); setGame(homeGame); setScreen('training'); }}
          onJoin={() => { play('tap'); buzz(HAP.tick); setScreen('join'); }} />
      )}
      {me && screen === 'training' && (
        <Suspense fallback={<Opening what="practice" />}>
          {(() => {
            const g = game, done = () => setScreen(code ? 'room' : 'hub');
            const start = (seats: number, bots: number) => { mark(`${GAMES.find((x) => x.id === g)!.key}-trained`); if (code) setScreen('room'); else { setHomeGame(g); setScreen('hub'); void onCreateGame(seats, bots, g); } };
            if (g === 'rummy') return <RummyTraining me={me} toast={showToast} onDone={done} onPlay={() => start(4, 3)} />;
            if (g === 'poker') return <PokerTraining me={me} toast={showToast} onDone={done} onPlay={() => start(5, 4)} />;
            return <LeastCountTraining me={me} toast={showToast} onDone={done} onPlay={() => start(4, 3)} />;
          })()}
        </Suspense>
      )}
      {me && screen === 'join' && (
        <Join prefill={prefill.current} onBack={() => { prefill.current = ''; setScreen('home'); }} onJoined={enterRoom} />
      )}
      {me && screen === 'room' && code && (() => {
        const exit = (msg?: string) => { try { localStorage.removeItem('danka-room'); } catch { /* ignore */ } if (msg) showToast(msg); setCode(null); setHomeGame(game); setScreen('hub'); };
        const common = { me, code, toast: showToast, onExit: exit, onSettings: () => setSettingsOpen(true) };
        if (game === 'danka') return <Room key={code} {...common} />;
        const learn = () => setScreen('training'), name = GAMES.find((g) => g.id === game)!.name;
        return (
          <Suspense fallback={<Opening what={name} />}>
            {game === 'rummy' ? <RummyRoom key={code} {...common} onTraining={learn} /> : game === 'poker' ? <PokerRoom key={code} {...common} onTraining={learn} /> : <LeastCountRoom key={code} {...common} onTraining={learn} />}
          </Suspense>
        );
      })()}
      <div id="fx" />
      <div className={`scrim${settingsOpen ? ' on' : ''}`} onClick={() => setSettingsOpen(false)} />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} onLooks={openLooks} toast={showToast} />
      {looks && <LookPicker onClose={() => setLooks(false)} />}
      <div id="toast" className={toast ? 'on' : ''} role="status"><span>{toast}</span></div>
    </div>
  );
}

const Opening = ({ what }: { what: string }) => <section className="screen" id="lobby"><div className="center-msg"><div className="spinner" /><p>Opening {what}…</p></div></section>;

function NameScreen({ avatar, onAvatar, onDone }: { avatar: number; onAvatar: (n: number) => void; onDone: (name: string) => void }) {
  const [name, setName] = useState(loadMe()?.name ?? '');
  const ok = name.trim().length >= 2;
  return (
    <section className="screen" id="join" aria-label="Your name">
      <div className="logo" style={{ marginTop: 18 }}>
        <Logo />
        <h1>DANKA CLUB</h1>
        <p>Your table. Your people.</p>
      </div>
      <div className="join-body">
        <label htmlFor="name-input" className="field-label">Your name at the table</label>
        <input id="name-input" className="text-input" value={name} maxLength={24} autoComplete="nickname"
          placeholder="e.g. Rc" onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && ok) onDone(name); }} />
        <span className="field-label">Your picture</span>
        <div className="ava-pick" role="radiogroup" aria-label="Your picture">{Array.from({ length: AVATARS }, (_, i) => <button key={i} role="radio" aria-checked={i === avatar} aria-label={`Picture ${i + 1}`} className={i === avatar ? 'on' : ''} onClick={() => { onAvatar(i); play('tick'); buzz(HAP.tick); }}><Avatar n={i} size={46} /></button>)}</div>
        <button className="btn gold" disabled={!ok} onClick={() => { play('chime'); buzz(HAP.click); onDone(name); }}>Continue</button>
        <p className="fine">Test version: no sign-in yet. Your seat is tied to this phone. Coins have no cash value.</p>
      </div>
    </section>
  );
}

/** First page: pick a game, or join a friend's table with a code. */
function Home(p: { me: Me; avatar: number; onGame: (g: GameKind) => void; onJoin: () => void; onSettings: () => void; onLooks: () => void; onRename: () => void }) {
  return (
    <section className="screen" id="home" aria-label="Choose a game">
      <div className="home-top">
        <button className="me-chip" onClick={p.onRename} aria-label="Change your name or picture"><Avatar n={p.avatar} size={40} /><span><b>{p.me.name}</b><small>Change name or picture</small></span></button>
        <button className="icon-btn" aria-label="Settings" onClick={p.onSettings}><Icon name="gear" /></button>
      </div>
      <div className="home-title"><h1>DANKA CLUB</h1><p>Pick a game to play</p></div>
      <div className="game-grid">
        {GAMES.map((g) => (
          <button key={g.id} className="game-card" data-game={g.id} onClick={() => p.onGame(g.id)}>
            <img src={`/art/home-${g.id}.webp`} alt="" draggable={false} />
            <span className="gc-t"><b>{g.name}</b><small>{g.tag}<br />{g.min}–{g.max} players</small></span>
          </button>
        ))}
      </div>
      <LookButton onClick={p.onLooks} />
      <button className="join-bar" onClick={p.onJoin}><Icon name="enter" /><span><b>Join a friend’s room</b><small>Enter the 6-character code</small></span><Icon name="chevron" /></button>
      <p className="fine">Coins and chips are free and have no cash value.</p>
    </section>
  );
}

/** One game: create a room, play the computer, or learn it. */
function GameHub(p: { game: GameKind; busy: boolean; onBack: () => void; onCreate: (seats: number, bots?: number) => void; onTraining: () => void; onJoin: () => void }) {
  const [sheet, setSheet] = useState<null | 'size' | 'cpu'>(null);
  const [first, setFirst] = useState<null | (() => void)>(null);
  const G = GAMES.find((g) => g.id === p.game)!, isNew = !!G.isNew;
  const last = Math.min(G.max, stored(`${G.key}-seats`) || G.seats), lastBots = Math.min(G.max - 1, stored(`${G.key}-bots`) || G.bots);
  const sizes = Array.from({ length: G.max - G.min + 1 }, (_, i) => G.min + i), botCounts = Array.from({ length: G.max - 1 }, (_, i) => i + 1);
  const learnt = !G.learn || flag(`${G.key}-trained`);
  /** The first time someone plays a game, offer the short practice before anything else. */
  const go = (f: () => void) => { play('tap'); buzz(HAP.tick); if (learnt || flag(`${G.key}-asked`)) f(); else setFirst(() => f); };
  const skip = () => { mark(`${G.key}-asked`); const f = first; setFirst(null); f?.(); };
  return (
    <section className="screen" id="hub" aria-label={G.name}>
      <div className="hub-hero"><img src={`/art/home-${G.id}.webp`} alt="" draggable={false} /><button className="icon-btn" aria-label="Back to games" onClick={p.onBack}><Icon name="back" /></button><div><h2>{G.name}</h2><p>{G.tag} · {G.min}–{G.max} players</p></div></div>
      <div className="hub-body">
        <div className="tiles">
          <button className="tile primary" disabled={p.busy} onClick={() => go(() => (isNew ? p.onCreate(G.max) : setSheet('size')))}><span className="t-ic"><Icon name="plus" /></span><span><b>{p.busy ? 'Creating…' : `Create ${G.name} Room`}</b><span>Get a code and invite friends</span></span></button>
          <button className="tile ghost cpu" disabled={p.busy} onClick={() => go(() => setSheet('cpu'))}><span className="t-ic"><Icon name="robot" /></span><span><b>Play with computer</b><span>Start now, no friends needed</span></span></button>
          <button className="tile ghost" onClick={p.onJoin}><span className="t-ic"><Icon name="enter" /></span><span><b>Join Room</b><span>Enter the code a friend sent</span></span></button>
          {G.learn && <button className={`tile ghost learn${learnt ? '' : ' hot'}`} onClick={p.onTraining}><span className="t-ic"><Icon name="chevron" /></span><span><b>{learnt ? 'Practice again' : `New to ${G.name}?`}</b><span>{G.learn}</span></span></button>}
        </div>
        <div className="rules-card"><b>In short</b>{G.rules.map((r) => <span key={r}>{r}</span>)}</div>
      </div>
      <div className={`scrim${sheet || first ? ' on' : ''}`} onClick={() => { setSheet(null); setFirst(null); }} />
      <div className={`sheet${first ? ' on' : ''}`} role="dialog" aria-label={`First time playing ${G.name}?`}>
        <div className="grab" />
        <h3>First time playing {G.name}?</h3>
        <div className="confirm-body"><p>Play one short guided round. It shows you every move on the real table.</p>
          <div className="row2"><button className="btn line" onClick={skip}>I know the game</button><button className="btn gold" onClick={() => { mark(`${G.key}-asked`); setFirst(null); p.onTraining(); }}>Show me</button></div></div>
      </div>
      <div className={`sheet${sheet === 'cpu' ? ' on' : ''}`} role="dialog" aria-label="Play with computer">
        <div className="grab" />
        <h3>How many computer players?</h3>
        <div className="sheet-body">
          <p className="note" style={{ margin: '0 0 12px' }}>{G.cpuNote}</p>
          <div className="size-grid">
            {botCounts.map((n) => (
              <button key={n} className={`size-btn${n === lastBots ? ' on' : ''}`} disabled={p.busy} onClick={() => { setSheet(null); p.onCreate(n + 1, n); }}>
                <b>{n}</b><span className="seats-dots">{Array.from({ length: n }, (_, i) => <i key={i} className="cpu" />)}</span><small>{n === 1 ? 'opponent' : 'opponents'}</small>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className={`sheet${sheet === 'size' ? ' on' : ''}`} role="dialog" aria-label="How many players?">
        <div className="grab" />
        <h3>How many players?</h3>
        <div className="sheet-body">
          <p className="note" style={{ margin: '0 0 12px' }}>{G.id === 'leastcount'
            ? 'The room holds this many seats (2 to 6). You can change it in the waiting room. Everyone joins before the tournament starts.'
            : 'The room holds this many seats. You can change it in the waiting room. Latecomers join at Placecut, every 20 minutes.'}</p>
          <div className="size-grid">
            {sizes.map((n) => (
              <button key={n} className={`size-btn${n === last ? ' on' : ''}`} disabled={p.busy} onClick={() => { setSheet(null); p.onCreate(n); }}>
                <b>{n}</b><span className="seats-dots">{Array.from({ length: n }, (_, i) => <i key={i} />)}</span><small>players</small>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

const stored = (k: string): number => { try { return Number(localStorage.getItem(k)) || 0; } catch { return 0; } };
const flag = (k: string): boolean => { try { return localStorage.getItem(k) === '1'; } catch { return true; } };
const mark = (k: string): void => { try { localStorage.setItem(k, '1'); } catch { /* private mode */ } };

function Join({ prefill, onBack, onJoined }: { prefill: string; onBack: () => void; onJoined: (code: string, game: GameKind) => void }) {
  const [v, setV] = useState(prefill);
  const [err, setErr] = useState('');
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setTimeout(() => input.current?.focus(), 250); }, []);

  const fail = (m: string) => { setErr(m); setShake((n) => n + 1); play('error'); buzz(HAP.error); };
  const go = async () => {
    if (v.length < 6) return fail('Enter all 6 characters.');
    if (!ALPH.test(v)) return fail('That code has 0, O, 1, I or L. Room codes never use them, so check the message again.');
    setBusy(true);
    const r = await roomInfo(v);
    setBusy(false);
    if (!r.ok) return fail(r.message);
    if (r.info.expired) return fail('That room code has expired. Ask for a new one.');
    const game = asGame(r.info.game);
    warm(game);
    // Full tables and running rounds are checked when you connect: players already seated can always come back.
    play('tap'); buzz(HAP.click);
    onJoined(v, game);
  };

  return (
    <section className="screen" id="join" aria-label="Join room">
      <div className="bar">
        <button className="icon-btn" aria-label="Back" onClick={onBack}><Icon name="back" /></button>
        <h2>Join a room</h2>
      </div>
      <div className="join-body">
        <p>Type the room code your friend shared. Codes never use 0, O, 1, I or L, so they're easy to read out loud.</p>
        <div key={shake} className={`code-wrap${err ? ' err' : ''}${shake ? ' shake' : ''}`}>
          <div className="code-boxes">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className={`${v[i] ? 'filled' : ''}${i === Math.min(v.length, 5) ? ' cur' : ''}`}>{v[i] ?? ''}</div>
            ))}
          </div>
          <input id="code-input" ref={input} value={v} maxLength={6} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Room code"
            onChange={(e) => { setV(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)); setErr(''); play('tick'); buzz(HAP.peek); }}
            onKeyDown={(e) => { if (e.key === 'Enter') go(); }} />
        </div>
        <div className="err-msg" role="alert">{err}</div>
        <button className="btn gold" disabled={v.length !== 6 || busy} onClick={go}>{busy ? 'Checking…' : 'Join table'}</button>
      </div>
    </section>
  );
}

function sessionOrLocal(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function Logo() {
  return (
    <svg viewBox="0 0 132 104" aria-hidden="true">
      <g transform="translate(66 92)">
        <g transform="rotate(-20)"><rect x="-22" y="-80" width="44" height="64" rx="6" fill="#13203F" stroke="#F5EFE3" strokeWidth="2.5" /><path d="M-12 -70 L0 -58 L12 -70 M-12 -40 L0 -52 L12 -40" stroke="#E2B865" strokeWidth="2" fill="none" /></g>
        <g transform="rotate(20)"><rect x="-22" y="-80" width="44" height="64" rx="6" fill="#13203F" stroke="#F5EFE3" strokeWidth="2.5" /><path d="M-12 -70 L0 -58 L12 -70 M-12 -40 L0 -52 L12 -40" stroke="#E2B865" strokeWidth="2" fill="none" /></g>
        <g><rect x="-22" y="-86" width="44" height="64" rx="6" fill="#FFFBF2" stroke="#C8963E" strokeWidth="2.5" /><text x="0" y="-44" textAnchor="middle" fontFamily="Outfit Variable, sans-serif" fontWeight="800" fontSize="34" fill="#C8102E">D</text></g>
      </g>
    </svg>
  );
}
