// BotArena automated checks — run: node tests/arena.test.mjs
import assert from 'node:assert/strict';
import {
  generateOrders, judgeBid, decideOrder, runDuel, runLeaderboard,
  compareVersions, flatEntries, validateLog, duelHash,
  ORDERS_PER_DUEL, START_CAPACITY,
} from '../game/src/engine.js';
import { BUILT_INS, VERSION_PAIRS, sprint, marge, taktik, zufallFix } from '../game/src/bots.js';

let n = 0;
const ok = (name, fn) => { fn(); n += 1; console.log('ok -', name); };

ok('orders: exactly 30, size 1..5, ceiling 8..28, cost 3/unit', () => {
  for (const seed of [1, 42, 'hello', 20261227]) {
    const orders = generateOrders(seed);
    assert.equal(orders.length, ORDERS_PER_DUEL);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
      assert.equal(o.cost, o.size * 3);
    }
  }
});

ok('bid validity: above cost, at most ceiling, capacity, integer, pass', () => {
  const order = { size: 3, ceiling: 20, cost: 9 };
  assert.equal(judgeBid(10, order, 24).valid, true);
  assert.equal(judgeBid(20, order, 24).valid, true);
  assert.equal(judgeBid(9, order, 24).valid, false);   // not above cost
  assert.equal(judgeBid(21, order, 24).valid, false);  // above ceiling
  assert.equal(judgeBid(12, order, 2).valid, false);   // not enough capacity
  assert.equal(judgeBid(12.5, order, 24).valid, false);
  assert.equal(judgeBid(null, order, 24).pass, true);
});

ok('lowest valid wins; tie goes to fixed Seat A; no valid bid fills nobody', () => {
  const order = { size: 2, ceiling: 18, cost: 6 };
  assert.equal(decideOrder(order, 9, 12, 24, 24).winnerSeat, 'A');
  assert.equal(decideOrder(order, 12, 9, 24, 24).winnerSeat, 'B');
  assert.equal(decideOrder(order, 10, 10, 24, 24).winnerSeat, 'A'); // seat priority
  assert.equal(decideOrder(order, null, 10, 24, 24).winnerSeat, 'B');
  assert.equal(decideOrder(order, null, null, 24, 24).winnerSeat, null);
  assert.equal(decideOrder(order, 6, 19, 24, 24).winnerSeat, null); // both invalid
});

ok('seat-swap double play: same 30 orders, capacity reset, totals add up', () => {
  const log = runDuel(taktik, marge, 777);
  assert.equal(log.legs.length, 2);
  assert.equal(flatEntries(log).length, 60);
  assert.equal(log.legs[0].seatA, 'taktik');
  assert.equal(log.legs[1].seatA, 'marge'); // swapped
  for (const leg of log.legs) {
    assert.equal(leg.entries.length, 30);
    // capacity only ever decreases from 24, by exactly the won sizes
    let capA = START_CAPACITY, capB = START_CAPACITY, scoreA = 0, scoreB = 0;
    for (const e of leg.entries) {
      if (e.winnerSeat === 'A') { capA -= e.size; scoreA += e.bidA - e.cost; assert.equal(e.profit, e.bidA - e.cost); }
      if (e.winnerSeat === 'B') { capB -= e.size; scoreB += e.bidB - e.cost; assert.equal(e.profit, e.bidB - e.cost); }
      assert.equal(e.capacityAfter.A, capA);
      assert.equal(e.capacityAfter.B, capB);
      assert.equal(e.scoreAfter.A, scoreA);
      assert.equal(e.scoreAfter.B, scoreB);
      assert.ok(capA >= 0 && capB >= 0);
    }
    assert.equal(leg.final.A.score, scoreA);
    assert.equal(leg.final.B.score, scoreB);
  }
  assert.equal(log.totals.taktik, log.legs[0].final.A.score + log.legs[1].final.B.score);
  assert.equal(log.totals.marge, log.legs[0].final.B.score + log.legs[1].final.A.score);
  assert.equal(log.draw, log.totals.taktik === log.totals.marge);
});

