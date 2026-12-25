// Keeps every game in DANKA CLUB walled off from the others. Run by `npm test`; fails with a list of problems.
//
// The rules:
//  1. A game's styles (app/src/games/<id>/*.css) only style that game: every selector starts with `.g-<id>`
//     (the game's root element) or `#app.g-<id>-frame` (its table frame), and its animations are named `<id>-…`.
//  2. Shared styles (styles.css, extra.css, games.css, looks.css, stage.css) never style a game's root, and Danka's table styles
//     (casino.css) only apply inside Danka's frame (`.casino`).
//  3. A game's code never imports another game's code (or Danka's table screen); shared code (lib/, screens/)
//     never imports a game. Only App.tsx may load a game, to show it.
//  4. In the rules engine, each game's file imports only the shared parts (cards.ts, common.ts), and Danka's files
//     never import another game. On the server, each game's room never imports another game's room.
//  5. The kit (app/src/kit/, shared by Rummy and Poker) styles only its own `.k-` classes, with `k-` animations, and
//     Danka and Least Count never use it (App.tsx and the screens may use only its pictures: kit/avatar).
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const APP = join(ROOT, 'app/src');
const problems = [];
const bad = (file, msg) => problems.push(`${relative(ROOT, file)}: ${msg}`);

const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

/** Top-level style rules (also inside @media/@supports), keyframe names, and each rule's selector list. */
function parseCss(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [], keyframes = [], stack = [];
  let buf = '';
  for (const ch of css) {
    if (ch === '{') {
      const pre = buf.trim();
      buf = '';
      const parent = stack[stack.length - 1];
      let kind;
      if (parent === 'kf') kind = 'frame';
      else if (/^@(-webkit-)?keyframes\b/.test(pre)) { kind = 'kf'; keyframes.push(pre.split(/\s+/)[1]); }
      else if (pre.startsWith('@')) kind = 'at';
      else kind = 'rule';
      if (kind === 'rule') selectors.push(...splitSelectors(pre));
      stack.push(kind);
    } else if (ch === '}') {
      stack.pop();
      buf = '';
    } else if (ch === ';' && stack[stack.length - 1] !== 'at') {
      buf = '';
    } else buf += ch;
  }
  return { selectors, keyframes };
}

