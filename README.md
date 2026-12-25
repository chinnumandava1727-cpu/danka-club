# DANKA CLUB

Private card games for one friend group. Coins have no cash value. Games so far (picked on the home screen; more
are added one at a time):

1. **Danka**: the house game (2–10 players, coins). Rules below under "House rules".
2. **Least Count**: lowest points wins (2–6 players, points tournament). Rules below under "Least Count".
3. **Rummy**: 13-card Indian rummy, Points, Pool 101 or Pool 201 (2–6 players). Rules below under "Rummy".
4. **Poker**: no-limit Texas Hold'em, ring game or knockout (2–9 players). Rules below under "Poker".

| Folder | What it is |
| --- | --- |
| `packages/engine` | The rules engines. Danka: cards, cryptographic shuffle, hand ranking for 1–4 cards, Well Cut, betting, loans, bonuses, rounds, Placecut, ledger, fairness proof, and what each phone may see. Least Count: `src/leastcount.ts` (rules, scoring, tournament, views, computer players). Rummy: `src/rummy.ts`. Poker: `src/poker.ts`. Pure TypeScript, no I/O. |
| `server` | Cloudflare Worker + one Durable Object per room (`Room` for Danka, `LcRoom` for Least Count, `RummyRoom` and `PokerRoom` on the shared base `src/gameroom.ts`). Holds the deck, turns, timers and scores; talks to the phones over WebSockets. |
| `app` | The game client: React + Vite. Served as a web game from the same Cloudflare address; wrapped with Capacitor for Android next. Each game after Danka lives in its own folder, `app/src/games/<id>/` (see "Adding a game"). |

### Adding a game (games never affect each other)

- Engine: its own file in `packages/engine/src/<id>.ts`. It may import only `cards.ts` and `common.ts` (the error class and
  computer-player ids), never another game's file.
- Server: its own Durable Object class (`server/src/<id>room.ts`) and an entry in the room lookup in `server/src/index.ts`.
- App: its own folder `app/src/games/<id>/` (screens, table CSS, sounds), loaded only when that game is opened.
  Its CSS is scoped to `.g-<id>` or `#app.g-<id>-frame`; its animations are named `<id>-…`. The shared shell CSS
  (`styles.css`, `extra.css`, `games.css`) never styles a game; Danka's table CSS (`casino.css`) applies only under `.casino`.
- Rummy and Poker (and later games) share a kit: `app/src/kit/` (cards, seats, panels, waiting room, sounds, announcer, voice
  chat, celebration, guided-practice coach; CSS classes `.k-…`) and `server/src/gameroom.ts` (connections, clocks, resends,
  pausing, voice introductions). Danka and Least Count do not use either.
