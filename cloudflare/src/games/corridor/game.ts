/**
 * Corridor rules for 2, 3 and 4 players, following the official rulebook.
 * This is a line-by-line port of game.py; keep the two in step.
 *
 * The rulebook has no 3-player variant. Ours uses the 4-player rules with 7 walls
 * each and the right-hand seat left empty.
 *
 * Cells are [row, col] pairs on a 9x9 board, row 0 at the top.
 * A wall is anchored at the intersection below and to the right of cell (row, col)
 * and is two cells long:
 *   - a horizontal wall at (r, c) separates rows r and r+1 for columns c and c+1;
 *   - a vertical wall at (r, c) separates columns c and c+1 for rows r and r+1.
 */

import { assert } from "../../backbone/assert";
import { IllegalAction } from "../../backbone/message";
import type { GameView } from "../../backbone/rules";

export const BOARD_SIZE = 9;
export const WALL_GRID_SIZE = BOARD_SIZE - 1;
export const HORIZONTAL = "h";
export const VERTICAL = "v";

export type Orientation = typeof HORIZONTAL | typeof VERTICAL;
export type Cell = readonly [row: number, col: number];

export interface Wall {
  row: number;
  col: number;
  orientation: Orientation;
}

export interface PlacedWall extends Wall {
  player: number;
}

const UP: Cell = [-1, 0];
const DOWN: Cell = [1, 0];
const LEFT: Cell = [0, -1];
const RIGHT: Cell = [0, 1];
const DIRECTIONS = [UP, DOWN, LEFT, RIGHT];

const ROW_AXIS = 0;
const COL_AXIS = 1;

interface Seat {
  start: Cell;
  goalAxis: typeof ROW_AXIS | typeof COL_AXIS;
  goalValue: number;
}

// Seats are listed in turn order. With 3 or 4 players the turn passes clockwise:
// bottom, left, top, right.
const BOTTOM: Seat = { start: [8, 4], goalAxis: ROW_AXIS, goalValue: 0 };
const LEFT_SEAT: Seat = { start: [4, 0], goalAxis: COL_AXIS, goalValue: 8 };
const TOP: Seat = { start: [0, 4], goalAxis: ROW_AXIS, goalValue: 8 };
const RIGHT_SEAT: Seat = { start: [4, 8], goalAxis: COL_AXIS, goalValue: 0 };

const SEATS_BY_PLAYER_COUNT: Record<number, readonly Seat[]> = {
  2: [BOTTOM, TOP],
  3: [BOTTOM, LEFT_SEAT, TOP],
  4: [BOTTOM, LEFT_SEAT, TOP, RIGHT_SEAT],
};

export const WALLS_PER_PLAYER: Record<number, number> = { 2: 10, 3: 7, 4: 5 };

export const PLAYER_COUNTS = [2, 3, 4];

function hasReachedGoal(seat: Seat, cell: Cell): boolean {
  return cell[seat.goalAxis] === seat.goalValue;
}

function cellKey(cell: Cell): string {
  return `${cell[0]},${cell[1]}`;
}

/** The same key for (a, b) and (b, a), like the frozenset in game.py. */
function edgeKey(a: Cell, b: Cell): string {
  const [first, second] = [cellKey(a), cellKey(b)].sort();
  return `${first}|${second}`;
}

function wallKey(wall: Wall): string {
  return `${wall.row},${wall.col},${wall.orientation}`;
}

export function blockedEdges(wall: Wall): [string, string] {
  const { row: r, col: c } = wall;
  if (wall.orientation === HORIZONTAL) {
    return [edgeKey([r, c], [r + 1, c]), edgeKey([r, c + 1], [r + 1, c + 1])];
  }
  return [edgeKey([r, c], [r, c + 1]), edgeKey([r + 1, c], [r + 1, c + 1])];
}

/** Walls that would overlap or cross this one. */
function conflictingWalls(wall: Wall): Wall[] {
  const { row: r, col: c } = wall;
  const crossing: Wall = { row: r, col: c, orientation: wall.orientation === HORIZONTAL ? VERTICAL : HORIZONTAL };
  const overlapping: Wall[] =
    wall.orientation === HORIZONTAL
      ? [{ row: r, col: c - 1, orientation: HORIZONTAL }, { row: r, col: c + 1, orientation: HORIZONTAL }]
      : [{ row: r - 1, col: c, orientation: VERTICAL }, { row: r + 1, col: c, orientation: VERTICAL }];
  return [wall, crossing, ...overlapping];
}

const ALL_WALLS: readonly Wall[] = Array.from({ length: WALL_GRID_SIZE }, (_, row) =>
  Array.from({ length: WALL_GRID_SIZE }, (_, col) =>
    [HORIZONTAL, VERTICAL].map((orientation) => ({ row, col, orientation: orientation as Orientation })),
  ),
).flat(2);

function step(cell: Cell, direction: Cell): Cell {
  return [cell[0] + direction[0], cell[1] + direction[1]];
}

function isOnBoard(cell: Cell): boolean {
  const [row, col] = cell;
  return 0 <= row && row < BOARD_SIZE && 0 <= col && col < BOARD_SIZE;
}

function perpendicular(direction: Cell): [Cell, Cell] {
  const isVerticalDirection = direction === UP || direction === DOWN;
  return isVerticalDirection ? [LEFT, RIGHT] : [UP, DOWN];
}

