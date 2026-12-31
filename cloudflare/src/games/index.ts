/** Every game a room can play. A new game is added here and gets its own folder. */

import type { GameRules } from "../backbone/rules";
import { corridorRules } from "./corridor/rules";

const GAMES = {
  corridor: corridorRules,
};

export type GameId = keyof typeof GAMES;

export const DEFAULT_GAME: GameId = "corridor";

/** A room only hands a game the state that same game made, so the room need not know its type. */
export function rulesOf(gameId: GameId): GameRules<unknown, unknown> {
  return GAMES[gameId] as GameRules<unknown, unknown>;
}
