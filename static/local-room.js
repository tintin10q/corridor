// Generated from cloudflare/src/local-room.ts by npm run build:client. Do not edit.

// src/assert.ts
function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

// src/game.ts
var BOARD_SIZE = 9;
var WALL_GRID_SIZE = BOARD_SIZE - 1;
var HORIZONTAL = "h";
var VERTICAL = "v";
var UP = [-1, 0];
var DOWN = [1, 0];
var LEFT = [0, -1];
var RIGHT = [0, 1];
var DIRECTIONS = [UP, DOWN, LEFT, RIGHT];
var ROW_AXIS = 0;
var COL_AXIS = 1;
var BOTTOM = { start: [8, 4], goalAxis: ROW_AXIS, goalValue: 0 };
var LEFT_SEAT = { start: [4, 0], goalAxis: COL_AXIS, goalValue: 8 };
var TOP = { start: [0, 4], goalAxis: ROW_AXIS, goalValue: 8 };
var RIGHT_SEAT = { start: [4, 8], goalAxis: COL_AXIS, goalValue: 0 };
var SEATS_BY_PLAYER_COUNT = {
  2: [BOTTOM, TOP],
  3: [BOTTOM, LEFT_SEAT, TOP],
  4: [BOTTOM, LEFT_SEAT, TOP, RIGHT_SEAT]
};
var WALLS_PER_PLAYER = { 2: 10, 3: 7, 4: 5 };
function isPlayerCount(value) {
  return value === 2 || value === 3 || value === 4;
}
var IllegalAction = class extends Error {
};
function hasReachedGoal(seat, cell) {
  return cell[seat.goalAxis] === seat.goalValue;
}
function cellKey(cell) {
  return `${cell[0]},${cell[1]}`;
}
function edgeKey(a, b) {
  const [first, second] = [cellKey(a), cellKey(b)].sort();
  return `${first}|${second}`;
}
function wallKey(wall) {
  return `${wall.row},${wall.col},${wall.orientation}`;
}
function blockedEdges(wall) {
  const { row: r, col: c } = wall;
  if (wall.orientation === HORIZONTAL) {
    return [edgeKey([r, c], [r + 1, c]), edgeKey([r, c + 1], [r + 1, c + 1])];
  }
  return [edgeKey([r, c], [r, c + 1]), edgeKey([r + 1, c], [r + 1, c + 1])];
}
function conflictingWalls(wall) {
  const { row: r, col: c } = wall;
  const crossing = { row: r, col: c, orientation: wall.orientation === HORIZONTAL ? VERTICAL : HORIZONTAL };
  const overlapping = wall.orientation === HORIZONTAL ? [{ row: r, col: c - 1, orientation: HORIZONTAL }, { row: r, col: c + 1, orientation: HORIZONTAL }] : [{ row: r - 1, col: c, orientation: VERTICAL }, { row: r + 1, col: c, orientation: VERTICAL }];
  return [wall, crossing, ...overlapping];
}
var ALL_WALLS = Array.from(
  { length: WALL_GRID_SIZE },
  (_, row) => Array.from(
    { length: WALL_GRID_SIZE },
    (_2, col) => [HORIZONTAL, VERTICAL].map((orientation) => ({ row, col, orientation }))
  )
).flat(2);
function step(cell, direction) {
  return [cell[0] + direction[0], cell[1] + direction[1]];
}
function isOnBoard(cell) {
  const [row, col] = cell;
  return 0 <= row && row < BOARD_SIZE && 0 <= col && col < BOARD_SIZE;
}
function perpendicular(direction) {
  const isVerticalDirection = direction === UP || direction === DOWN;
  return isVerticalDirection ? [LEFT, RIGHT] : [UP, DOWN];
}
function isSameCell(a, b) {
  return a[0] === b[0] && a[1] === b[1];
}
var Game = class _Game {
  playerCount;
  seats;
  pawns;
  wallsLeft;
  walls = /* @__PURE__ */ new Map();
  // keeps placing order, like the dict in game.py
  blocked = /* @__PURE__ */ new Set();
  current;
  winner = null;
  constructor(playerCount, firstPlayer = 0) {
    assert(isPlayerCount(playerCount), `player count ${playerCount}`);
    assert(0 <= firstPlayer && firstPlayer < playerCount, `first player ${firstPlayer}`);
    this.playerCount = playerCount;
    this.seats = SEATS_BY_PLAYER_COUNT[playerCount];
    this.pawns = this.seats.map((seat) => seat.start);
    this.wallsLeft = this.seats.map(() => WALLS_PER_PLAYER[playerCount]);
    this.current = firstPlayer;
  }
  static fromData(data) {
    const game = new _Game(data.playerCount, data.current);
    game.pawns = data.pawns;
    game.wallsLeft = data.wallsLeft;
    game.winner = data.winner;
    for (const wall of data.walls) game.addWall(wall);
    return game;
  }
  toData() {
    return {
      playerCount: this.playerCount,
      pawns: this.pawns,
      wallsLeft: this.wallsLeft,
      walls: [...this.walls.values()],
      current: this.current,
      winner: this.winner
    };
  }
  /** Put a wall on the board without any checks or turn handling. */
  addWall(wall) {
    this.walls.set(wallKey(wall), wall);
    for (const edge of blockedEdges(wall)) this.blocked.add(edge);
  }
  // ----- queries -----
  /** True when nothing but pawns stands between two adjacent cells. */
  canStep(origin, target) {
    const isBlockedByWall = this.blocked.has(edgeKey(origin, target));
    return isOnBoard(target) && !isBlockedByWall;
  }
  isFree(cell) {
    return !this.pawns.some((pawn) => isSameCell(pawn, cell));
  }
  legalMoves(player) {
    const pawn = this.pawns[player];
    const moves = [];
    for (const direction of DIRECTIONS) {
      const neighbor = step(pawn, direction);
      if (!this.canStep(pawn, neighbor)) continue;
      if (this.isFree(neighbor)) {
        moves.push(neighbor);
        continue;
      }
      const behind = step(neighbor, direction);
      const canJumpStraight = this.canStep(neighbor, behind) && this.isFree(behind);
      if (canJumpStraight) {
        moves.push(behind);
        continue;
      }
      for (const side of perpendicular(direction)) {
        const diagonal = step(neighbor, side);
        const canJumpDiagonally = this.canStep(neighbor, diagonal) && this.isFree(diagonal);
        if (canJumpDiagonally) moves.push(diagonal);
      }
    }
    return moves;
  }
  hasPathToGoal(player) {
    const seat = this.seats[player];
    const start = this.pawns[player];
    const seen = /* @__PURE__ */ new Set([cellKey(start)]);
    const queue = [start];
    for (const cell of queue) {
      if (hasReachedGoal(seat, cell)) return true;
      for (const direction of DIRECTIONS) {
        const neighbor = step(cell, direction);
        const isUnvisitedAndReachable = !seen.has(cellKey(neighbor)) && this.canStep(cell, neighbor);
        if (isUnvisitedAndReachable) {
          seen.add(cellKey(neighbor));
          queue.push(neighbor);
        }
      }
    }
    return false;
  }
  /** Why this wall cannot be placed right now, or null when it can. */
  wallProblem(wall) {
    const isInsideGrid = 0 <= wall.row && wall.row < WALL_GRID_SIZE && 0 <= wall.col && wall.col < WALL_GRID_SIZE;
    const hasKnownOrientation = wall.orientation === HORIZONTAL || wall.orientation === VERTICAL;
    if (!isInsideGrid || !hasKnownOrientation) return "That is not a wall position.";
    const hasConflict = conflictingWalls(wall).some((other) => this.walls.has(wallKey(other)));
    if (hasConflict) return "That wall overlaps another wall.";
    const newEdges = blockedEdges(wall);
    for (const edge of newEdges) this.blocked.add(edge);
    let everyoneCanFinish;
    try {
      everyoneCanFinish = this.seats.every((_, player) => this.hasPathToGoal(player));
    } finally {
      for (const edge of newEdges) this.blocked.delete(edge);
    }
    if (!everyoneCanFinish) return "That wall would block a player from reaching their goal.";
    return null;
  }
  legalWalls(player) {
    if (!this.wallsLeft[player]) return [];
    return ALL_WALLS.filter((wall) => this.wallProblem(wall) === null);
  }
  // ----- actions -----
  checkTurn(player) {
    if (this.winner !== null) throw new IllegalAction("The game is over.");
    if (player !== this.current) throw new IllegalAction("It is not your turn.");
  }
  move(player, target) {
    this.checkTurn(player);
    const isLegalMove = this.legalMoves(player).some((cell) => isSameCell(cell, target));
    if (!isLegalMove) throw new IllegalAction("You cannot move there.");
    this.pawns[player] = target;
    if (hasReachedGoal(this.seats[player], target)) {
      this.winner = player;
      return;
    }
    this.endTurn();
  }
  placeWall(player, wall) {
    this.checkTurn(player);
    if (!this.wallsLeft[player]) throw new IllegalAction("You have no walls left.");
    const problem = this.wallProblem(wall);
    if (problem !== null) throw new IllegalAction(problem);
    this.addWall({ row: wall.row, col: wall.col, orientation: wall.orientation, player });
    this.wallsLeft[player] -= 1;
    this.endTurn();
  }
  endTurn() {
    this.current = (this.current + 1) % this.playerCount;
  }
  // ----- what the client sees -----
  /** The game as the client expects it: the same shape as Game.to_dict in game.py. */
  viewFor(viewer) {
    const isViewersTurn = viewer === this.current && this.winner === null;
    return {
      pawns: this.pawns,
      goals: this.seats.map((seat) => ({ axis: seat.goalAxis, value: seat.goalValue })),
      walls: [...this.walls.values()],
      walls_left: this.wallsLeft,
      walls_per_player: WALLS_PER_PLAYER[this.playerCount],
      current: this.current,
      winner: this.winner,
      legal_moves: isViewersTurn ? this.legalMoves(viewer) : [],
      legal_walls: isViewersTurn ? this.legalWalls(viewer) : []
    };
  }
};

