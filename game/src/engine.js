// BotArena engine — pure, deterministic, no DOM, no network.
// Rules (fixed and shown in the app):
//   * A duel is exactly 30 delivery orders, played twice: leg 1 with the
//     chosen seats, leg 2 with the seats swapped. Each bot starts EACH leg
//     with 24 capacity units.
//   * Each order needs 1..5 capacity and pays at most (ceiling) 8..28 points.
//   * Cost is 3 points per capacity unit. A bid is valid only when it is an
//     integer strictly above cost, at most the ceiling, and the bot still has
//     enough capacity. Passing (null) is always allowed.
//   * The lowest valid bid wins; on a tie the fixed seat priority decides:
//     SEAT A wins ties (in both legs, so the priority follows the seat, not
//     the bot — the swap makes it fair). No valid bid: nobody wins the order.
//   * The winner spends the capacity and earns bid - cost. Higher total over
//     both legs wins the duel; equal totals are a draw.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_SEAT = 'A'; // fixed seat priority, shown in the UI

// --- deterministic hashing / RNG -------------------------------------------

export function hashString(text) {
  // cyrb53 — small, stable across engines, good enough for seeds and log ids.
  let h1 = 0xdeadbeef ^ 0;
  let h2 = 0x41c6ce57 ^ 0;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0) * 4294967296 + (h1 >>> 0);
}

export function mulberry32(seedInt) {
  let a = seedInt >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedToInt(seed) {
  return Math.floor(hashString('botarena-seed:' + String(seed))) % 4294967296;
}

// A stable pseudo-random fraction for one (seed, bot, leg, order) cell.
// Used by the seeded-random bot so its bids replay exactly.
export function cellFraction(seed, botId, leg, orderIndex) {
  const h = hashString(`cell:${seed}:${botId}:${leg}:${orderIndex}`);
  return (h % 100000) / 100000;
}

// --- orders -----------------------------------------------------------------

export function generateOrders(seed) {
  const rnd = mulberry32(seedToInt(seed));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    const size = 1 + Math.floor(rnd() * 5);        // 1..5 capacity units
    const ceiling = 8 + Math.floor(rnd() * 21);    // 8..28 points
    orders.push({ index: i, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

// --- bid validity -----------------------------------------------------------

// Returns { valid, reason } — reason explains a pass or an invalid bid in
// words a replay can show.
export function judgeBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, pass: true, reason: 'passed' };
  if (!Number.isInteger(bid)) return { valid: false, pass: false, reason: 'not an integer bid' };
  if (capacityLeft < order.size) return { valid: false, pass: false, reason: `needs ${order.size} capacity, only ${capacityLeft} left` };
  if (bid <= order.cost) return { valid: false, pass: false, reason: `bid ${bid} is not above cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, pass: false, reason: `bid ${bid} is above ceiling ${order.ceiling}` };
  return { valid: true, pass: false, reason: 'valid' };
}

// Decide one order from the two seat bids. Pure: exported for tests.
export function decideOrder(order, bidA, bidB, capA, capB) {
  const a = judgeBid(bidA, order, capA);
  const b = judgeBid(bidB, order, capB);
  let winnerSeat = null;
  let why;
  if (a.valid && b.valid) {
    if (bidA < bidB) { winnerSeat = 'A'; why = `Seat A bid ${bidA}, lower than Seat B's ${bidB}`; }
    else if (bidB < bidA) { winnerSeat = 'B'; why = `Seat B bid ${bidB}, lower than Seat A's ${bidA}`; }
    else { winnerSeat = TIE_SEAT; why = `tied at ${bidA} — fixed Seat ${TIE_SEAT} priority decides`; }
  } else if (a.valid) {
    winnerSeat = 'A'; why = `only valid bid (Seat B ${b.reason})`;
  } else if (b.valid) {
    winnerSeat = 'B'; why = `only valid bid (Seat A ${a.reason})`;
  } else {
    why = `no valid bid (Seat A ${a.reason}; Seat B ${b.reason}) — order unfilled`;
  }
  return { winnerSeat, why, validA: a.valid, validB: b.valid, noteA: a.reason, noteB: b.reason };
}

// --- one leg / one duel -----------------------------------------------------

// botSeatA / botSeatB: { id, name, bid(state) -> integer | null }
// state is exactly what a bot may see: the order, its own capacity and score,
// where it sits, and how much of the leg remains. No opponent state.
function visibleState(seed, leg, order, seat, own) {
  return {
    seed: String(seed),
    leg,
    seat,
    orderIndex: order.index,
    ordersLeft: ORDERS_PER_DUEL - order.index,
    order: { size: order.size, ceiling: order.ceiling, cost: order.cost },
    own: { capacityLeft: own.capacity, score: own.score },
  };
}

export function runLeg(orders, botSeatA, botSeatB, seed, leg) {
  const seat = {
    A: { bot: botSeatA, capacity: START_CAPACITY, score: 0, won: 0 },
    B: { bot: botSeatB, capacity: START_CAPACITY, score: 0, won: 0 },
  };
  const entries = [];
  for (const order of orders) {
    const bidA = seat.A.bot.bid(visibleState(seed, leg, order, 'A', seat.A));
    const bidB = seat.B.bot.bid(visibleState(seed, leg, order, 'B', seat.B));
    const d = decideOrder(order, bidA, bidB, seat.A.capacity, seat.B.capacity);
    let profit = 0;
    if (d.winnerSeat) {
      const w = seat[d.winnerSeat];
      const winningBid = d.winnerSeat === 'A' ? bidA : bidB;
      profit = winningBid - order.cost;
      w.capacity -= order.size;
      w.score += profit;
      w.won += 1;
    }
    entries.push({
      leg,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      seatA: botSeatA.id,
      seatB: botSeatB.id,
      bidA: bidA ?? null,
      bidB: bidB ?? null,
      validA: d.validA,
      validB: d.validB,
      noteA: d.noteA,
      noteB: d.noteB,
      winnerSeat: d.winnerSeat,
      winnerBot: d.winnerSeat ? seat[d.winnerSeat].bot.id : null,
      profit,
      why: d.why,
      capacityAfter: { A: seat.A.capacity, B: seat.B.capacity },
      scoreAfter: { A: seat.A.score, B: seat.B.score },
    });
  }
  return {
    leg,
    seatA: botSeatA.id,
    seatB: botSeatB.id,
    entries,
    final: {
      A: { bot: botSeatA.id, score: seat.A.score, capacityLeft: seat.A.capacity, won: seat.A.won },
      B: { bot: botSeatB.id, score: seat.B.score, capacityLeft: seat.B.capacity, won: seat.B.won },
    },
  };
}

// A full duel: the same 30 orders twice, seats swapped, capacity reset.
// botA starts in Seat A in leg 1; botB starts in Seat A in leg 2.
export function runDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const leg1 = runLeg(orders, botA, botB, seed, 1);
  const leg2 = runLeg(orders, botB, botA, seed, 2);
  const totalA = leg1.final.A.score + leg2.final.B.score;
  const totalB = leg1.final.B.score + leg2.final.A.score;
  const log = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    tieSeat: TIE_SEAT,
    botA: botA.id,
    botB: botB.id,
    orders,
    legs: [leg1, leg2],
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    winner: totalA === totalB ? null : (totalA > totalB ? botA.id : botB.id),
    draw: totalA === totalB,
  };
  log.hash = duelHash(log);
  return log;
}