function isSameCell(a: Cell, b: Cell): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/** Everything needed to rebuild a Game: what the Durable Object keeps in storage. */
export interface GameData {
  playerCount: number;
  pawns: Cell[];
  wallsLeft: number[];
  walls: PlacedWall[];
  current: number;
  winner: number | null;
}

/** The game as the client expects it: the same shape as Game.to_dict in game.py. */
export interface CorridorView extends GameView {
  pawns: Cell[];
  goals: { axis: number; value: number }[];
  walls: PlacedWall[];
  walls_left: number[];
  walls_per_player: number;
  legal_moves: Cell[];
  legal_walls: Wall[];
}

export class Game {
  readonly playerCount: number;
  readonly seats: readonly Seat[];
  pawns: Cell[];
  wallsLeft: number[];
  walls = new Map<string, PlacedWall>(); // keeps placing order, like the dict in game.py
  blocked = new Set<string>();
  current: number;
  winner: number | null = null;

  constructor(playerCount: number, firstPlayer = 0) {
    assert(PLAYER_COUNTS.includes(playerCount), `player count ${playerCount}`);
    assert(0 <= firstPlayer && firstPlayer < playerCount, `first player ${firstPlayer}`);
    this.playerCount = playerCount;
    this.seats = SEATS_BY_PLAYER_COUNT[playerCount];
    this.pawns = this.seats.map((seat) => seat.start);
    this.wallsLeft = this.seats.map(() => WALLS_PER_PLAYER[playerCount]);
    this.current = firstPlayer;
  }

  static fromData(data: GameData): Game {
    const game = new Game(data.playerCount, data.current);
    game.pawns = data.pawns;
    game.wallsLeft = data.wallsLeft;
    game.winner = data.winner;
    for (const wall of data.walls) game.addWall(wall);
    return game;
  }

  toData(): GameData {
    return {
      playerCount: this.playerCount,
      pawns: this.pawns,
      wallsLeft: this.wallsLeft,
      walls: [...this.walls.values()],
      current: this.current,
      winner: this.winner,
    };
  }

  /** Put a wall on the board without any checks or turn handling. */
  addWall(wall: PlacedWall): void {
    this.walls.set(wallKey(wall), wall);
    for (const edge of blockedEdges(wall)) this.blocked.add(edge);
  }

  // ----- queries -----

  /** True when nothing but pawns stands between two adjacent cells. */
  canStep(origin: Cell, target: Cell): boolean {
    const isBlockedByWall = this.blocked.has(edgeKey(origin, target));
    return isOnBoard(target) && !isBlockedByWall;
  }

  isFree(cell: Cell): boolean {
    return !this.pawns.some((pawn) => isSameCell(pawn, cell));
  }

  legalMoves(player: number): Cell[] {
    const pawn = this.pawns[player];
    const moves: Cell[] = [];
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

  hasPathToGoal(player: number): boolean {
    const seat = this.seats[player];
    const start = this.pawns[player];
    const seen = new Set([cellKey(start)]);
    const queue: Cell[] = [start];
    for (const cell of queue) {  // the loop also visits cells pushed while it runs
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
  wallProblem(wall: Wall): string | null {
    const isInsideGrid = 0 <= wall.row && wall.row < WALL_GRID_SIZE && 0 <= wall.col && wall.col < WALL_GRID_SIZE;
    const hasKnownOrientation = wall.orientation === HORIZONTAL || wall.orientation === VERTICAL;
    if (!isInsideGrid || !hasKnownOrientation) return "That is not a wall position.";
    const hasConflict = conflictingWalls(wall).some((other) => this.walls.has(wallKey(other)));
    if (hasConflict) return "That wall overlaps another wall.";

    const newEdges = blockedEdges(wall);
    for (const edge of newEdges) this.blocked.add(edge);
    let everyoneCanFinish: boolean;
    try {
      everyoneCanFinish = this.seats.every((_, player) => this.hasPathToGoal(player));
    } finally {
      for (const edge of newEdges) this.blocked.delete(edge);
    }
    if (!everyoneCanFinish) return "That wall would block a player from reaching their goal.";
    return null;
  }

  legalWalls(player: number): Wall[] {
    if (!this.wallsLeft[player]) return [];
    return ALL_WALLS.filter((wall) => this.wallProblem(wall) === null);
  }

  // ----- actions -----

  checkTurn(player: number): void {
    if (this.winner !== null) throw new IllegalAction("The game is over.");
    if (player !== this.current) throw new IllegalAction("It is not your turn.");
  }

  move(player: number, target: Cell): void {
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

  placeWall(player: number, wall: Wall): void {
    this.checkTurn(player);
    if (!this.wallsLeft[player]) throw new IllegalAction("You have no walls left.");
    const problem = this.wallProblem(wall);
    if (problem !== null) throw new IllegalAction(problem);
    this.addWall({ row: wall.row, col: wall.col, orientation: wall.orientation, player });
    this.wallsLeft[player] -= 1;
    this.endTurn();
  }

  endTurn(): void {
    this.current = (this.current + 1) % this.playerCount;
  }

  // ----- what the client sees -----

  viewFor(viewer: number): CorridorView {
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
      legal_walls: isViewersTurn ? this.legalWalls(viewer) : [],
    };
  }
}