// src/room.ts
var MAX_NAME_LENGTH = 20;
var MAX_IMAGE_URL_LENGTH = 1e3;
var COLOR_PATTERN = /^#[0-9a-f]{6}$/;
var DEFAULT_COLORS = ["#e63946", "#457b9d", "#2a9d8f", "#f4a261"];
var ClientError = class extends Error {
};
function newRoom(code, message) {
  const playerCount = message.player_count;
  if (!isPlayerCount(playerCount)) throw new ClientError("A game is for 2, 3 or 4 players.");
  return { code, playerCount, players: [], hostToken: null, game: null, gamesPlayed: 0 };
}
function cleanProfile(message, seat, takenColors) {
  const name = String(message.name ?? "").trim().slice(0, MAX_NAME_LENGTH) || `Player ${seat + 1}`;
  const requestedColor = String(message.color ?? "").toLowerCase();
  const isUsableColor = COLOR_PATTERN.test(requestedColor) && !takenColors.has(requestedColor);
  const color = isUsableColor ? requestedColor : DEFAULT_COLORS.find((c) => !takenColors.has(c));
  assert(color !== void 0, "there are more default colours than seats");
  const image = String(message.image ?? "").trim();
  const isWebImage = /^https?:\/\//.test(image) && image.length <= MAX_IMAGE_URL_LENGTH;
  return { name, color, image: isWebImage ? image : null };
}
function isFull(room) {
  return room.players.length === room.playerCount;
}
function seatOf(room, token) {
  const seat = room.players.findIndex((player) => player.token === token);
  assert(seat !== -1, "the token belongs to a player in this room");
  return seat;
}
function startGame(room) {
  const firstPlayer = room.gamesPlayed % room.playerCount;
  room.game = new Game(room.playerCount, firstPlayer).toData();
  room.gamesPlayed += 1;
}
function takeSeat(room, message, newToken) {
  const token = message.token;
  const returningPlayer = room.players.find((player2) => token && player2.token === token);
  if (returningPlayer !== void 0) return returningPlayer;
  if (isFull(room)) throw new ClientError("This room is full.");
  const seat = room.players.length;
  const takenColors = new Set(room.players.map((player2) => player2.color));
  const player = { token: newToken, ...cleanProfile(message, seat, takenColors) };
  room.players.push(player);
  room.hostToken ??= player.token;
  if (isFull(room)) startGame(room);
  return player;
}
function removePlayer(room, token, connectedTokens) {
  room.players.splice(seatOf(room, token), 1);
  room.game = null;
  if (room.hostToken !== token) return;
  const connectedPlayers = room.players.filter((player) => connectedTokens.has(player.token));
  room.hostToken = (connectedPlayers[0] ?? room.players[0])?.token ?? null;
}
function applyHostAction(room, token, message, connectedTokens) {
  if (room.hostToken !== token) throw new ClientError("Only the host can do that.");
  const kind = message.type;
  if (kind === "end_room") {
    const dismissals = room.players.map((player) => ({ token: player.token, message: "The host ended the room." }));
    room.players = [];
    return dismissals;
  }
  if (kind === "restart") {
    if (!isFull(room)) throw new ClientError("Waiting for all players to join.");
    startGame(room);
    return [];
  }
  assert(kind === "kick", `not a host action: ${String(kind)}`);
  const target = room.players[Number(message.seat)];
  if (target === void 0) throw new ClientError("There is no such player.");
  if (target.token === token) throw new ClientError("You cannot kick yourself. Leave the room instead.");
  removePlayer(room, target.token, connectedTokens);
  return [{ token: target.token, message: "The host removed you from the room." }];
}
function toInteger(value) {
  const number = Number(value);
  if (value === null || value === "" || !Number.isInteger(number)) throw new ClientError("Malformed action.");
  return number;
}
function applyGameAction(room, token, message) {
  if (room.game === null) throw new ClientError("Waiting for all players to join.");
  const seat = seatOf(room, token);
  const game = Game.fromData(room.game);
  try {
    if (message.type === "move") {
      game.move(seat, [toInteger(message.row), toInteger(message.col)]);
    } else if (message.type === "wall") {
      const orientation = message.orientation;
      const isOrientation = orientation === HORIZONTAL || orientation === VERTICAL;
      if (!isOrientation) throw new IllegalAction("That is not a wall position.");
      game.placeWall(seat, { row: toInteger(message.row), col: toInteger(message.col), orientation });
    } else {
      throw new ClientError(`Unknown action '${String(message.type)}'.`);
    }
  } catch (error) {
    if (error instanceof IllegalAction) throw new ClientError(error.message);
    throw error;
  }
  room.game = game.toData();
}
function applyAction(room, token, message, connectedTokens) {
  const kind = message.type;
  if (kind === "leave") {
    removePlayer(room, token, connectedTokens);
    return [{ token, message: "You left the room." }];
  }
  const isHostAction = kind === "kick" || kind === "restart" || kind === "end_room";
  if (isHostAction) return applyHostAction(room, token, message, connectedTokens);
  if (kind === "rematch") {
    const isGameOver = room.game !== null && room.game.winner !== null;
    if (!isGameOver) throw new ClientError("You can only start a new game once this one is over.");
    startGame(room);
    return [];
  }
  applyGameAction(room, token, message);
  return [];
}
function stateFor(room, seat, connectedTokens) {
  assert(room.hostToken !== null, "a room with players has a host");
  return {
    type: "state",
    room: room.code,
    player_count: room.playerCount,
    you: seat,
    host: seatOf(room, room.hostToken),
    players: room.players.map((player) => ({
      name: player.name,
      color: player.color,
      image: player.image,
      connected: connectedTokens.has(player.token)
    })),
    game: room.game === null ? null : Game.fromData(room.game).viewFor(seat)
  };
}

