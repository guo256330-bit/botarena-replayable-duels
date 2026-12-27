// BotArena UI — arena, replay, leaderboard, version comparison, developer page.
// All results come from engine.js; this file only renders and steps through
// precomputed deterministic logs, so stepping back is exact.
import { runDuel, runLeaderboard, compareVersions, flatEntries, validateLog, START_CAPACITY } from './engine.js';
import { BUILT_INS, VERSION_PAIRS, botById } from './bots.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nameOf = (id) => (botById(id) ? botById(id).name : id);
const colorOf = (id) => (botById(id) ? botById(id).color : '#9aa8c7');
const bidText = (bid, valid, note) => bid === null
  ? '<span class="pass">pass</span>'
  : `${bid}${valid ? '' : ` <span class="pass">(${esc(note)})</span>`}`;

// --- tabs -------------------------------------------------------------------
function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + name));
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));

// --- bot pickers --------------------------------------------------------------
function fillPicker(sel, value) {
  sel.innerHTML = BUILT_INS.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
  sel.value = value;
}
fillPicker($('arena-a'), 'taktik'); fillPicker($('arena-b'), 'marge');
fillPicker($('replay-a'), 'taktik'); fillPicker($('replay-b'), 'marge');
$('cmp-pair').innerHTML = VERSION_PAIRS.map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join('');

// --- shared stage rendering ---------------------------------------------------
// step = number of entries revealed (0..60). Entry step-1 is the current order.
function stageHTML(log, step) {
  const entries = flatEntries(log);
  const cur = step > 0 ? entries[step - 1] : null;
  const leg = cur ? cur.leg : 1;
  const seatAId = leg === 1 ? log.botA : log.botB;
  const seatBId = leg === 1 ? log.botB : log.botA;
  // Running totals across both legs up to the current step.
  const total = { [log.botA]: 0, [log.botB]: 0 };
  for (let i = 0; i < step; i++) {
    if (entries[i].winnerBot) total[entries[i].winnerBot] += entries[i].profit;
  }
  const card = (seat, botId) => {
    const bot = botById(botId);
    const cap = cur ? cur.capacityAfter[seat] : START_CAPACITY;
    const bid = cur ? (seat === 'A' ? cur.bidA : cur.bidB) : null;
    const valid = cur ? (seat === 'A' ? cur.validA : cur.validB) : false;
    const note = cur ? (seat === 'A' ? cur.noteA : cur.noteB) : '';
    const won = cur && cur.winnerSeat === seat;
    return `<div class="botcard${won ? ' winner' : ''}">
      <div class="seat">Seat ${seat}${seat === 'A' ? ' · wins ties' : ''} · leg ${leg}</div>
      <h2 style="color:${colorOf(botId)}">${esc(nameOf(botId))}</h2>
      <div class="blurb">${esc(bot ? bot.blurb : '')}</div>
      <div class="big">${total[botId]} <small>points total</small></div>
      <div class="capbar"><i style="width:${(cap / START_CAPACITY) * 100}%;background:${colorOf(botId)}"></i></div>
      <div class="hint">capacity left this leg: <b>${cap}</b> / ${START_CAPACITY}</div>
      <div class="bidline">${cur ? 'bid: ' + bidText(bid, valid, note) + (won ? ` · <b class="pos">wins +${cur.profit}</b>` : '') : 'waiting for the first order…'}</div>
    </div>`;
  };
  const order = cur
    ? `<div class="ordercard">
        <div class="k">Leg ${cur.leg} · order ${cur.index + 1} of 30</div>
        <div class="boxes">${'<i></i>'.repeat(cur.size)}</div>
        <div class="ordernums">
          <div><b>${cur.size}</b><span>capacity</span></div>
          <div><b>${cur.ceiling}</b><span>ceiling</span></div>
          <div><b>${cur.cost}</b><span>cost</span></div>
        </div>
        <div class="why">${esc(cur.why)}${cur.winnerBot ? ` — ${esc(nameOf(cur.winnerBot))} earns ${cur.profit}.` : ''}</div>
      </div>`
    : `<div class="ordercard"><div class="k">Ready</div>
        <div class="why">Press Play or Step. Leg 1: ${esc(nameOf(log.botA))} in Seat A.
        Leg 2: same 30 orders, seats swapped, capacity reset to ${START_CAPACITY}.</div></div>`;
  return `<div class="progress"><i style="width:${(step / 60) * 100}%"></i></div>
    <div class="stage">${card('A', seatAId)}${order}${card('B', seatBId)}</div>`;
}

