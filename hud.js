const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${wsProto}://${location.host}`);

// ---- constants ------------------------------------------------------
const ROUND_TIME_DEFAULT = 115; // 1:55, standard CS2 round time in seconds
const BOMB_TIME_DEFAULT = 40;   // C4 fuse time in seconds

let roundTimerInterval = null;
let bombTimerInterval = null;

// ---- helpers ----------------------------------------------------------
function activeWeaponName(weapons) {
  if (!weapons || !weapons.length) return '\u2014';
  const active = weapons.find(w => w.state === 'active') || weapons[weapons.length - 1];
  if (!active || !active.name) return '\u2014';
  return active.name.replace('weapon_', '').replace(/_/g, ' ');
}

function fmtMoney(n) {
  return '$' + (n ?? 0).toLocaleString('en-US');
}

function fmtClock(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return m + ':' + String(sec).padStart(2, '0');
}

// ---- side-based team colors ---------------------------------------------
// CT = blue palette, T = yellow/orange palette. Applied to whichever roster
// slot (left/right) currently holds the CT or T player, so if sides swap at
// halftime the colors follow the side, not a fixed left/right slot.
const SIDE_COLORS = {
  CT: {
    light: '#97d0fb',
    dark: '#151f2b',
    darker: '#30496bff',
  },
  T: {
    light: '#fadf96',
    dark: '#2b2412',
    darker: '#856d38ff',
  },
};

function colorRosterForSide(rosterEl, pRowEl, teamLabelEl, side) {
  const c = SIDE_COLORS[side] || SIDE_COLORS.CT;
  teamLabelEl.style.backgroundColor = c.light;
  teamLabelEl.style.borderColor = c.darker;

  const isLeft = rosterEl.classList.contains('left');
  pRowEl.style.background = isLeft
    ? `linear-gradient(150deg, ${c.dark} 0%, ${c.darker} 100%)`
    : `linear-gradient(150deg, ${c.darker} 0%, ${c.dark} 100%)`;
}

function colorPlayerCam(side) {
  const c = SIDE_COLORS[side] || SIDE_COLORS.CT;
  const camEl = document.querySelector('.player-cam');
  if (camEl) {
    camEl.style.background = `linear-gradient(150deg, ${c.dark} 0%, ${c.darker} 100%)`;
  }
}

// ---- round timer --------------------------------------------------------
// GSI doesn't reliably provide a countdown, so we track round start locally:
// whenever `round` (round number) changes, restart a local clock at 1:55.
let currentRoundNum = null;
let roundStartedAt = null;

function startRoundTimer() {
  if (roundTimerInterval) clearInterval(roundTimerInterval);
  roundStartedAt = Date.now();
  const timerEl = document.getElementById('timer');

  roundTimerInterval = setInterval(() => {
    const elapsed = (Date.now() - roundStartedAt) / 1000;
    const remaining = ROUND_TIME_DEFAULT - elapsed;
    timerEl.textContent = fmtClock(remaining);
    if (remaining <= 0) clearInterval(roundTimerInterval);
  }, 250);
}

// ---- bomb countdown bar --------------------------------------------------
function startBombTimer(totalSeconds) {
  if (bombTimerInterval) clearInterval(bombTimerInterval);
  const startedAt = Date.now();
  const barEl = document.querySelector('.bomb-row');
  if (!barEl) return;

  barEl.style.display = 'block';
  barEl.style.width = '700px';

  bombTimerInterval = setInterval(() => {
    const elapsed = (Date.now() - startedAt) / 1000;
    const remaining = Math.max(0, totalSeconds - elapsed);
    const pct = remaining / totalSeconds;
    barEl.style.width = (700 * pct) + 'px';
    if (remaining <= 0) clearInterval(bombTimerInterval);
  }, 50);
}

function stopBombTimer() {
  if (bombTimerInterval) clearInterval(bombTimerInterval);
  const barEl = document.querySelector('.bomb-row');
  if (barEl) {
    barEl.style.display = 'none';
    barEl.style.width = '700px';
  }
}

