// CS2 GSI (Game State Integration) server for 1v1 HUD
// Receives POSTs from CS2 client and broadcasts parsed state to the HUD over WebSocket.
//
// Setup:
//   1. npm install
//   2. node server.js
//   3. Copy gamestate_integration_hud.cfg into your CS2 "cfg" folder:
//        <Steam>/steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg/
//   4. Open http://localhost:3000 in OBS as a Browser Source (2560x1440)

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

// ---- static file server ----------------------------------------------
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/gsi') {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        handleGsiPayload(payload);
      } catch (e) {
        console.error('Bad GSI payload:', e.message);
      }
      res.writeHead(200);
      res.end('ok');
    });
    return;
  }

  // static files
  let reqPath = req.url.split('?')[0];
  if (reqPath === '/') reqPath = '/index.html';
  const filePath = path.join(__dirname, reqPath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

function broadcast(msg) {
  const data = JSON.stringify(msg);
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(data);
  });
}

wss.on('connection', (ws) => {
  // send the last known state immediately so a fresh browser source isn't blank
  if (lastState) {
    ws.send(JSON.stringify({ type: 'state', data: lastState }));
  }
});

// ---- GSI state tracking -------------------------------------------------
// We keep a running "state" object that mirrors what the HUD needs, and only
// update the fields that are present in each incoming payload (GSI only sends
// deltas / whatever changed, plus whatever "wants" the cfg file requested).

let lastState = {
  map: '',
  round: 0,
  bomb: 'none',        // none | planted | defused | exploded
  bomb_time_total: 40,  // seconds, C4 fuse time (default 40s)
  bomb_planted_at: null, // server timestamp (ms) when bomb was planted
  team_ct: { name: 'TEAM CT', score: 0, side: 'CT' },
  team_t: { name: 'TEAM T', score: 0, side: 'T' },
  players: [], // [{ steamid, name, team, side, health, armor, money, kills, deaths, weapons }]
};

// steamid -> persistent identity (name/team) so we don't lose data between payloads
const knownPlayers = {};

function handleGsiPayload(payload) {
  const p = payload;

  if (p.map) {
    lastState.map = p.map.name || lastState.map;
    if (typeof p.map.round === 'number') lastState.round = p.map.round;

    if (p.map.team_ct) {
      lastState.team_ct.score = p.map.team_ct.score ?? lastState.team_ct.score;
      if (p.map.team_ct.name) lastState.team_ct.name = p.map.team_ct.name;
    }
    if (p.map.team_t) {
      lastState.team_t.score = p.map.team_t.score ?? lastState.team_t.score;
      if (p.map.team_t.name) lastState.team_t.name = p.map.team_t.name;
    }
  }

  // Bomb state comes from round.bomb ("planted", "defused", "exploded") or
  // from the "bomb" block (has explicit countdown info in newer GSI builds).
  if (p.round && p.round.bomb) {
    const bombState = p.round.bomb; // planted | defused | exploded
    if (bombState === 'planted' && lastState.bomb !== 'planted') {
      lastState.bomb_planted_at = Date.now();
    }
    if (bombState !== 'planted') {
      lastState.bomb_planted_at = null;
    }
    lastState.bomb = bombState;
  } else if (p.round && lastState.bomb !== 'planted') {
    // round block present but no bomb key -> bomb is not in a special state
    lastState.bomb = 'none';
  }

  // player block: GSI gives you either the single "player" you're spectating/playing
  // as, OR (with "allplayers" in the cfg) a map of all players by steamid.
  const allplayers = p.allplayers || (p.players ? p.players : null);

  if (allplayers) {
    for (const steamid of Object.keys(allplayers)) {
      const pd = allplayers[steamid];
      updatePlayer(steamid, pd);
    }
  } else if (p.player) {
    // fallback: only current player is provided
    const steamid = p.player.steamid || 'unknown';
    updatePlayer(steamid, p.player);
  }

  // Rebuild players array (max 2, one per side) from knownPlayers
  const list = Object.values(knownPlayers);
  const ctPlayer = list.find(pl => pl.team === 'CT');
  const tPlayer = list.find(pl => pl.team === 'T');
  lastState.players = [ctPlayer, tPlayer].filter(Boolean);

  broadcast({ type: 'state', data: lastState });
}

function updatePlayer(steamid, pd) {
  if (!knownPlayers[steamid]) {
    knownPlayers[steamid] = {
      steamid,
      name: '',
      team: null,
      health: 100,
      armor: 0,
      money: 0,
      kills: 0,
      deaths: 0,
      weapons: [],
    };
  }
  const entry = knownPlayers[steamid];

  if (pd.name) entry.name = pd.name;
  if (pd.team) entry.team = pd.team; // "CT" or "T"

  if (pd.state) {
    if (typeof pd.state.health === 'number') entry.health = pd.state.health;
    if (typeof pd.state.armor === 'number') entry.armor = pd.state.armor;
    if (typeof pd.state.money === 'number') entry.money = pd.state.money;
  }

  if (pd.match_stats) {
    if (typeof pd.match_stats.kills === 'number') entry.kills = pd.match_stats.kills;
    if (typeof pd.match_stats.deaths === 'number') entry.deaths = pd.match_stats.deaths;
  }

  if (pd.weapons) {
    entry.weapons = Object.values(pd.weapons).map(w => ({
      name: w.name || '',
      state: w.state || '', // "active" | "holstered" | "reloading" etc
    }));
  }
}

server.listen(PORT, () => {
  console.log(`GSI HUD server running at http://localhost:${PORT}`);
  console.log(`GSI endpoint (point your cfg here): http://localhost:${PORT}/gsi`);
});
