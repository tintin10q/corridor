# Corridor

<img src="static/icons/logo.svg" alt="Corridor logo" width="96" align="right">

A board game in the browser for 2, 3 or 4 players, played over websockets.
One person runs the server on their laptop; everyone else joins from a browser
with a room code or a shareable link. No accounts.
Or switch on **local mode** and pass one phone, tablet or laptop around: that works offline too.

![A 4-player game: four pawns race to their own side while placing walls in their colour, ending in a win](docs/gameplay.gif)

Rules follow the [official rulebook](https://www.themindcafe.sg/wp-content/uploads/2018/04/Quoridor.pdf):
10 walls each with 2 players, 7 each with 3 players, 5 each with 4 players, pawns can jump each other
(diagonally when a wall or pawn is behind), and a wall may never cut off a player's last path to their goal.
The rulebook has no 3-player game, so that one is a house rule: the 4-player rules with
the right-hand seat left empty.

## Run it

Needs Python 3.11 or newer.

Short using uv:

```shell
uv sync
uv run python server.py
```

Or the long way without uv:

```shell
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python server.py
```

The server prints two addresses:

```
Corridor is running. On this computer: http://localhost:8000
Others on the same network:            http://192.168.1.23:8000
```

Share the second one, or press **Show QR code** in a game for phones to scan; the QR code and the share
link always use the network address, even when you opened the game on `localhost`. Use `--port 9000` for another port.

## Playing at the camp (no router access needed)

The server listens on `0.0.0.0`, so any device on the same wifi can reach your laptop
at the printed address. You don't have to change anything on the router.

If others can't open the page:

1. **Firewall.** Allow Python through your laptop's firewall when your OS asks.
   On Linux with ufw: `sudo ufw allow 8000/tcp`.
2. **Guest wifi that isolates devices.** Many event networks block devices from
   talking to each other. Then either:
   - turn on a **phone hotspot** and have everyone join it, or
   - open a free tunnel so the game gets a public link that works on any network:
     `cloudflared tunnel --url http://localhost:8000`
     ([install cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)).
     Share the `https://….trycloudflare.com` link it prints; websockets work through it.

## Run it on Cloudflare Workers

The `cloudflare/` folder has the same server in TypeScript for [Cloudflare Workers](https://developers.cloudflare.com/workers/),
so the game can live on a public address without a laptop. It serves the same `static/index.html`.
Each room is a [Durable Object](https://developers.cloudflare.com/durable-objects/) named after its room code,
using the [WebSocket Hibernation API](https://developers.cloudflare.com/durable-objects/best-practices/websockets/),
so an idle room costs next to nothing. Rooms nobody is connected to are cleared after a day.

Needs Node.js 20 or newer.

```shell
cd cloudflare
npm install
npm run dev        # http://localhost:8787
npm run deploy     # asks you to log in to Cloudflare the first time
```

The Python server stays the one to use at the camp without internet; both servers speak the same protocol.

## How to play

- Pick a name and a colour, or paste an image link to use a picture as your pawn
  (it falls back to your colour if the image doesn't load).
- Create a 2-, 3- or 4-player game and share the link (it contains the room code), show its QR code
  for phones to scan, or type a code to join.
  The game starts when every seat is filled.
- Press Rules (top right) to read the rules in a see-through popup over the board.
- Click a highlighted square to move. Hover over a gap between squares and click to place a wall.
  On a phone, tap a gap once to preview the wall and again to place it.
- Your own pawn always starts at the bottom of your screen. The coloured board edges show each player's goal.
- Refreshing or losing connection is fine: you get your seat back automatically.
- **Leave room** really gives up your seat, so someone else can take it. If a game was running,
  it stops and a fresh game starts once every seat is filled again.
- When someone wins, anyone can press **Play again**; the starting player rotates.
- Whoever creates the room is the **host**. The host can remove players, restart the game at any time,
  and end the room, which sends everyone back to the main page. If the host leaves, the next player
  (preferring one who is online) becomes host. The room disappears once the last player leaves.

With the Python server, rooms live in memory, so restarting it ends all games.

## Local mode (pass and play)

Switch on **Local mode: everyone plays on this device** above the new-game buttons to play on one screen.
There is no room code, link or QR code, and nobody picks a pawn: the players are simply Red, Blue, Green
and Purple, and the board shows the moves of whoever's turn it is. The board doesn't turn between turns,
just like a real one on a table.

- **Undo last move** takes back the last move or wall. Only the last one, and only in local mode.
- The game is saved on the device, so a reload or a closed tab carries on where you were.
  **End game** ends the game and forgets it.
- When the device is offline, local mode is switched on and locked; it unlocks when the network is back.
  During an online game, going offline shows a message and the game reconnects as soon as you are back online.

Corridor is also an installable web app (a PWA). Once a browser has opened the site, a service worker keeps the
files, so it starts and plays local games without a network. Every request still goes to the network first, so you
always get the newest version when online. Chrome and Android offer to install it; on an iPhone or iPad the page shows
a small tip to use Share → Add to Home Screen, until it is installed or the tip is hidden.
Service workers only run on `https` or `localhost`, so this works on the Cloudflare site, not over the plain `http`
network address of the Python server (local mode itself still works there while the page is open).

## Development

```sh
pip install -r requirements.txt pytest
python -m pytest
```

- `game.py` holds the rules and knows nothing about networking.
- `server.py` serves the page, manages rooms and relays moves. The server checks every move,
  and sends each player the moves and walls that are legal for them.
- `static/index.html` and `static/page.js` are the page around the board: lobby, players, dialogs and the connection.
  `static/games/corridor/` draws the board and holds the text of the rules popup. `static/sw.js` is the service worker and `static/manifest.webmanifest`
  the app manifest.
- `cloudflare/src/backbone/` is shared by every game and `cloudflare/src/games/` has a folder per game. A game supplies
  the `GameRules` in `backbone/rules.ts` and is listed in `games/index.ts`; the rooms know nothing else about it.
- `cloudflare/src/backbone/local-room.ts` is local mode: it runs the same rooms and rules in the browser behind the same
  interface as a WebSocket, so the page talks to it like to a server. `npm run build:client` bundles it into
  `static/local-room.js`, which is committed so the Python server needs no Node.js; a test fails when it is out of date.
- `static/icons/logo.svg` is the logo. `npm run build:icons` makes the app icons from it
  ([@vite-pwa/assets-generator](https://vite-pwa-org.netlify.app/assets-generator/), settings in
  `cloudflare/pwa-assets.config.ts`). `static/screenshots/` holds the screenshots in the manifest.
- `cloudflare/src/games/corridor/game.ts` and `cloudflare/src/backbone/room.ts` are ports of `game.py` and the room logic in `server.py`;
  change both sides together. `cloudflare/src/backbone/server.ts` is the Durable Object that holds a room's sockets,
  and `cloudflare/src/index.ts` is the Worker that routes `/ws` and `/qr.svg` to the right room.

Testing the Cloudflare version:

```sh
cd cloudflare
npm test             # the rules, room logic and local mode, including a port of tests/test_game.py
npm run check        # type check
npm run dev          # then, from the repository root, run the websocket tests against it:
CORRIDOR_TEST_URL=ws://127.0.0.1:8787 python -m pytest tests/test_rooms.py
```