// ---- main render --------------------------------------------------------
function render(state) {
  document.getElementById('left-label').textContent = state.team_ct.name;
  document.getElementById('right-label').textContent = state.team_t.name;
  document.getElementById('a-score').textContent = state.team_ct.score;
  document.getElementById('b-score').textContent = state.team_t.score;
  document.getElementById('map-current').textContent = (state.map || '\u2014').toUpperCase();
  document.getElementById('round-num').textContent = 'ROUND ' + ((state.round || 0) + 1);

  // restart the round clock whenever the round number changes
  if (state.round !== currentRoundNum) {
    currentRoundNum = state.round;
    startRoundTimer();
  }

  // ---- bomb state ----
  const bombEl = document.getElementById('bomb-banner');
  const roundLineEl = document.getElementById('round-num');
  const timerLineEl = document.getElementById('timer');

  if (state.bomb === 'planted') {
    bombEl.textContent = 'BOMB PLANTED';
    bombEl.classList.add('show');

    // hide round/timer text while bomb is live
    roundLineEl.style.display = 'none';
    timerLineEl.style.display = 'none';

    // show the c4 planted icon
    document.querySelectorAll('.c4:not(.defused)').forEach(el => (el.style.display = 'block'));
    document.querySelectorAll('.c4.defused').forEach(el => (el.style.display = 'none'));

    // start the red countdown bar once, based on server-reported plant time
    if (!bombTimerInterval) {
      const elapsedSincePlant = state.bomb_planted_at
        ? (Date.now() - state.bomb_planted_at) / 1000
        : 0;
      const remaining = Math.max(0, (state.bomb_time_total || BOMB_TIME_DEFAULT) - elapsedSincePlant);
      startBombTimer(remaining || BOMB_TIME_DEFAULT);
    }

    if (roundTimerInterval) clearInterval(roundTimerInterval);
  } else {
    if (state.bomb === 'defused') {
      bombEl.textContent = 'BOMB DEFUSED';
      bombEl.classList.add('show');
      document.querySelectorAll('.c4.defused').forEach(el => (el.style.display = 'block'));
      document.querySelectorAll('.c4:not(.defused)').forEach(el => (el.style.display = 'none'));
    } else if (state.bomb === 'exploded') {
      bombEl.textContent = 'BOMB EXPLODED';
      bombEl.classList.add('show');
    } else {
      bombEl.classList.remove('show');
      document.querySelectorAll('.c4').forEach(el => (el.style.display = 'none'));
    }

    // restore round/timer text
    roundLineEl.style.display = '';
    timerLineEl.style.display = '';
    stopBombTimer();
  }

  // ---- players ----
  const players = state.players || [];
  const ctPlayer = players.find(p => p.team === 'CT');
  const tPlayer = players.find(p => p.team === 'T');
  const ordered = [ctPlayer, tPlayer]; // slot 0 = left/CT, slot 1 = right/T

  const rosterLeft = document.querySelector('.roster.left');
  const rosterRight = document.querySelector('.roster.right');
  const rowLeft = rosterLeft.querySelector('.p-row');
  const rowRight = rosterRight.querySelector('.p-row');

  // side-based team colors: left slot shows whoever is CT, right shows whoever is T
  colorRosterForSide(rosterLeft, rowLeft, document.getElementById('left-label'), 'CT');
  colorRosterForSide(rosterRight, rowRight, document.getElementById('right-label'), 'T');

  ordered.forEach((p, i) => {
    if (!p) return;
    const row = i === 0 ? rowLeft : rowRight;
    if (!row) return;

    const nameEl = row.querySelector('.p-name');
    const healthEl = row.querySelector('.p-health');
    const moneyEl = row.querySelector('.p-money');
    const infoSpans = row.querySelectorAll('.p-info span');

    if (nameEl) nameEl.textContent = p.name || ('PLAYER ' + (i + 1));
    if (healthEl) healthEl.textContent = p.health ?? 0;
    if (moneyEl) moneyEl.textContent = fmtMoney(p.money);

    // kills / deaths (kill icon span, skull icon span — in that DOM order)
    if (infoSpans.length >= 2) {
      infoSpans[0].textContent = p.kills ?? 0;
      infoSpans[1].textContent = p.deaths ?? 0;
    }

    if ((p.health ?? 0) <= 0) row.classList.add('dead');
    else row.classList.remove('dead');
  });

  // ---- player-cam (spectate) strip ----
  // Shows whichever player is currently alive; if both/neither alive, default to CT slot.
  const camPlayer = ordered.find(p => p && (p.health ?? 0) > 0) || ordered[0];
  if (camPlayer) {
    document.getElementById('cam-name').textContent = (camPlayer.name || '').toUpperCase();
    document.getElementById('cam-health').textContent = camPlayer.health ?? 0;
    colorPlayerCam(camPlayer.team === 'T' ? 'T' : 'CT');
  }
}

ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.type === 'state') render(msg.data);
};

ws.onclose = () => {
  setTimeout(() => location.reload(), 3000);
};