- `npm test` runs `scripts/check-isolation.mjs` first, which fails on a CSS leak, an unnamed animation or a cross-game import.
- No table uses green (Rc's rule): Danka is Midnight Blue (or Royal Maroon in Settings); Least Count is navy with gold trim;
  Rummy is violet with a wooden rail; Poker is crimson with a black leather rail.

## House rules

The game follows the group's own rules document (DANKA CLUB Complete Game Rules, sections 1–21) and nothing else:
no Chaal, no Raise, no extra modes. The values live in `packages/engine/src/rules.ts` (`DANKA_RULES`);
the state machine is `packages/engine/src/danka.ts`; hand comparisons are `packages/engine/src/hands.ts`.

- 2–10 players. The first to enter is admin and deals game 1; every winner deals the next game (Well Cut games included).
- 100 coins each. Bank loans up to 100 per player in total, recorded as owed.
- **Player loans (final lending rule):** once a player has used all 200 coins (their 100 and the full bank loan),
  they can ask any one player for any amount up to what that player holds. The lender accepts or declines; after a
  decline they can ask someone else. Accepted coins move at once (existing coins, never new ones) and the borrower
  owes that lender until the tournament closes. A player with no coins and no loan sits a game out but stays.
- **Opening coin:** at the start of every game (Well Cut games too) each player in the game puts 1 coin into the pot,
  once, recorded separately in the ledger. A player short of it borrows it from the bank automatically.
- **Dealing:** cards are dealt one per player per round starting with the player on the dealer's **right** and going
  the same way round, ending with the dealer, in every game. Play goes the same way: the player on the dealer's right
  acts first and turns pass to the right. The player on the dealer's left still cuts.
- Blind costs 1, Seen costs 2. Seeing your cards makes you Seen. There is no peeking: a Blind player's phone is not
  even sent their cards until they press See. Pack any time on your turn.
- **Blind/Seen rotation:** before anyone in a game has played Seen, Blind is unrestricted and nobody is forced to
  open their cards. After the first Seen (3+ active), a Blind bet forces the next active player to play Seen; if that
  player folds, the next active player must play Seen. With only two players left the restriction and the
  three-Blind limit are removed.
- Show only when two players remain, priced automatically (Blind 1, Seen 2). With two players either one may
  **Blind Show** for 1 coin even while both are Blind, without seeing their cards first.
- When everyone else is Seen, the last Blind player gets 3 more Blind turns, then their cards are shown automatically.
- Sideshow only when every active player is Seen: with the next active player on your left, costs 2, can't be refused,
  compared privately, weaker hand folds.
- **Well Cut timing bar.** The system shuffles; then a slider runs up and down a bar on every phone. The player on
  the **dealer's left** taps STOP (the dealer only deals); stopping within 1.5% of the middle (the gold line) is a **Well Cut**: the game being cut is played
  as normal, and the four compulsory games of 4, 3, 2 and 1 cards start with the next game (everyone is told at once).
  **Compulsory Well Cut:** 10 minutes into each 20-minute period, the next new game starts the 4, 3, 2, 1 sequence
  (no cut), unless that period has already had a Well Cut. The slider is fastest through the middle, changes speed every pass (crypto random) and speeds up, so it
  can't be learned: about 3–5 Well Cuts per 80 games. The server accepts a stop time only from the last 0.25 s before
  the tap arrived.
- Ranking follows the group's Local Card Rules (`packages/engine/src/hands.ts`):
  3 cards Trail > Pure Sequence > Sequence > Colour > Pair > High; 2 cards Pair (22 highest, then AA) > Pure Sequence >
  Sequence > Colour > High; 4 cards Four of a Kind, otherwise the best 3 of the 4; 1 card (final Well Cut game): before the deal the player on
  the dealer's left chooses **Highest card wins** or **Lowest card wins** (no default; if they don't choose within 45 s
  the server picks at random). Lowest: 2 is the lowest card, Ace the highest, and on equal cards the lower suit wins.
  Ace runs: A-K-Q highest, A-2-3 next. Three of a Kind bonus pays in every 3-card game, Well Cut game 2 included.
  A Sequence needs every card in a different suit; Colour needs every card in one suit. Ties: sort highest first,
  compare values, then suits card by card (Spades > Hearts > Diamonds > Clubs), so there is never a draw.
- Bonus N×(N−1), only when the holder wins the game: Three of a Kind in normal 3-card games, Four of a Kind in Well Cut game 1.
- **Tournament:** the admin starts a period (server clock), **20 minutes by default**; the admin can make it longer
  (Admin controls → Placecut timer, up to 120 minutes). Games follow one another; after each game its
  settlement is shown and the admin starts the next game. When the 20 minutes are up, the game in progress finishes
  (a Well Cut sequence too) and **Placecut** opens: everyone goes straight back to the waiting room, where players may
  join (100 coins) or leave, the admin may add or remove players, the Placecut settlement can be opened, and the admin
  starts the next period. Placecuts keep coming after every period like a tournament until the admin calls it off. Nothing ever resets: balances, totals, bonuses, bank and player loans (each
  recorded with lender, borrower, amount, game and time), settlements and the full history carry forward until the
  admin calls off the tournament (the current game finishes first).
- **Leaving:** any player except the admin can leave at any time. During a game the exit is pending: they finish the
  hand (or close the app, and then the server packs for them), and before the next game their seat is released
  automatically with their scores kept in the settlement. Between periods they leave at once. No admin action needed.
- **Play with computer:** Home → Play with computer seats 1–9 computer players at once (solo play). The admin can
  also add or remove computer players in the waiting room or at Placecut to fill seats. They are played by the server
  with the same rules engine (`packages/engine/src/bots.ts`): human-like pauses, bets by hand strength, bank and
  player loans, answers to loan requests.