function metaHTML(log, step) {
  const done = step >= 60;
  const verdict = done
    ? (log.draw ? `Draw ${log.totals[log.botA]}–${log.totals[log.botB]}`
      : `${esc(nameOf(log.winner))} wins ${log.totals[log.winner]}–${log.totals[log.winner === log.botA ? log.botB : log.botA]}`)
    : `order ${Math.min(step, 60)} / 60 revealed`;
  return `<span><span class="k">Seed</span> <span class="seed">${esc(log.seed)}</span></span>
    <span><span class="k">Duel-log hash</span> <span class="hash">${esc(log.hash)}</span></span>
    <span><span class="k">Match</span> ${esc(nameOf(log.botA))} vs ${esc(nameOf(log.botB))}</span>
    <span class="verdict">${verdict}</span>`;
}

function logTableHTML(log, step) {
  const entries = flatEntries(log);
  const head = `<tr><th>Leg</th><th>#</th><th>Size</th><th>Ceil</th><th>Cost</th>
    <th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th>+Pts</th><th>Cap A/B</th><th>Score A/B (leg)</th><th>Why</th></tr>`;
  const rows = entries.map((e, i) => `<tr data-step="${i + 1}" class="${i + 1 === step ? 'current' : i + 1 > step ? 'future' : ''}">
    <td>${e.leg}</td><td>${e.index + 1}</td><td>${e.size}</td><td>${e.ceiling}</td><td>${e.cost}</td>
    <td>${e.bidA ?? 'pass'}</td><td>${e.bidB ?? 'pass'}</td>
    <td>${e.winnerBot ? esc(nameOf(e.winnerBot)) : '—'}</td><td>${e.profit || ''}</td>
    <td>${e.capacityAfter.A}/${e.capacityAfter.B}</td>
    <td>${e.scoreAfter.A}/${e.scoreAfter.B}</td><td>${esc(e.why)}</td></tr>`).join('');
  return head + rows;
}

function wireLogClicks(table, setStep) {
  table.querySelectorAll('tr[data-step]').forEach((tr) =>
    tr.addEventListener('click', () => setStep(Number(tr.dataset.step))));
  const cur = table.querySelector('tr.current');
  const wrap = table.closest('.logwrap');
  if (cur && wrap) wrap.scrollTop = Math.max(0, cur.offsetTop - wrap.clientHeight + 40);
}

// --- arena --------------------------------------------------------------------
const arena = { log: null, step: 0, timer: null };
function arenaRender() {
  $('arena-meta').innerHTML = metaHTML(arena.log, arena.step);
  $('arena-stage').innerHTML = stageHTML(arena.log, arena.step);
  $('arena-log').innerHTML = logTableHTML(arena.log, arena.step);
  wireLogClicks($('arena-log'), (s) => { arenaStop(); arena.step = s; arenaRender(); });
  $('arena-play').textContent = arena.timer ? '⏸ Pause' : '▶ Play';
}
function arenaNew() {
  arenaStop();
  arena.log = runDuel(botById($('arena-a').value), botById($('arena-b').value), $('arena-seed').value.trim() || '1');
  arena.step = 0;
  arenaRender();
}
function arenaStop() { if (arena.timer) { clearInterval(arena.timer); arena.timer = null; } }
$('arena-new').addEventListener('click', arenaNew);
$('arena-fwd').addEventListener('click', () => { arenaStop(); arena.step = Math.min(60, arena.step + 1); arenaRender(); });
$('arena-back').addEventListener('click', () => { arenaStop(); arena.step = Math.max(0, arena.step - 1); arenaRender(); });
$('arena-end').addEventListener('click', () => { arenaStop(); arena.step = 60; arenaRender(); });
$('arena-play').addEventListener('click', () => {
  if (arena.timer) { arenaStop(); arenaRender(); return; }
  if (arena.step >= 60) arena.step = 0;
  arena.timer = setInterval(() => {
    arena.step += 1;
    if (arena.step >= 60) arenaStop();
    arenaRender();
  }, 650);
  arenaRender();
});

