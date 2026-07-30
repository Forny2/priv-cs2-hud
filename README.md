# CS2 1v1 Broadcast HUD

A GSI-powered HUD for 1v1 CS2 matches. Node server receives Game State
Integration data from CS2 and pushes it to the browser-source HUD over
WebSocket.

## Setup

1. **Install dependencies**
   ```
   npm install
   ```

2. **Start the server**
   ```
   npm start
   ```
   This starts on `http://localhost:3000` and listens for GSI POSTs at
   `http://localhost:3000/gsi`.

3. **Install the GSI config in CS2**

   Copy `gamestate_integration_hud.cfg` into:
   ```
   <Steam>/steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg/
   ```
   Restart CS2 (or reconnect) for it to pick up the new integration file.

4. **Add the HUD as a Browser Source in OBS**

   URL: `http://localhost:3000`
   Size: `2560x1440` (matches `.hud-root`)

## What each feature does / how it works

- **Round timer** — CS2's GSI doesn't broadcast a live countdown, so the
  server/client track it locally: every time the `round` number changes,
  `hud.js` restarts a local clock at 1:55 (115s). This is the same approach
  used by most public CS2 HUDs since Valve doesn't expose per-tick timer
  data via GSI.
- **Round number** — pulled directly from `map.round` in the GSI payload.
- **Side-based team colors** — the left roster slot always displays whichever
  player is currently `CT`, the right slot whichever is currently `T`.
  Colors (`SIDE_COLORS` in `hud.js`) are applied based on that side, not a
  fixed team, so when sides swap at halftime the colors follow the side
  automatically.
- **Bomb planted** — when `round.bomb === "planted"`, the bomb banner shows,
  the round/timer text is hidden, the planted C4 icon appears, and a red bar
  (`.bomb-row`) animates from 700px to 0px over the 40s fuse (defaults to 40s;
  override via `bomb_time_total` in server state if you use a custom fuse
  time convar).
- **Bomb defused** — swaps to the defused icon and banner text; bar/timer
  logic resets back to the round clock.
- **Kills / deaths** — read from `match_stats.kills` / `match_stats.deaths`
  per player, shown in the existing kill/skull icon row. No ADR or extra
  stats added, per your spec.
- **Weapon** — the server records each player's `weapons` list and marks
  whichever one has `state: "active"`. No new HTML was added — this data
  simply isn't rendered by default since your original HTML doesn't have a
  weapon element; if you want it shown, add e.g. `<span class="p-weapon"></span>`
  to a `.p-row` and `hud.js` already computes `activeWeaponName()` for it
  (just wire it up with one line — see `activeWeaponName()` in hud.js).
- **Armor** — intentionally not touched, per your request.
- **Cash** — updates live from `player.state.money` (or `allplayers.*.state.money`)
  any time GSI sends an update, e.g. right after a buy.
- **1v1 assumption** — the server tracks only two active players (one per
  side), matching `players` array of length 2.
- **Player-cam** — shows whichever player is currently alive (health > 0),
  defaulting to the CT slot if both are alive or both are dead. There's no
  literal camera — this mirrors your original naming/behavior, just wired to
  live health/name data.

## GSI payload notes

The cfg subscribes to `allplayers_*` keys so both players' data comes
through in every payload regardless of which one you're spectating in-game.
If you'd rather only ever see the player you're currently spectating,
remove the `allplayers_*` keys and rely on the `player` block instead — the
server already has a fallback path for that (see `handleGsiPayload` in
`server.js`).

## File overview

- `server.js` — GSI receiver + WebSocket broadcaster + static file server
- `gamestate_integration_hud.cfg` — drop into your CS2 `cfg` folder
- `index.html` / `styles.css` — your original HUD layout, unmodified aside
  from a small tweak to `.bomb-row` (700px width, uses your `--live-red` var)
- `hud.js` — rewritten client logic (timer, bomb bar, side colors, kills/deaths,
  cash, player-cam)
