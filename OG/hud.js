const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${wsProto}://${location.host}`);

function activeWeaponName(weapons) {
  if (!weapons || !weapons.length) return '\u2014';
  const active = weapons.find(w => w.state === 'active') || weapons[weapons.length - 1];
  if (!active || !active.name) return '\u2014';
  return active.name.replace('weapon_', '').replace(/_/g, ' ');
}

function fmtMoney(n) {
  return '$' + (n ?? 0).toLocaleString('en-US');
}

function render(state) {
  document.getElementById('left-label').textContent = state.team_ct.name;
  document.getElementById('right-label').textContent = state.team_t.name;
  document.getElementById('a-score').textContent = state.team_ct.score;
  document.getElementById('b-score').textContent = state.team_t.score;
  document.getElementById('map-current').textContent = (state.map || '\u2014').toUpperCase();
  document.getElementById('round-num').textContent = 'ROUND ' + ((state.round || 0) + 1);

  const bombEl = document.getElementById('bomb-banner');
  if (state.bomb === 'planted') {
    bombEl.textContent = 'BOMB PLANTED';
    bombEl.classList.add('show');
  } else if (state.bomb === 'defused') {
    bombEl.textContent = 'BOMB DEFUSED';
    bombEl.classList.add('show');
  } else {
    bombEl.classList.remove('show');
  }

  const players = state.players || [];
  // index 0 = left roster = CT, index 1 = right roster = T
  const ordered = [
    players.find(p => p.team === 'CT'),
    players.find(p => p.team === 'T')
  ];

  ordered.forEach((p, i) => {
    if (!p) return;
    const pre = 'p' + i;

    document.getElementById(pre + '-name').textContent = p.name || ('PLAYER ' + (i + 1));
    document.getElementById(pre + '-hp').textContent = p.health ?? 0;
    document.getElementById(pre + '-armor').textContent = 'ARM ' + (p.armor ?? 0);
    document.getElementById(pre + '-money').textContent = fmtMoney(p.money);
    document.getElementById(pre + '-weapon').textContent = activeWeaponName(p.weapons).toUpperCase();
    document.getElementById(pre + '-kills').textContent = p.kills ?? 0;
    document.getElementById(pre + '-deaths').textContent = p.deaths ?? 0;

    const row = document.getElementById('row-' + i);
    if ((p.health ?? 0) <= 0) row.classList.add('dead');
    else row.classList.remove('dead');
  });

  // Player-cam strip: show whichever player is currently alive/active,
  // defaulting to player 0 if both alive.
  const camPlayer = ordered.find(p => p && (p.health ?? 0) > 0) || ordered[0];
  if (camPlayer) {
    document.getElementById('cam-name').textContent = (camPlayer.name || '').toUpperCase();
    document.getElementById('cam-health').textContent = camPlayer.health ?? 0;
  }
}

ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.type === 'state') render(msg.data);
};

ws.onclose = () => {
  setTimeout(() => location.reload(), 3000);
};