function splitSelectors(s) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const importsOf = (src) => [...src.matchAll(/(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

/* ---------- 1. each game's styles stay inside the game ---------- */
const GAMES_DIR = join(APP, 'games');
const games = existsSync(GAMES_DIR) ? readdirSync(GAMES_DIR).filter((d) => statSync(join(GAMES_DIR, d)).isDirectory()) : [];
for (const id of games) {
  const dir = join(GAMES_DIR, id);
  const root = `.g-${id}`, frame = `#app.g-${id}-frame`;
  for (const file of walk(dir)) {
    if (file.endsWith('.css')) {
      const { selectors, keyframes } = parseCss(readFileSync(file, 'utf8'));
      for (const sel of selectors) {
        const ok = sel === root || sel.startsWith(`${root} `) || sel.startsWith(`${root}.`) || sel.startsWith(`${root}:`) || sel.startsWith(`${root}>`)
          || sel === frame || sel.startsWith(`${frame} `) || sel.startsWith(`${frame}.`) || sel.startsWith(`${frame}:`);
        if (!ok) bad(file, `style "${sel}" is not scoped to ${root} or ${frame}`);
      }
      for (const k of keyframes) if (!k.startsWith(`${id}-`)) bad(file, `animation "${k}" must be named ${id}-…`);
    }
    if (/\.(tsx?|mjs)$/.test(file)) {
      for (const imp of importsOf(readFileSync(file, 'utf8'))) {
        const other = games.find((g) => g !== id && (imp.includes(`/games/${g}/`) || imp.startsWith(`../${g}/`) || imp === `../${g}`));
        if (other) bad(file, `imports another game (${other}): ${imp}`);
        if (/screens\/Room(\.tsx)?$/.test(imp) || /casino\.css$/.test(imp)) bad(file, `imports Danka's table: ${imp}`);
      }
    }
  }
}

/* ---------- 2. shared styles never style a game; Danka's table styles stay in Danka's frame ---------- */
for (const f of ['styles.css', 'extra.css', 'games.css', 'looks.css', 'stage.css', 'casino.css']) {
  const file = join(APP, f);
  if (!existsSync(file)) continue;
  const { selectors } = parseCss(readFileSync(file, 'utf8'));
  for (const sel of selectors) {
    if (/\.g-[a-z]/.test(sel)) bad(file, `shared style reaches into a game: "${sel}"`);
    if (f === 'casino.css' && !sel.includes('.casino')) bad(file, `Danka table style "${sel}" is not limited to Danka's frame (.casino)`);
  }
}

/* ---------- 3. shared app code never imports a game ---------- */
for (const file of walk(APP)) {
  if (!/\.tsx?$/.test(file) || file.startsWith(GAMES_DIR) || file === join(APP, 'App.tsx')) continue;
  for (const imp of importsOf(readFileSync(file, 'utf8'))) {
    if (imp.includes('games/')) bad(file, `shared code imports a game: ${imp}`);
  }
}

/* ---------- 4. engine and server: games never import each other ---------- */
const ENGINE = join(ROOT, 'packages/engine/src');
const engineGames = { 'leastcount.ts': ['./cards', './common'], 'rummy.ts': ['./cards', './common'], 'poker.ts': ['./cards', './common'] };
const dankaFiles = ['danka.ts', 'bots.ts', 'hands.ts', 'rules.ts'];
for (const [f, allowed] of Object.entries(engineGames)) {
  const file = join(ENGINE, f);
  if (!existsSync(file)) continue;
  for (const imp of importsOf(readFileSync(file, 'utf8'))) if (!allowed.includes(imp)) bad(file, `game engine imports ${imp} (only ${allowed.join(', ')} are shared)`);
}
for (const f of dankaFiles) {
  const file = join(ENGINE, f);
  if (!existsSync(file)) continue;
  for (const imp of importsOf(readFileSync(file, 'utf8'))) {
    const g = Object.keys(engineGames).find((x) => imp === `./${x.replace(/\.ts$/, '')}`);
    if (g) bad(file, `Danka's engine imports another game: ${imp}`);
  }
}
const SERVER = join(ROOT, 'server/src');
const roomFiles = ['./room', './lcroom', './rmroom', './pkroom'];
const allowedRoom = { 'rmroom.ts': './gameroom', 'pkroom.ts': './gameroom' }; // the shared base of Rummy and Poker
for (const f of ['room.ts', 'lcroom.ts', 'rmroom.ts', 'pkroom.ts', 'gameroom.ts']) {
  const file = join(SERVER, f);
  if (!existsSync(file)) continue;
  for (const imp of importsOf(readFileSync(file, 'utf8'))) if (roomFiles.includes(imp) || (imp === './gameroom' && !allowedRoom[f])) bad(file, `a game's room imports another game's room: ${imp}`);
}

/* ---------- 5. the shared kit of the newer games ---------- */
const KIT = join(APP, 'kit');
if (existsSync(KIT)) {
  for (const file of walk(KIT).filter((f) => f.endsWith('.css'))) {
    const { selectors, keyframes } = parseCss(readFileSync(file, 'utf8'));
    for (const sel of selectors) if (!/^(\.reduce )?\.k-/.test(sel)) bad(file, `kit style "${sel}" must start with .k-`);
    for (const k of keyframes) if (!k.startsWith('k-')) bad(file, `kit animation "${k}" must be named k-…`);
  }
  for (const file of walk(APP)) {
    if (!/\.tsx?$/.test(file) || file.startsWith(KIT) || ['rummy', 'poker'].some((g) => file.startsWith(join(GAMES_DIR, g)))) continue;
    for (const imp of importsOf(readFileSync(file, 'utf8'))) if (imp.includes('kit/') && !imp.endsWith('kit/avatar')) bad(file, `uses the kit of the newer games: ${imp}`);
  }
}

if (problems.length) {
  console.error(`Game isolation check FAILED (${problems.length}):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Game isolation check passed (${games.length} walled-off game folder${games.length === 1 ? '' : 's'} + Danka).`);
