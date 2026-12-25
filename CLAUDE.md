# DANKA CLUB: notes for Claude Code

A private multiplayer app of one friend group's card games, with a room code. Game 1 is their physical **Danka** card
game (2–10 players, **virtual coins only**); game 2 is **Least Count** (2–6 players, points tournament). Game 3 is **Rummy** (13-card, Points/Pool), game 4 **Poker**
(Hold'em ring/knockout), both by standard market rules. Rc adds more
games one at a time: each game gets its own engine file, Durable Object class, screen, and an entry in `GAMES` in
`app/src/App.tsx`. Owner: Rc (solo founder, not a professional coder; wants direct, plain answers and
working, tested results, not code walkthroughs).

- Live: https://danka-club.danka-club.workers.dev
- Deploy: **every push to `main` deploys automatically** (Cloudflare Workers Builds, about 2 minutes).
  There is no staging, so run the checks below before pushing.
- The house rules are in `README.md` (section "House rules"). They come from the group's own documents and
  change often. **Do not add standard Teen Patti features that are not in their rules** (no Chaal, no Raise,
  no extra modes).

## Layout (npm workspaces)

| Path | What |
| --- | --- |
| `packages/engine` | Pure TypeScript rules engine, no I/O. `src/danka.ts` state machine (games, Well Cut, betting, loans, Placecut, ledger, per-player views), `src/hands.ts` hand ranking (local rules), `src/rules.ts` every number (`DANKA_RULES`), `src/bots.ts` computer players. Tests in `test/` (vitest). |
| `packages/engine` (Least Count) | `src/leastcount.ts`: rules (`LC_RULES`), turns, scoring, tournament, `lcViewFor`, computer players. Tests in `test/leastcount.test.ts`. |
| `server` | Cloudflare Worker + one Durable Object per room: `src/room.ts` (Danka: WebSocket hibernation, alarms, SQLite `ledger` and `settlements_v2`) and `src/lcroom.ts` (Least Count). `src/index.ts` routes a code to its game: the code's hint picks the one room server to ask; the other game is asked only if that misses (never both at once: that slowed every Danka join). `src/protocol.ts` message types. `src/stats.ts`: one `Stats` Durable Object with daily usage counts (rooms made/started, games/rounds, unique players as hashes), reported by rooms after each broadcast and never awaited; page at `/stats`. `scripts/sim.mjs` 7-player Danka simulation; `scripts/sim-lc.mjs` Least Count tournament check. |
| `app/src/games/<id>/` | One folder per game after Danka (Least Count: `games/leastcount/`: `Table.tsx` sideways table, `LeastCount.tsx` room, lobby, sheets, `Training.tsx` guided lesson, `useTableFx.ts` animations, sounds, timer, `table.css` scoped to `.g-leastcount`). Lazy-loaded. Its sideways frame comes from `useLandscapeFrame` in `app/src/lib/tableFrame.ts` (412 px high, turns 90° on an upright phone). |
| Rummy and Poker | Engines `packages/engine/src/rummy.ts`, `poker.ts`; rooms `server/src/rmroom.ts`, `pkroom.ts` on the shared base `gameroom.ts`; screens `app/src/games/rummy/`, `games/poker/`; shared kit `app/src/kit/` (cards, seats, panels, sounds + announcer `sound.ts`, voice chat `voice.ts`, coach, celebration, `useRoom.ts`). **Build new games on the kit and `gameroom.ts`.** |
| `scripts/art` | Makes our pictures and sounds. `cloth.py` (printed cloths) → `looks.sh`/`table.py` (Blender tables, 5 designs × rummy, poker, danka; Least Count uses Rummy's) · `deck.py <look>` (5 decks; court pictures and backs come from OpenArt) · `coins.py` (metal coins, `chips.webp`) · `export.py` (writes `app/public/art`) · `home.py` (first-page covers) · `sfx.py`. Source pictures and paths are on the machine that ran them, not in the repo. |
| `app/src/lib/looks.ts`, `looks.css`, `stage.css`, `screens/LookPicker.tsx`, `screens/Stage.tsx` | **Table & cards**: each player picks 1 of 5 tables and 1 of 5 decks, on their own phone, for every game (`openLooks()`). Theme colours are CSS variables (`--acc`, `--glow`, `--ink`…) set by `data-table`; use them, not fixed golds. `Stage` = the light on the player whose turn it is, and score bars. |
| `app` | React 18 + Vite web app, served by the Worker as static assets. `src/screens/Room.tsx` is the table, waiting room, Placecut and admin screens. `src/casino.css` is the upright "Classic Casino" table, laid out in a fixed 430px-wide frame (`src/lib/tableFrame.ts`) that is scaled to the phone. |

## Commands

```bash
npm install
npm test             # game isolation check + engine rules tests (182 at last count); must all pass
npm run typecheck    # engine + server + app
npm run build        # builds app/dist (the Worker serves it)
# local server with short timers for testing (dev mode accepts short ids, used by the simulation):
cd server && npx wrangler dev --port 8787 --ip 127.0.0.1 --var AUTH_MODE:dev --var DEV_ROUND_SECONDS:40 --var DEV_NEXT_GAME_SECONDS:1
node server/scripts/sim.mjs   # against the local server; must print ALL CHECKS PASSED
# Least Count: restart the server with --var DEV_BOT_PACE:0.05, then
node server/scripts/sim-lc.mjs   # must print ALL CHECKS PASSED
node server/scripts/sim-new.mjs  # Rummy + Poker, same server flags; must print ALL CHECKS PASSED (about 2-3 min)
```

Real-phone check (Python Playwright + Chrome): 3 players on 4x-slowed phones through a 150 ms round-trip link,
joining by code, tapping moves, one 8 s dropout, one timed-out turn; flags any table that stops moving for 40 s:
```bash
node scripts/phone-tests/lagproxy.mjs 8788 8787 75 &          # 150 ms round trip in front of wrangler dev (no DEV_BOT_PACE)
python3 scripts/phone-tests/leastcount_3phones.py http://127.0.0.1:8788/ 4 150   # must end with "stuck": []
python3 scripts/phone-tests/danka_3phones.py 200   # Danka; run wrangler with DEV_ROUND_SECONDS:100 DEV_NEXT_GAME_SECONDS:2
python3 scripts/phone-tests/cards_3phones.py rummy    # or poker
```
Measured on the live site from Bhimavaram (Dec 2026): ~100 ms network round trip, a move confirmed in 115-160 ms.
Cloudflare logs (Dec 2026, Observability → group by `$workers.event.request.cf.colo`): Jio/Vi phones enter at Singapore
(~69 ms), but Airtel phones are often sent to Paris/Marseille (~137-234 ms); Mumbai only ~29 ms. Cloudflare serves
India from Mumbai only on Business plans, so: rooms are pinned to `apac-se` (Singapore) with a location hint in
`server/src/index.ts` (otherwise a room made via Paris lives in Europe for good), and your own drop, pick and bet are
animated on tap (`lcLocal` in `games/leastcount/sfx.ts`, `myBet` in `Room.tsx`); the server's confirmation then
doesn't animate them again. Test at a 400 ms round trip with `lagproxy.mjs 8789 8787 200`.

Dev-only env vars (honoured only when `AUTH_MODE` is `dev`): `DEV_ROUND_SECONDS` (period length; the
compulsory Well Cut comes at half of it), `DEV_NEXT_GAME_SECONDS`, `DEV_STARTING_COINS`, `DEV_MAX_LOAN`,
`DEV_BOT_PACE` (Least Count computer players' pauses × this).

UI changes were checked with Playwright (Python, Chrome) on phone viewports (390×844 and 360×640),
using "Play with computer" against computer players. Check UI changes on screen, not just with the type checker.

## Rules that must hold (the server is authoritative)

- All game logic lives in the engine and is enforced by the server, never only in the UI.
- Crypto shuffle with a SHA-256 commit/reveal fairness proof; action ids make resent moves apply once.
- **A Blind player's phone is never sent their own cards**; they arrive only after See (or once the game is over).
  Never reveal anyone's cards to the admin or other players.
- Coins are conserved: an opening coin from every player each game, Blind 1, Seen 2, pots, bonuses, bank loans
  (up to 100 per player), player-to-player loans (existing coins only, never new ones). Tests check conservation.
- Deal and play both go from the **dealer's right**, turning right; the player on the dealer's **left** stops
  the Well Cut slider; a Sideshow is asked of the next active player on the left.
- Well Cut: a slider stopped within 1.5% of the middle queues the 4/3/2/1-card sequence for the **next** game;
  plus one compulsory Well Cut 10 minutes into each 20-minute period (skipped if the period already had one).
- Well Cut 1-card game: the player on the dealer's left chooses Highest or Lowest card wins before the deal
  (never a default; random after 45 s). Leaving: allowed any time; during a game it is pending and the seat is
  released before the next game; a leaver who closed the app is played as packs by the server (`isAuto` in bots.ts).
- Tournament: periods of 20 minutes by default (admin can lengthen, 20–120); after the time is up the current game (or Well Cut sequence) finishes, then
  everyone returns to the waiting room (Placecut) with all scores carried forward; admin adds or removes
  players and starts the next period; repeats until the admin calls it off (current game finishes first).
- Admin actions are logged in the ledger; the admin cannot see cards, change the shuffle or edit balances.
- Virtual coins only: no real money, no deposits or withdrawals, no payment details anywhere.

## Games must not affect each other

- Each game: own engine file (imports only `cards.ts`/`common.ts`), own Durable Object, own `app/src/games/<id>/` folder.
- Game CSS is scoped to `.g-<id>` / `#app.g-<id>-frame`, animations named `<id>-…`; shared CSS has no `.g-` selector;
  Danka's `casino.css` only under `.casino`. `scripts/check-isolation.mjs` (run by `npm test`) enforces this.
- No green on any table (Rc). Danka felt: Midnight Blue or Royal Maroon. Least Count: navy, black rail, gold.
- Reference apps (Least Count Rush, Ace2Three) are for look, sound and layout only; never copy their rules.
- Class names inside kit components must not match old global ones in `styles.css` (`.me`, `.ready`, `.seat`…).

## Look and feel (Rc, Dec 2026)

- Modern high-roller lounge: clean, dark, metal and light. **Not old royal style** (no turbans, palaces, paisley, flowery carpet).
- Tables are flat, wide and fill the screen; slim rail; seats sit on the rail. Cards have clearly rounded corners (21/180 of the width).
- Coins are smooth metal with enamel, never flat dots. Player pictures (`kit/avatar.tsx`, 12) are used in all four games.
- Never put a shared element's class where an old global one exists (`.me` hid a picture once).
- Whoever the table waits for in Danka (deal, Well Cut, one-card choice) is called until they act: long buzz, bell, voice
  (`duty` in `Room.tsx`), plus the DEAL CARDS button. iPhones cannot vibrate from a web page, so sound and the button matter.
- Recorded voice lines: `app/public/sfx/voice` (ElevenLabs, voice "Chiranth C"); bell and coins in `sfx/kit`.

## Least Count rules that must hold

- Rules are in README "Least Count". Only TWO local changes from the reference: exactly three of a kind must pick from
  the closed deck (even when matching the open card), and UNDER must be strictly lower than everyone (a tie = +40).
  Do not add house rules that are not in their document; the README lists the decisions made where it was silent.
- Number joker: one card turned up under the closed deck at the deal; its rank is 0 points that round (printed Joker
  turned up → Aces). Use `lcValue(card, st.jokerRank)` / `handTotal(hand, st.jokerRank)` for every point calculation.
- 7 cards, 52 + 2 Jokers; drop one card or a same-rank set; pick one card (closed deck or the open pile's top card
  only); matching the open card's rank = no pickup; UNDER only before dropping, at 10 points or less.
- Never send another player's cards before a declaration; closed-deck pickups are never announced.
- Room codes carry their game (`gameHint` in `server/src/codes.ts`: letter-position sum mod 8: 7 → Least Count, 6 → Rummy, 5 → Poker, else Danka), so
  joining asks one room server; old codes fall back to asking every game. A new game needs its own residue.
- Pop-ups from a finished round (result, knocked out) are cancelled when the next round starts (`later()` in
  `useTableFx.ts`); the backdrop is never shown without its panel (it once blocked every tap after a quick NEXT ROUND).
- Turn timer is on by default in new rooms (`game.timerOn = true` in `lcroom.ts`), 30 s a turn; alarm bell last 5 s.
- Every card is always in exactly one place (tests and `sim-lc.mjs` check all 54, the number joker included).

When the group sends a rule change: update the engine, update or add tests (many tests assume the turn order
and the opening coin), update the README house rules, run all the checks, then push.

## Rummy and Poker rules that must hold

- Rules are in README "Rummy" and "Poker". Another player's cards never leave the server during play; Poker's deck and salt never do.
- A player's `uid` never goes to other phones (`commit` in `gameroom.ts` strips it; `sim-new.mjs` checks).
- In `alarm()` a computer player's move is committed on its own, before any clock is looked at: a win starts a new clock.
- Poker: act buttons come only after new shared cards have landed, and a button that takes another's place ignores a double tap.
- Ends at once when no people are left in a pool/knockout. Host's Play again = `g_start` on an ended room.

## Git

- Commit as Rc's GitHub account:
  `git -c user.name="chinnumandava1727-cpu" -c user.email="chinnumandava1727-cpu@users.noreply.github.com" commit ...`
- Never commit secrets (`.dev.vars`, tokens).

## Open items

- Voice chat is live in Rummy and Poker only (WebRTC phone to phone). Waiting on Rc for a Cloudflare TURN key
  (secrets `TURN_KEY_ID`, `TURN_KEY_TOKEN`) so it also connects on strict mobile networks; then bring it to Danka and Least Count.
- Danka and Least Count rooms still send a leaver's `uid` to the other phones in the `left` event; strip it as `gameroom.ts` does.
- Android app (Capacitor) and Google sign-in (`AUTH_MODE: firebase`): deferred.
- Question for Rc: should a call-off wait for a queued Well Cut sequence to be played?
- Least Count: confirm with the group the decisions listed in README (deck reshuffle, call-off, everyone out at once).