// --- replay -------------------------------------------------------------------
const replay = { log: null, step: 0 };
function replayRender() {
  $('replay-meta').innerHTML = metaHTML(replay.log, replay.step);
  $('replay-stage').innerHTML = stageHTML(replay.log, replay.step);
  $('replay-log').innerHTML = logTableHTML(replay.log, replay.step);
  $('replay-range').value = replay.step;
  wireLogClicks($('replay-log'), (s) => { replay.step = s; replayRender(); });
}
function replayLoad(log, step) {
  replay.log = log;
  replay.step = step ?? 0;
  replayRender();
}
$('replay-load').addEventListener('click', () => {
  replayLoad(runDuel(botById($('replay-a').value), botById($('replay-b').value),
    $('replay-seed').value.trim() || '1'), 0);
});
$('replay-fwd').addEventListener('click', () => { replay.step = Math.min(60, replay.step + 1); replayRender(); });
$('replay-back').addEventListener('click', () => { replay.step = Math.max(0, replay.step - 1); replayRender(); });
$('replay-range').addEventListener('input', (e) => { replay.step = Number(e.target.value); replayRender(); });

// --- leaderboard ----------------------------------------------------------------
function renderLeaderboard() {
  const seed = $('lb-seed').value.trim() || '4200';
  const { rows, fixtures } = runLeaderboard(BUILT_INS, seed);
  const table = `<div class="card" style="margin-bottom:12px"><h3>League table · seed base ${esc(seed)}</h3>
    <table class="grid"><tr><th>#</th><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th>
    <th>League points</th><th>Avg score / duel</th><th>Total score</th></tr>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td>
      <td><span class="dot" style="background:${colorOf(r.id)}"></span>${esc(r.name)}</td>
      <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
      <td><b>${r.points}</b></td><td>${r.avgScore}</td><td>${r.scoreTotal}</td></tr>`).join('')}
    </table></div>`;
  const fx = `<div class="card"><h3>Fixtures (each pair, both seat orders)</h3>
    <table class="grid"><tr><th>Seed</th><th>Seat A first</th><th></th><th>Seat B first</th><th>Result</th><th>Log hash</th></tr>
    ${fixtures.map((f) => `<tr><td>${esc(f.seed)}</td><td>${esc(nameOf(f.botA))}</td><td>vs</td>
      <td>${esc(nameOf(f.botB))}</td><td>${f.totalA}–${f.totalB}${f.winner ? ' · ' + esc(nameOf(f.winner)) : ' · draw'}</td>
      <td>${esc(f.hash)}</td></tr>`).join('')}
    </table></div>`;
  $('lb-out').innerHTML = table + fx;
  return rows;
}
$('lb-run').addEventListener('click', renderLeaderboard);

// --- version comparison ---------------------------------------------------------
function renderCompare() {
  const pair = VERSION_PAIRS.find((p) => p.id === $('cmp-pair').value) || VERSION_PAIRS[0];
  const base = Number($('cmp-seed').value) || 101;
  const seeds = [base, base + 101, base + 202];
  const r = compareVersions(pair.x, pair.y, pair.opponents, seeds);
  const card = (bot, total, opp, wins, draws) => `<div class="botcard">
      <div class="seat">${esc(bot.id)}</div>
      <h2 style="color:${bot.color}">${esc(bot.name)}</h2>
      <div class="blurb">${esc(bot.blurb)}</div>
      <div class="big">${total} <small>points in ${r.duels} duels</small></div>
      <div class="hint">opponents scored ${opp} · ${wins} wins · ${draws} draws · ${r.duels - wins - draws} losses</div>
    </div>`;
  const summary = `<div class="vs">${card(pair.x, r.totalX, r.oppVsX, r.winsX, r.drawsX)}
    <div class="mid">same 3 opponents<br>seeds ${seeds.join(' · ')}<br>
      <span class="diff ${r.diff > 0 ? 'pos' : r.diff < 0 ? 'neg' : ''}">${r.diff > 0 ? '+' : ''}${r.diff}</span><br>
      ${esc(pair.y.name)} − ${esc(pair.x.name)}</div>
    ${card(pair.y, r.totalY, r.oppVsY, r.winsY, r.drawsY)}</div>`;
  const runs = `<div class="card" style="margin-bottom:12px"><h3>Head-to-head runs</h3>
    <table class="grid"><tr><th>Opponent</th><th>Seed</th><th>${esc(pair.x.name)}</th><th>Opp</th>
    <th>${esc(pair.y.name)}</th><th>Opp</th><th>Δ</th></tr>
    ${r.runs.map((x) => `<tr><td>${esc(nameOf(x.opponent))}</td><td>${esc(x.seed)}</td>
      <td>${x.xScore}</td><td>${x.oppScoreVsX}</td><td>${x.yScore}</td><td>${x.oppScoreVsY}</td>
      <td class="${x.yScore - x.xScore > 0 ? 'pos' : x.yScore - x.xScore < 0 ? 'neg' : ''}">${x.yScore - x.xScore > 0 ? '+' : ''}${x.yScore - x.xScore}</td></tr>`).join('')}
    </table></div>`;
  const changed = `<div class="card"><h3>Orders where the result changed (${r.changed.length} of ${r.duels * 60})</h3>
    <div class="logwrap" style="max-height:300px"><table class="grid">
    <tr><th>Opponent</th><th>Seed</th><th>Leg</th><th>#</th><th>Size/Ceil</th>
    <th>${esc(pair.x.name)} bid → outcome</th><th>${esc(pair.y.name)} bid → outcome</th></tr>
    ${r.changed.map((c) => `<tr><td>${esc(nameOf(c.opponent))}</td><td>${esc(c.seed)}</td><td>${c.leg}</td>
      <td>${c.index + 1}</td><td>${c.size} / ${c.ceiling}</td>
      <td>${c.bidX ?? 'pass'} → ${c.wonX ? 'won +' + c.profitX : 'lost'}</td>
      <td>${c.bidY ?? 'pass'} → ${c.wonY ? 'won +' + c.profitY : 'lost'}</td></tr>`).join('')}
    </table></div></div>`;
  $('cmp-out').innerHTML = summary + runs + changed;
  return r;
}
$('cmp-run').addEventListener('click', renderCompare);

// --- developer: export / import ---------------------------------------------------
$('dev-export').addEventListener('click', () => {
  $('dev-json').value = JSON.stringify(arena.log, null, 2);
  $('dev-msg').textContent = `Exported ${nameOf(arena.log.botA)} vs ${nameOf(arena.log.botB)}, seed ${arena.log.seed}, hash ${arena.log.hash}.`;
});
$('dev-download').addEventListener('click', () => {
  if (!$('dev-json').value) $('dev-export').click();
  const blob = new Blob([$('dev-json').value], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `botarena-duel-${arena.log.seed}-${arena.log.hash}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$('dev-import').addEventListener('click', () => {
  try {
    const log = JSON.parse($('dev-json').value);
    const err = validateLog(log);
    if (err) { $('dev-msg').textContent = 'Import refused: ' + err; return; }
    replayLoad(log, 0);
    showTab('replay');
    $('dev-msg').textContent = `Imported and verified hash ${log.hash}.`;
  } catch (e) {
    $('dev-msg').textContent = 'Import refused: not valid JSON (' + e.message + ')';
  }
});

// --- boot + deterministic screenshot poses -----------------------------------------
const params = new URLSearchParams(location.search);
const seedParam = params.get('seed');
if (seedParam) { $('arena-seed').value = seedParam; $('replay-seed').value = seedParam; }
arenaNew();
replayLoad(runDuel(botById('taktik'), botById('marge'), $('replay-seed').value.trim() || '1'), 0);
renderLeaderboard();
renderCompare();

const shot = params.get('shot');
if (shot === 'live') { showTab('arena'); arena.step = 21; arenaRender(); }
else if (shot === 'replay') { showTab('replay'); replay.step = 41; replayRender(); }
else if (shot === 'leaderboard') { showTab('leaderboard'); }
else if (shot === 'compare') { showTab('compare'); }
else { arena.step = 14; arenaRender(); }

// Handle for automated play tests (read-only state + the same actions as buttons).
window.__botarena = {
  arena, replay, showTab, renderLeaderboard, renderCompare,
  state: () => ({
    tab: document.querySelector('.tab.active')?.dataset.tab,
    arenaStep: arena.step, arenaHash: arena.log.hash, arenaSeed: arena.log.seed,
    replayStep: replay.step, replayHash: replay.log.hash,
  }),
};