// Short, readable fingerprint of the whole log (seed + every bid + outcome).
export function duelHash(log) {
  const core = {
    seed: log.seed, botA: log.botA, botB: log.botB, tieSeat: log.tieSeat,
    legs: log.legs.map((l) => l.entries.map((e) => [e.size, e.ceiling, e.bidA, e.bidB, e.winnerSeat, e.profit])),
    totals: log.totals,
  };
  const h = hashString(JSON.stringify(core));
  return h.toString(16).padStart(12, '0').slice(-12);
}

// Flatten a duel log into the 60 steppable entries (leg 1 then leg 2).
export function flatEntries(log) {
  return [...log.legs[0].entries, ...log.legs[1].entries];
}

// --- leaderboard ------------------------------------------------------------

// Round-robin: every pair meets in both seat orders. A duel already swaps
// seats between legs, so the return fixture uses a different seed (seed+1000)
// to be a genuinely different order sequence with the other bot starting in
// Seat A. League points: 3 per win, 1 per draw.
export function runLeaderboard(bots, seedBase) {
  const table = new Map(bots.map((b) => [b.id, {
    id: b.id, name: b.name, played: 0, wins: 0, draws: 0, losses: 0,
    points: 0, scoreTotal: 0, avgScore: 0,
  }]));
  const fixtures = [];
  let pairNo = 0;
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      pairNo += 1;
      for (const [home, away, seedOff] of [[bots[i], bots[j], 0], [bots[j], bots[i], 1000]]) {
        const seed = Number(seedBase) + pairNo * 17 + seedOff;
        const log = runDuel(home, away, seed);
        fixtures.push({
          seed: String(seed), botA: home.id, botB: away.id,
          totalA: log.totals[home.id], totalB: log.totals[away.id],
          winner: log.winner, hash: log.hash,
        });
        const ha = table.get(home.id);
        const hb = table.get(away.id);
        ha.played += 1; hb.played += 1;
        ha.scoreTotal += log.totals[home.id];
        hb.scoreTotal += log.totals[away.id];
        if (log.draw) {
          ha.draws += 1; hb.draws += 1; ha.points += 1; hb.points += 1;
        } else if (log.winner === home.id) {
          ha.wins += 1; hb.losses += 1; ha.points += 3;
        } else {
          hb.wins += 1; ha.losses += 1; hb.points += 3;
        }
      }
    }
  }
  const rows = [...table.values()];
  for (const r of rows) r.avgScore = r.played ? Math.round((r.scoreTotal / r.played) * 10) / 10 : 0;
  rows.sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || x.name.localeCompare(y.name));
  return { seedBase: String(seedBase), rows, fixtures };
}