- Admin: start each game, table size, turn timer on/off (off by default; time out = pack), call off the session,
  export the settlement PDF. The admin can't see cards, touch the shuffle or edit balances; admin actions are logged.
- Fairness: crypto shuffle of a fresh deck every game, SHA-256 fingerprint of `deck|salt` published before the cut,
  revealed after the game. Every coin movement is an entry in a permanent ledger (Durable Object SQLite table).

Connection handling: 10 s heartbeat answered without waking the room, dead-connection detection, jittered reconnects,
resent actions applied once (action ids), 1.5 s grace on timed turns, double-tap lock, screen kept awake, room resume after refresh.

## Least Count (game 2)

From the group's document "DANKA CLUB – LEAST COUNT, Complete Game Rules" plus Rc's answers (Dec 2026). The engine is
`packages/engine/src/leastcount.ts` (`LC_RULES` holds every number); the room is `server/src/lcroom.ts`; the screens are
`app/src/games/leastcount/` (sideways table, result table, scoreboard, Training). Nothing is shared with Danka's rules.

Table and feel (modelled on Least Count Rush for layout, Ace2Three for card and table look; no rules copied from either):
- The table is sideways (landscape); on an upright phone it turns itself 90°. Navy felt, black rail, gold trim.
- Recorded card sounds (deal, slide, place, shuffle) from Kenney "Casino Audio" (CC0, `app/public/sfx/cards/`),
  plus vibration patterns for each move (`games/leastcount/sfx.ts`). iPhones have no web vibration; native haptics
  come with the app-store build.
- **Training** ("New to Least Count? Learn in 2 minutes"): an 18-step guided practice game against two computer players
  on a set deal, covering drop, match, pick, three of a kind, the number joker and UNDER, then "Play with computer".

- 2–6 players (friends and/or computer players). **7 cards each** from **one 52-card deck + 2 Jokers** (54 cards).
  One card face up starts the open pile; the rest is the closed deck.
- Values: Ace 1, 2–9 face value, 10/J/Q/K 10, **Joker 0**.
- **Number joker:** after the deal, one card is turned face up and laid sideways **under the closed deck**, visible all
  round. Every card of its rank (any suit) is worth **0 points** for that round (hand totals, the UNDER limit and scoring
  all use it). It is never drawn or reshuffled. If a printed Joker is turned up, the **Aces** are the number joker.
  Number-joker cards are only worth 0: they are not wildcards for dropping.
- Dealing and play go **clockwise**. The admin deals round 1; the deal moves one seat clockwise every round (skipping
  players who are out). The player after the dealer plays first.
- A turn: drop one card, or several of the **same rank** (any suits); then pick **one** card: the closed deck or the
  **top card of the open pile** (the card the previous player left; never your own drop).
- **Match:** dropping card(s) of the same rank as the open card on top means **no pickup** that turn.
- **Local rule 1:** dropping **exactly three** of a kind → the pickup is **compulsory from the closed deck**, even if
  they match the open card. Four of a kind follows the normal rules.
- **UNDER:** at the start of your turn, **before dropping**, only with **10 points or less**. All hands are revealed.
- **Local rule 2:** the caller must be **strictly lower than every other player** (`callerScore < everyOtherPlayerScore`).
  Success: caller 0, everyone else their hand total. Otherwise (someone lower, or **a tie**): caller **+40** (flat,
  whatever the difference), the lowest other player(s) 0, the rest their hand totals. No 20 or 20+difference scoring.
- **Tournament:** the admin picks the elimination limit before the start: 100, 200, 300 or 400 (default 200). Scores
  carry over; reaching or passing the limit knocks a player out; the last player left wins.
- Joining: only in the waiting room. A player who is out watches; a player who leaves is out for good (their score
  stays on the scoreboard). Players already seated can always reconnect to their seat.

Decisions made where the document is silent (tell Claude if the group plays these differently):
- **Closed deck runs out:** the open pile except its top card is shuffled (crypto) into a new closed deck (the number
  joker stays under it).