ok('determinism: same seed + bots = identical log and hash; new seed differs', () => {
  const a = runDuel(zufallFix, sprint, 20261227);
  const b = runDuel(zufallFix, sprint, 20261227);
  assert.deepEqual(a, b);
  assert.equal(a.hash, b.hash);
  assert.match(a.hash, /^[0-9a-f]{12}$/);
  const c = runDuel(zufallFix, sprint, 20261228);
  assert.notEqual(c.hash, a.hash);
});

ok('all four built-ins only ever bid legally or pass, across seeds', () => {
  for (const bot of BUILT_INS) {
    for (const seed of [1, 2, 3, 99, 12345]) {
      const log = runDuel(bot, taktik, seed);
      for (const e of flatEntries(log)) {
        const mine = e.seatA === bot.id
          ? { bid: e.bidA, valid: e.validA } : { bid: e.bidB, valid: e.validB };
        assert.ok(mine.bid === null || mine.valid, `${bot.id} bid ${mine.bid} invalid`);
      }
    }
  }
});

ok('leaderboard: 4 bots, 12 fixtures, 6 played each, points math', () => {
  const { rows, fixtures } = runLeaderboard(BUILT_INS, 4200);
  assert.equal(rows.length, 4);
  assert.equal(fixtures.length, 12); // 6 pairs x both seat orders
  for (const r of rows) {
    assert.equal(r.played, 6);
    assert.equal(r.wins + r.draws + r.losses, 6);
    assert.equal(r.points, r.wins * 3 + r.draws);
    assert.ok(Math.abs(r.avgScore - r.scoreTotal / 6) < 0.06);
  }
  assert.equal(rows.reduce((s, r) => s + r.wins, 0), rows.reduce((s, r) => s + r.losses, 0));
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].points >= rows[i].points);
  // deterministic
  assert.deepEqual(runLeaderboard(BUILT_INS, 4200).rows, rows);
});

ok('version comparison: same opponents/seeds, diff and changed orders', () => {
  const pair = VERSION_PAIRS[0];
  const r = compareVersions(pair.x, pair.y, pair.opponents, [101, 202, 303]);
  assert.equal(r.duels, 9);
  assert.equal(r.diff, r.totalY - r.totalX);
  assert.equal(r.runs.length, 9);
  for (const run of r.runs) {
    // re-running the same fixture reproduces the recorded score exactly
    const opp = BUILT_INS.find((b) => b.id === run.opponent);
    assert.equal(runDuel(pair.x, opp, run.seed).totals[pair.x.id], run.xScore);
    assert.equal(runDuel(pair.y, opp, run.seed).totals[pair.y.id], run.yScore);
  }
  for (const c of r.changed) {
    assert.ok(c.bidX !== c.bidY || c.wonX !== c.wonY || c.profitX !== c.profitY);
    assert.ok(c.leg === 1 || c.leg === 2);
    assert.ok(c.index >= 0 && c.index < 30);
  }
  assert.ok(r.changed.length > 0, 'v1 vs v2 should change some orders');
});

ok('export/import validation: good log passes, tampered hash refused', () => {
  const log = runDuel(sprint, zufallFix, 555);
  assert.equal(validateLog(JSON.parse(JSON.stringify(log))), null);
  const bad = JSON.parse(JSON.stringify(log));
  bad.legs[0].entries[0].bidA = 99;
  assert.match(validateLog(bad), /hash/);
  assert.equal(duelHash(log), log.hash);
});

ok('draw is possible and reported (identical bots, mirrored seats)', () => {
  // A bot against itself: leg 2 mirrors leg 1 except Seat A tie priority,
  // so totals may differ only through ties — winner/draw must still be coherent.
  const log = runDuel(marge, marge, 31);
  assert.equal(typeof log.draw, 'boolean');
  if (log.draw) assert.equal(log.winner, null);
});

console.log(`\nAll ${n} BotArena checks passed.`);
