/**
 * Rooms, seats and host controls, without any networking: the Durable Object in server.ts
 * loads a RoomData from storage, calls these functions, saves it and sends the results.
 * This mirrors the Room logic in server.py; keep the two in step.
 */

import { assert } from "./assert";
import { Game, type GameData, HORIZONTAL, IllegalAction, VERTICAL, isPlayerCount } from "./game";

export const MAX_NAME_LENGTH = 20;
export const MAX_IMAGE_URL_LENGTH = 1000;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/;
export const DEFAULT_COLORS = ["#e63946", "#457b9d", "#2a9d8f", "#d64c9f"];

/** A request we refuse. The message is shown to the player. */
export class ClientError extends Error {}

export interface Player {
  token: string;
  name: string;
  color: string;
  image: string | null;
}

export interface RoomData {
  code: string;
  playerCount: number;
  players: Player[];
  hostToken: string | null;
  game: GameData | null;
  gamesPlayed: number;
}

/** Someone who must be told they are no longer in the room, and whose connection must close. */
export interface Dismissal {
  token: string;
  message: string;
}

// Messages come straight from JSON.parse, so every field is checked before use.
export type Message = Record<string, unknown>;

export function newRoom(code: string, message: Message): RoomData {
  const playerCount = message.player_count;
  if (!isPlayerCount(playerCount)) throw new ClientError("A game is for 2, 3 or 4 players.");
  return { code, playerCount, players: [], hostToken: null, game: null, gamesPlayed: 0 };
}

export function cleanProfile(message: Message, seat: number, takenColors: Set<string>): Omit<Player, "token"> {
  const name = String(message.name ?? "").trim().slice(0, MAX_NAME_LENGTH) || `Player ${seat + 1}`;

  const requestedColor = String(message.color ?? "").toLowerCase();
  const isUsableColor = COLOR_PATTERN.test(requestedColor) && !takenColors.has(requestedColor);
  const color = isUsableColor ? requestedColor : DEFAULT_COLORS.find((c) => !takenColors.has(c));
  assert(color !== undefined, "there are more default colours than seats");

  const image = String(message.image ?? "").trim();
  const isWebImage = /^https?:\/\//.test(image) && image.length <= MAX_IMAGE_URL_LENGTH;
  return { name, color, image: isWebImage ? image : null };
}

export function isFull(room: RoomData): boolean {
  return room.players.length === room.playerCount;
}

export function seatOf(room: RoomData, token: string): number {
  const seat = room.players.findIndex((player) => player.token === token);
  assert(seat !== -1, "the token belongs to a player in this room");
  return seat;
}

export function startGame(room: RoomData): void {
  const firstPlayer = room.gamesPlayed % room.playerCount;
  room.game = new Game(room.playerCount, firstPlayer).toData();
  room.gamesPlayed += 1;
}

/**
 * Seat a player, or give a returning player their seat back when the token matches.
 * The caller closes any older connection that still holds a returning player's seat.
 */
export function takeSeat(room: RoomData, message: Message, newToken: string): Player {
  const token = message.token;
  const returningPlayer = room.players.find((player) => token && player.token === token);
  if (returningPlayer !== undefined) return returningPlayer;

  if (isFull(room)) throw new ClientError("This room is full.");
  const seat = room.players.length;
  const takenColors = new Set(room.players.map((player) => player.color));
  const player: Player = { token: newToken, ...cleanProfile(message, seat, takenColors) };
  room.players.push(player);
  room.hostToken ??= player.token;
  if (isFull(room)) startGame(room);
  return player;
}

/** Free the player's seat. A game in progress cannot go on without them, so it is abandoned. */
export function removePlayer(room: RoomData, token: string, connectedTokens: Set<string>): void {
  room.players.splice(seatOf(room, token), 1);
  room.game = null;
  if (room.hostToken !== token) return;
  const connectedPlayers = room.players.filter((player) => connectedTokens.has(player.token));
  room.hostToken = (connectedPlayers[0] ?? room.players[0])?.token ?? null;
}

function applyHostAction(room: RoomData, token: string, message: Message, connectedTokens: Set<string>): Dismissal[] {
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
  if (target === undefined) throw new ClientError("There is no such player.");
  if (target.token === token) throw new ClientError("You cannot kick yourself. Leave the room instead.");
  removePlayer(room, target.token, connectedTokens);
  return [{ token: target.token, message: "The host removed you from the room." }];
}

function toInteger(value: unknown): number {
  const number = Number(value);
  if (value === null || value === "" || !Number.isInteger(number)) throw new ClientError("Malformed action.");
  return number;
}

function applyGameAction(room: RoomData, token: string, message: Message): void {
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

/** Apply what a seated player asked for. Returns who must leave the room because of it. */
export function applyAction(room: RoomData, token: string, message: Message, connectedTokens: Set<string>): Dismissal[] {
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

/** The room as one player sees it: the same shape as Room.state_for in server.py. */
export function stateFor(room: RoomData, seat: number, connectedTokens: Set<string>): object {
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
      connected: connectedTokens.has(player.token),
    })),
    game: room.game === null ? null : Game.fromData(room.game).viewFor(seat),
  };
}