- **Number joker turned up as a printed Joker:** Aces are 0 that round (the usual Indian convention).
- **Hand emptied** by matching drops: on your next turn your only move is UNDER (0 points).
- **Everyone knocked out in the same round:** the lowest total wins (equal totals share the win).
- **Admin calls it off:** the round being played is settled first; the lowest total among players still in wins.
- **Someone leaves mid-round:** their cards go under the open pile and play carries on; if one player is left, they win.
- **Turn timer** (on by default in every new room, 30 s per turn; the admin can switch it off in Settings): a ring
  runs round the player's avatar and a seconds badge shows in the last 10 s. On your own turn a chime sounds at 10 s
  and an alarm bell rings every second for the last 5 (louder each second), with vibration and a red "Hurry!" bar.
  When it runs out the server drops that player's highest card and picks from the closed deck ("Time up!").
- Fairness: each round's deck is fingerprinted (SHA-256 of `deck|salt`) at the deal and revealed after the round
  ("Check this deal was fair" on the result screen). Mid-round reshuffles are crypto-random but not part of that proof.
- Nothing from Danka (coins, Well Cut, Placecut) applies to Least Count.

## Rummy (game 3)

Standard 13-card Indian rummy, as played in the big Indian rummy apps (Rc, Dec 2026). The engine is
`packages/engine/src/rummy.ts` (`RM_RULES` holds every number); the room is `server/src/rmroom.ts`; the screens are
`app/src/games/rummy/`.

- 2–6 players, 13 cards each, two packs + 2 printed Jokers (106 cards). One card is turned up under the deck: its rank is the
  wild joker for that deal (a printed Joker turned up makes the Aces wild).
- A turn: draw one card (deck or top of the open pile), then discard one. A joker on the open pile can't be picked up, except
  as the very first draw of a deal. The card just taken from the open pile can't be thrown straight back.
- Finish: at least two sequences, one of them pure (no joker), and every other card in a sequence or set. Wrong show = 80.
- Points left in hand: A K Q J 10 = 10, 2–9 face value, jokers 0; no pure sequence = every card counts; never more than 80.
- Drop, only at the start of your turn: first drop 20, middle drop 40 (Pool 201: 25 and 50). Three missed turns in a row = middle drop.
- **Points**: the winner takes every loser's points × the point value (1, 2, 5 or 10) in virtual coins; 1,000 to start, free refills.
  **Pool 101 / 201**: points add up; reach the limit and you are out; the last player in wins.
- 35 s a turn, 14 s between deals (the host can deal sooner). New players can join a Points table while it runs, never a Pool.
- Moves: drag to rearrange, flick a card up or drag it to the pile to discard (or tap it and press Discard), drag to FINISH to show.

## Poker (game 4)

No-limit Texas Hold'em by standard card-room rules (Rc, Dec 2026). The engine is `packages/engine/src/poker.ts` (`PK_RULES`);
the room is `server/src/pkroom.ts`; the screens are `app/src/games/poker/`.

- 2–9 players, two cards each, five shared cards, best five of seven. Button moves clockwise; heads-up the button is the small blind.
- A raise is at least as big as the last one; a short all-in doesn't reopen the betting; side pots; ties split, the odd chip to the
  first winner left of the button. When nobody can bet any more, hands are shown and the board is dealt card by card.
- **Ring game**: 100 big blinds, a free new stack when you run out, friends can sit down any time.
  **Knockout**: 50 big blinds, blinds go up every 8 hands, no new stacks, last player with chips wins.
- 25 s a turn: time up = check, or fold if there is a bet. Two misses in a row = sitting out until you come back.
- Moves: flick your cards forward to fold, double-tap the table to check, buttons for everything; choices before your turn.
- The deck and its salt are never sent to phones (that would reveal folded cards).

Both new games:
- When the last person is out and only computer players remain, the match ends at once with final standings.
- **Play again** (host, on the final standings): same code, same people, fresh scores.
- When everybody's phone is away the table pauses; it carries on when someone returns. Rooms nobody returns to are deleted after 48 h.
- **Voice chat**: phone to phone (WebRTC); the room only introduces the phones. `GET /api/ice` gives the STUN server, plus a
  TURN relay when the Worker secrets `TURN_KEY_ID` and `TURN_KEY_TOKEN` (a Cloudflare Realtime TURN key) are set. Without
  TURN, some pairs of phones on strict mobile networks can't hear each other.