// --- version comparison -----------------------------------------------------

// Run version X and version Y against the same opponents on the same seeds.
// Returns totals, the difference, and every order whose outcome changed
// (winner, the version bot's bid, or its profit on that order).
export function compareVersions(botX, botY, opponents, seeds) {
  const runs = [];
  const changed = [];
  let totalX = 0, totalY = 0, oppVsX = 0, oppVsY = 0;
  let winsX = 0, winsY = 0, drawsX = 0, drawsY = 0;
  for (const opp of opponents) {
    for (const seed of seeds) {
      const logX = runDuel(botX, opp, seed);
      const logY = runDuel(botY, opp, seed);
      totalX += logX.totals[botX.id]; totalY += logY.totals[botY.id];
      oppVsX += logX.totals[opp.id]; oppVsY += logY.totals[opp.id];
      if (logX.draw) drawsX += 1; else if (logX.winner === botX.id) winsX += 1;
      if (logY.draw) drawsY += 1; else if (logY.winner === botY.id) winsY += 1;
      runs.push({
        opponent: opp.id, seed: String(seed),
        xScore: logX.totals[botX.id], oppScoreVsX: logX.totals[opp.id], xHash: logX.hash,
        yScore: logY.totals[botY.id], oppScoreVsY: logY.totals[opp.id], yHash: logY.hash,
      });
      const ex = flatEntries(logX);
      const ey = flatEntries(logY);
      for (let k = 0; k < ex.length; k++) {
        const a = ex[k], b = ey[k];
        // The version bot sits in Seat A in leg 1 and Seat B in leg 2 in both runs.
        const bidX = a.leg === 1 ? a.bidA : a.bidB;
        const bidY = b.leg === 1 ? b.bidA : b.bidB;
        const wonX = a.winnerBot === botX.id;
        const wonY = b.winnerBot === botY.id;
        const profitX = wonX ? a.profit : 0;
        const profitY = wonY ? b.profit : 0;
        if (bidX !== bidY || wonX !== wonY || profitX !== profitY) {
          changed.push({
            opponent: opp.id, seed: String(seed), leg: a.leg, index: a.index,
            size: a.size, ceiling: a.ceiling,
            bidX, bidY, wonX, wonY, profitX, profitY,
            winnerX: a.winnerBot, winnerY: b.winnerBot,
          });
        }
      }
    }
  }
  return {
    botX: botX.id, botY: botY.id,
    opponents: opponents.map((o) => o.id), seeds: seeds.map(String),
    runs, changed,
    totalX, totalY, diff: totalY - totalX,
    oppVsX, oppVsY, winsX, winsY, drawsX, drawsY,
    duels: runs.length,
  };
}

// Validate an imported duel log enough to replay it safely.
export function validateLog(log) {
  if (!log || typeof log !== 'object') return 'not a JSON object';
  if (log.format !== 'botarena-duel-log/v1') return 'format is not botarena-duel-log/v1';
  if (!Array.isArray(log.legs) || log.legs.length !== 2) return 'log must have exactly 2 legs';
  for (const leg of log.legs) {
    if (!Array.isArray(leg.entries) || leg.entries.length !== ORDERS_PER_DUEL) {
      return 'each leg must have exactly 30 entries';
    }
  }
  if (typeof log.seed !== 'string' || typeof log.hash !== 'string') return 'seed/hash missing';
  if (duelHash(log) !== log.hash) return 'hash does not match the log contents';
  return null;
}
