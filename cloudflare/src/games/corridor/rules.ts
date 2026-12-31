/** Connects the Corridor rules in game.ts to the rooms. */

import { ClientError, IllegalAction, type Message, toInteger } from "../../backbone/message";
import type { GameRules } from "../../backbone/rules";
import { type Cell, Game, type GameData, HORIZONTAL, PLAYER_COUNTS, VERTICAL, type Wall } from "./game";

type CorridorMove = { type: "move"; target: Cell } | { type: "wall"; wall: Wall };

export const corridorRules: GameRules<GameData, CorridorMove> = {
  playerCounts: PLAYER_COUNTS,

  setup(playerCount, firstPlayer) {
    return new Game(playerCount, firstPlayer).toData();
  },

  currentPlayer(state) {
    return state.current;
  },

  winner(state) {
    return state.winner;
  },

  parseMove(message: Message): CorridorMove {
    if (message.type === "move") {
      return { type: "move", target: [toInteger(message.row), toInteger(message.col)] };
    }
    if (message.type === "wall") {
      const orientation = message.orientation;
      const isOrientation = orientation === HORIZONTAL || orientation === VERTICAL;
      if (!isOrientation) throw new IllegalAction("That is not a wall position.");
      return { type: "wall", wall: { row: toInteger(message.row), col: toInteger(message.col), orientation } };
    }
    throw new ClientError(`Unknown action '${String(message.type)}'.`);
  },

  play(state, seat, move) {
    const game = Game.fromData(state);
    if (move.type === "move") game.move(seat, move.target);
    else game.placeWall(seat, move.wall);
    return game.toData();
  },

  viewFor(state, seat) {
    return Game.fromData(state).viewFor(seat);
  },
};
