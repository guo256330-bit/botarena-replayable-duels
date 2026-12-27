# botarena-replayable-duels

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/guo256330-bit/botarena-replayable-duels/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/guo256330-bit/botarena-replayable-duels/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable duel arena for autonomous bots. Two bot strategies
bid sealed bids on delivery orders; you watch the duel order by order, replay a
loss move by move from its seed, run a round-robin leaderboard, and compare two
versions of your bot on identical tasks. Fully offline, no build step, no
library, no network requests.

## The discipline: sealed-bid delivery orders

- A duel is exactly **30 delivery orders**, played **twice** with the seats
  swapped (60 orders revealed in total). Each bot starts **each leg** with
  **24 capacity units**.
- Each order needs **1–5 capacity** and pays at most a **ceiling of 8–28
  points**. Cost is **3 points per capacity unit**.
- Both bots see the order size, the ceiling and their **own** remaining
  capacity, then submit one hidden integer bid or pass.
- A bid is valid only if it is **above cost**, **at most the ceiling**, and the
  bot has enough capacity left. The **lowest valid bid wins**; on a tie the
  fixed seat priority decides — **Seat A wins ties** in both legs, so the
  priority follows the seat and the swap makes it fair. No valid bid: the
  order goes to nobody.
- The winner spends the capacity and earns **bid − cost**. Higher total over
  both legs wins; equal totals are a draw.

## Built-in bots (deterministic)

- **Sprint** — bids cost + 1..2 to win volume; thin margins, starves late.
- **Marge** — keeps ~65% of the headroom, passes on thin orders.
- **Taktik** — adapts to remaining capacity and orders left: picky when scarce,
  dumps leftover capacity in the last orders.
- **Zufall-fix** — seeded pseudo-random bids (hash of seed + leg + order), so
  its chaos replays exactly.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders with bids, winner, capacity left and
   running score visible. Seed and duel-log hash are shown throughout.
2. **Replay** — open any finished duel from its seed (or an imported log) and
   step through every order with a plain-language reason why it was won or
   lost, plus the seed and short log hash.
3. **Leaderboard** — round-robin of all built-ins, each pair in both seat
   orders, with W/D/L, league points (3 per win, 1 per draw) and average score.
4. **Version comparison** — bot version X vs Y (Taktik, Marge and Sprint pairs
   included) against the same three opponents on the same three seeds, with
   the score difference and every order where the result changed.
5. **Developer** — the bot interface, how to add a bot, and JSON export/import
   of a full duel log (hash verified on import).

Determinism: the same seed and the same two bots always produce exactly the
same duel log and the same 12-hex-digit log hash.

## Run it

```sh
node serve.ts   # then open http://localhost:8080  (or serve game/ any static way)
node tests/arena.test.mjs
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Note: open it through a static server rather than double-clicking
`game/index.html`, because Chrome does not load ES modules from `file://`.

## The bot interface

A bot is a JavaScript object with a `bid(state)` function. It receives exactly
what it may see and returns an integer bid, or `null` to pass:

```js
export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  blurb: 'What it tries to do.',
  bid(state) {
    // state = { seed, leg (1|2), seat ('A'|'B'), orderIndex, ordersLeft,
    //           order: { size, ceiling, cost },
    //           own:   { capacityLeft, score } }
    const { size, ceiling, cost } = state.order;
    if (state.own.capacityLeft < size) return null; // pass
    const bid = cost + 3;
    return bid <= ceiling ? bid : null;
  },
};
```

## How to add a bot

1. Write the object above in `game/src/bots.js` (or your own module).
2. Add it to the `BUILT_INS` array — it appears in every picker and in the
   leaderboard automatically.
3. Keep it deterministic: derive any randomness from `state.seed` (see
   Zufall-fix), never from `Math.random()` or the clock, or replays will not
   reproduce.
4. Run `node tests/arena.test.mjs`, then use the version-comparison screen to
   measure it against the field on identical seeds.

Validity is enforced by the engine, not the bot: a bid at or below cost, above
the ceiling, non-integer, or beyond remaining capacity simply loses the order,
and the replay says why.

## Layout

- `game/index.html` + `game/src/` — the app (`engine.js` pure deterministic
  rules, orders, leaderboard and comparison math; `bots.js` the four built-ins
  and version pairs; `main.js` the five screens; `style.css`)
- `main.ts` — hand-in entrypoint; copies `game/` and `screenshots/` out and
  writes `dossier.json` with the vendored make.fun library
- `vendor/makefun-game.ts` — the kit library, unchanged
- `screenshots/` — four 1280×720 renders: live duel, replay, leaderboard,
  version comparison (seed and log hash readable in the first two)
- `tests/arena.test.mjs` — automated checks for the rules above

---

<sub>Entered on [make.fun](https://make.fun/?ref=rwjq3143&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