// src/local-room.ts
var LOCAL_ROOM = "LOCAL";
var SAVE_KEY = "quoridor-local-game";
var COLOR_NAMES = ["Red", "Blue", "Green", "Orange"];
var HOST_TOKEN = tokenOf(0);
var WEBSOCKET_OPEN = 1;
function tokenOf(seat) {
  return `seat-${seat}`;
}
function copyOf(room) {
  return JSON.parse(JSON.stringify(room));
}
var LocalRoom = class {
  constructor(storage) {
    this.storage = storage;
    queueMicrotask(() => this.onopen?.());
  }
  storage;
  readyState = WEBSOCKET_OPEN;
  onopen = null;
  onmessage = null;
  onclose = null;
  saved = null;
  send(text) {
    const message = JSON.parse(text);
    try {
      this.handle(message);
    } catch (error) {
      if (!(error instanceof ClientError)) throw error;
      this.reply({ type: "error", message: error.message });
    }
  }
  close() {
  }
  handle(message) {
    const kind = message.type;
    if (kind === "create") return this.create(message);
    if (kind === "join") return this.resume();
    assert(this.saved !== null, "the page only acts after joining");
    const isEnding = kind === "leave" || kind === "end_room";
    if (isEnding) return this.end();
    if (kind === "undo") return this.undo(this.saved);
    this.act(this.saved, message);
  }
  create(message) {
    const room = newRoom(LOCAL_ROOM, message);
    for (let seat = 0; seat < room.playerCount; seat++) {
      takeSeat(room, { name: COLOR_NAMES[seat], color: DEFAULT_COLORS[seat] }, tokenOf(seat));
    }
    this.saved = { room, beforeLastTurn: null };
    this.joined();
  }
  resume() {
    const text = this.storage.getItem(SAVE_KEY);
    if (text === null) {
      this.reply({ type: "removed", message: "The local game is no longer saved on this device." });
      return;
    }
    this.saved = JSON.parse(text);
    this.joined();
  }
  joined() {
    this.reply({ type: "joined", room: LOCAL_ROOM, seat: 0, token: HOST_TOKEN, join_url: "" });
    this.saveAndShow();
  }
  /** Moves and walls are made by whoever's turn it is; everything else by the host, seat 0. */
  act(saved, message) {
    const game = saved.room.game;
    const isTurn = message.type === "move" || message.type === "wall";
    const token = isTurn && game !== null ? tokenOf(game.current) : HOST_TOKEN;
    const before = copyOf(saved.room);
    applyAction(saved.room, token, message, this.everyone(saved.room));
    saved.beforeLastTurn = isTurn ? before : null;
    this.saveAndShow();
  }
  undo(saved) {
    if (saved.beforeLastTurn === null) throw new ClientError("There is nothing to undo.");
    saved.room = saved.beforeLastTurn;
    saved.beforeLastTurn = null;
    this.saveAndShow();
  }
  end() {
    this.saved = null;
    this.storage.removeItem(SAVE_KEY);
    this.reply({ type: "removed", message: "" });
  }
  everyone(room) {
    return new Set(room.players.map((player) => player.token));
  }
  /** Show the board from the seat whose turn it is, so their moves and walls are clickable. */
  saveAndShow() {
    const saved = this.saved;
    assert(saved !== null, "there is a game to show");
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(saved));
    } catch {
    }
    const viewer = saved.room.game?.current ?? 0;
    const state = stateFor(saved.room, viewer, this.everyone(saved.room));
    this.reply({ ...state, local: true, can_undo: saved.beforeLastTurn !== null });
  }
  reply(message) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
};
export {
  LOCAL_ROOM,
  LocalRoom
};
