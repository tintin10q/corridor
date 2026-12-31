/**
 * What a game must supply to be played in a room. The rooms know nothing else about it.
 *
 * State is plain JSON data: it is kept in the Durable Object's storage and in localStorage.
 */

import type { Message } from "./message";

/** What every game tells the page. A game adds its own fields for its board. */
export interface GameView {
  current: number;
  winner: number | null;
}

export interface GameRules<State, Move> {
  readonly playerCounts: readonly number[];
  setup(playerCount: number, firstPlayer: number): State;
  currentPlayer(state: State): number;
  winner(state: State): number | null;
  /** Turn a player's message into a move, or throw a ClientError when it is not one. */
  parseMove(message: Message): Move;
  /** The state after this move, or an IllegalAction when the rules do not allow it. */
  play(state: State, seat: number, move: Move): State;
  /** The game as the player in this seat sees it, with only their own legal moves. */
  viewFor(state: State, seat: number): GameView;
}
