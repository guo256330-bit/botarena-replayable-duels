// BotArena built-in bots. Every bot is a plain object:
//   { id, name, blurb, bid(state) -> integer bid | null to pass }
// state = { seed, leg, seat, orderIndex, ordersLeft,
//           order: { size, ceiling, cost },
//           own:   { capacityLeft, score } }
// A bot sees only its own capacity — never the opponent's, never the hidden
// bid. All four reference bots are deterministic: same state, same bid.
import { cellFraction } from './engine.js';

// Clamp a desired bid into the valid window, or pass when no valid bid exists.
function legal(state, target) {
  const { size, ceiling, cost } = state.order;
  if (state.own.capacityLeft < size) return null;
  const low = cost + 1;
  if (low > ceiling) return null; // even the cheapest legal bid breaks the ceiling
  return Math.min(ceiling, Math.max(low, Math.round(target)));
}

function headroom(state) {
  return state.order.ceiling - state.order.cost; // max possible profit
}

// Sprint — bids just above cost to win volume and burn capacity early.
export const sprint = {
  id: 'sprint',
  name: 'Sprint',
  color: '#ffb454',
  blurb: 'Bids cost + 1..2 to win volume. Fast, thin margins, often out of capacity late.',
  bid(state) {
    const bonus = state.order.size >= 4 ? 1 : 2;
    return legal(state, state.order.cost + bonus);
  },
};

// Marge — bids for margin; walks away from thin orders entirely.
export const marge = {
  id: 'marge',
  name: 'Marge',
  color: '#4fd1c5',
  blurb: 'Keeps ~65% of the headroom and passes when the best possible profit is under 5.',
  bid(state) {
    if (headroom(state) < 5) return null;
    return legal(state, state.order.cost + headroom(state) * 0.65);
  },
};

// Taktik — adapts to scarcity: capacity left versus orders left.
// Plentiful capacity -> bid low and take the order. Scarce capacity -> only
// take it at a fat margin, and pass on small thin orders to save room.
export function makeTaktik({ id, name, color, blurb, aggression, reserve }) {
  return {
    id, name, color, blurb,
    bid(state) {
      const { size, cost } = state.order;
      const cap = state.own.capacityLeft;
      const left = state.ordersLeft;
      if (cap < size) return null;
      const hr = headroom(state);
      if (hr < 2) return null;
      // Expected remaining demand if it kept winning ~half the orders.
      const scarcity = cap / Math.max(1, left * 1.5); // >1 plentiful, <0.5 scarce
      if (scarcity < reserve && hr < 6 && left > 4) return null; // save capacity
      let keep = 0.72 - aggression * 0.45;            // share of headroom kept
      if (scarcity > 1) keep -= 0.25;                 // plenty of room: bid to win
      if (scarcity < 0.45) keep += 0.18;              // scarce: demand margin
      if (left <= 3) keep -= 0.3;                     // endgame: unused capacity is worthless
      if (size >= 4 && scarcity < 0.6) keep += 0.1;   // big orders must pay for the room
      return legal(state, cost + hr * Math.min(0.92, Math.max(0.06, keep)));
    },
  };
}

export const taktik = makeTaktik({
  id: 'taktik',
  name: 'Taktik',
  color: '#7aa2ff',
  blurb: 'Adapts to remaining capacity and orders left: guards room for fat orders, dumps what is left at the end.',
  aggression: 0.18,
  reserve: 0.5,
});

// Zufall-fix — seeded pseudo-random. The fraction comes from a hash of
// (seed, bot, leg, order), so replays reproduce every bid exactly.
export const zufallFix = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  color: '#f27bb5',
  blurb: 'Seeded pseudo-random bids (hash of seed + order). Chaotic, but perfectly replayable.',
  bid(state) {
    const f = cellFraction(state.seed, 'zufall-fix', state.leg, state.orderIndex);
    if (f < 0.12) return null; // passes about one order in eight
    const share = 0.05 + f * 0.8;
    return legal(state, state.order.cost + headroom(state) * share);
  },
};

export const BUILT_INS = [sprint, marge, taktik, zufallFix];

// Version pairs for the comparison screen. X is the older, simpler tuning;
// Y is the newer one. Both run against the same opponents on the same seeds.
export const VERSION_PAIRS = [
  {
    id: 'taktik-versions',
    label: 'Taktik v1 → v2',
    x: makeTaktik({
      id: 'taktik-v1', name: 'Taktik v1', color: '#5b7fd4',
      blurb: 'First tuning: bids to win everything early, starves late.',
      aggression: 0.65, reserve: 0.15,
    }),
    y: makeTaktik({
      id: 'taktik-v2', name: 'Taktik v2', color: '#7aa2ff',
      blurb: 'Second tuning: guards capacity for fat orders, dumps what is left at the end.',
      aggression: 0.18, reserve: 0.5,
    }),
    opponents: [sprint, marge, zufallFix],
  },
  {
    id: 'marge-versions',
    label: 'Marge v1 → v2',
    x: {
      id: 'marge-v1', name: 'Marge v1', color: '#2f9e93',
      blurb: 'Keeps 45% of headroom, takes almost everything. Too cheap.',
      bid(state) {
        if (headroom(state) < 3) return null;
        return legal(state, state.order.cost + headroom(state) * 0.45);
      },
    },
    y: {
      id: 'marge-v2', name: 'Marge v2', color: '#4fd1c5',
      blurb: 'Keeps 65% of headroom, passes under profit 5, cheaper late in the leg.',
      bid(state) {
        if (headroom(state) < 5) return null;
        const late = state.ordersLeft <= 5 ? 0.4 : 0.65;
        return legal(state, state.order.cost + headroom(state) * late);
      },
    },
    opponents: [sprint, taktik, zufallFix],
  },
  {
    id: 'sprint-versions',
    label: 'Sprint v1 → v2',
    x: {
      id: 'sprint-v1', name: 'Sprint v1', color: '#d98a2b',
      blurb: 'Always cost + 1. Wins everything early, starves late.',
      bid(state) { return legal(state, state.order.cost + 1); },
    },
    y: {
      id: 'sprint-v2', name: 'Sprint v2', color: '#ffb454',
      blurb: 'Cost + 2, but passes on size-5 orders with thin ceilings to save room.',
      bid(state) {
        if (state.order.size === 5 && headroom(state) < 8) return null;
        return legal(state, state.order.cost + 2);
      },
    },
    opponents: [marge, taktik, zufallFix],
  },
];

export function botById(id) {
  for (const b of BUILT_INS) if (b.id === id) return b;
  for (const p of VERSION_PAIRS) {
    if (p.x.id === id) return p.x;
    if (p.y.id === id) return p.y;
  }
  return null;
}