- **Announcer**: spoken by the phone's own voice for now. Recorded lines go in `app/public/sfx/voice/<line>.mp3` and into the
  `RECORDED` list in `app/src/kit/sound.ts`. It can be switched off in Settings.
- Pictures are made by the scripts in `scripts/art/` (Blender for tables and coins; court cards, card backs and faces from OpenArt). Sounds: Python (`sfx.py`), Kenney card slides (CC0), and ElevenLabs for the announcer, the bell and the coins.
- **Table & cards** (first page, Settings, host controls): every player picks one of 5 tables and one of 5 decks for all games. Only they see their choice.
- **Nobody forgets to deal** (Danka): the player the table is waiting for (deal, Well Cut, one-card choice) gets a buzz, a bell and a voice, repeated until they act, and a big DEAL CARDS button.

## Run it

```bash
npm install
npm test                 # engine unit tests
npm run build            # build the web game into app/dist
npm run dev              # local server + game on http://127.0.0.1:8787
# bots play a tournament against a local server:
cd server && npx wrangler dev --port 8787 --ip 127.0.0.1 --var AUTH_MODE:dev --var DEV_ROUND_SECONDS:40 --var DEV_NEXT_GAME_SECONDS:1
# add --var DEV_STARTING_COINS:8 --var DEV_MAX_LOAN:4 to exercise player loans quickly (dev mode only)
node server/scripts/sim.mjs   # in another terminal
# Rummy and Poker end to end: same server flag as Least Count, then `node server/scripts/sim-new.mjs`
# Least Count end to end (computer players sped up, dev mode only):
cd server && npx wrangler dev --port 8787 --ip 127.0.0.1 --var AUTH_MODE:dev --var DEV_BOT_PACE:0.05
node server/scripts/sim-lc.mjs   # must print ALL CHECKS PASSED
```

## Protocol (phone ↔ room)

- `POST /api/rooms` `{ game?, seats, bots? }` with `Authorization: Bearer <token>` → `{ code, game, joinUrl }`
  (`game` is `danka` (default) or `leastcount`; a code belongs to one game only)
- `GET /api/rooms/:code` → can I join, and which `game`? (`room_not_found`, `invalid_code`, full, expired)
- `GET /api/rooms/:code/ws?token=…[&game=leastcount]` → WebSocket. Messages are typed in `server/src/protocol.ts`
  (Least Count: `lc_act`, `lc_start`, `limit` in; `lc_state` out. Rummy and Poker: `g_act`, `g_start`, `g_setup`, `emote`, `chat`,
  `voice_on`, `voice` in; `rm_state` / `pk_state`, `ack`, `voice_roster`, `voice` out).
  Every `state` message is personal (`viewFor`) and carries `events` for animations.
- `GET /j/:code` → the WhatsApp invite page (opens `dankaclub://join/CODE`).

Bets and loans carry a client-made `id`; a resent one is acknowledged but never applied twice.

## Deploy to Cloudflare (automatic, via Workers Builds)

Cloudflare builds and deploys straight from this GitHub repo on every push to `main`. No GitHub Actions or API tokens needed.

One-time setup in the Cloudflare dashboard:
1. **Workers & Pages → Create application → Import a repository → GitHub**. Authorise the Cloudflare app for `danka-club`.
2. Project name: **`danka-club`** (must match `name` in `server/wrangler.jsonc`).
3. Build settings:
   - Root directory / Path: **`server`**
   - Build command: **`cd .. && npm ci && npm run build`**
   - Deploy command: **`npx wrangler deploy`**
4. **Save and Deploy.** The game opens at `https://danka-club.<your-subdomain>.workers.dev`.

`.github/workflows/deploy.yml` does the same on GitHub Actions, but only when run manually.

Sign-in is in **guest** mode for the test phase: each phone keeps a long random id plus the name typed in.
Switch `AUTH_MODE` to `firebase` (and set `FIREBASE_PROJECT_ID`) when Google sign-in is added.

To do before a wider release: Android app (Capacitor), Google sign-in, join rate limiting per IP.
