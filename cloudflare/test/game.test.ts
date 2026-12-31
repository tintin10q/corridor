// A port of tests/test_game.py, so both rule implementations are held to the same cases.
import { describe, expect, test } from "vitest";

import { type Cell, Game, HORIZONTAL, VERTICAL, type Wall, blockedEdges } from "../src/games/corridor/game";

const h = (row: number, col: number): Wall => ({ row, col, orientation: HORIZONTAL });
const v = (row: number, col: number): Wall => ({ row, col, orientation: VERTICAL });

/** Set up a position without spending turns or walls. */
function placeWallsDirectly(game: Game, ...walls: Wall[]): void {
  for (const wall of walls) game.addWall({ ...wall, player: 0 });
}

function sortedCells(cells: Cell[]): Cell[] {
  return [...cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

describe("setup", () => {
  test("two players", () => {
    const game = new Game(2);
    expect(game.pawns).toEqual([[8, 4], [0, 4]]);
    expect(game.wallsLeft).toEqual([10, 10]);
  });

  test("three players", () => {
    const game = new Game(3);
    expect(game.pawns).toEqual([[8, 4], [4, 0], [0, 4]]);
    expect(game.wallsLeft).toEqual([7, 7, 7]);
  });

  test("four players", () => {
    const game = new Game(4);
    expect(game.pawns).toEqual([[8, 4], [4, 0], [0, 4], [4, 8]]);
    expect(game.wallsLeft).toEqual([5, 5, 5, 5]);
  });

  test("first player option rotates start", () => {
    expect(new Game(4, 2).current).toBe(2);
  });

  test("other player counts are a bug", () => {
    expect(() => new Game(5)).toThrow("Assertion failed");
  });
});

describe("turns", () => {
  test("three player turns go bottom, left, top", () => {
    const game = new Game(3);
    game.move(0, [7, 4]);
    expect(game.current).toBe(1);
    game.move(1, [4, 1]);
    expect(game.current).toBe(2);
    game.move(2, [1, 4]);
    expect(game.current).toBe(0);
  });

  test("turns alternate and wrong turn is refused", () => {
    const game = new Game(2);
    game.move(0, [7, 4]);
    expect(() => game.move(0, [6, 4])).toThrow("not your turn");
    game.move(1, [1, 4]);
    expect(game.current).toBe(0);
  });
});

describe("moves", () => {
  test("simple moves from start", () => {
    expect(sortedCells(new Game(2).legalMoves(0))).toEqual([[7, 4], [8, 3], [8, 5]]);
  });

  test("wall blocks movement", () => {
    const game = new Game(2);
    placeWallsDirectly(game, h(7, 4));
    expect(game.legalMoves(0)).not.toContainEqual([7, 4]);
  });

  test("straight jump over pawn", () => {
    const game = new Game(2);
    game.pawns = [[5, 4], [4, 4]];
    expect(game.legalMoves(0)).toContainEqual([3, 4]);
    expect(game.legalMoves(0)).not.toContainEqual([4, 4]);
  });

  test("diagonal jump when wall behind pawn", () => {
    const game = new Game(2);
    game.pawns = [[5, 4], [4, 4]];
    placeWallsDirectly(game, h(3, 4));
    const moves = game.legalMoves(0);
    expect(moves).not.toContainEqual([3, 4]);
    expect(moves).toContainEqual([4, 3]);
    expect(moves).toContainEqual([4, 5]);
  });

  test("diagonal jump when board edge behind pawn", () => {
    const game = new Game(2);
    game.pawns = [[1, 4], [0, 4]];
    const moves = game.legalMoves(0);
    expect(moves).toContainEqual([0, 3]);
    expect(moves).toContainEqual([0, 5]);
  });

  test("diagonal jump respects side wall", () => {
    const game = new Game(2);
    game.pawns = [[5, 4], [4, 4]];
    placeWallsDirectly(game, h(3, 4), v(3, 4));
    const moves = game.legalMoves(0);
    expect(moves).not.toContainEqual([4, 5]);
    expect(moves).toContainEqual([4, 3]);
  });

  test("cannot jump two pawns", () => {
    const game = new Game(4);
    game.pawns = [[6, 4], [5, 4], [4, 4], [0, 0]];
    const moves = game.legalMoves(0);
    expect(moves).not.toContainEqual([4, 4]);
    expect(moves).not.toContainEqual([3, 4]);
    expect(moves).toContainEqual([5, 3]);
    expect(moves).toContainEqual([5, 5]);
  });
});

describe("walls", () => {
  test("overlapping and crossing walls are refused", () => {
    const game = new Game(2);
    game.placeWall(0, h(3, 3));
    for (const wall of [h(3, 3), h(3, 4), h(3, 2), v(3, 3)]) {
      expect(() => game.placeWall(1, wall)).toThrow("overlaps");
    }
    game.placeWall(1, h(3, 5));
  });

  test("wall that traps a player is refused", () => {
    const game = new Game(2);
    // Wall in the top player's pawn left and right; a wall below would close the box.
    placeWallsDirectly(game, v(0, 3), v(0, 4));
    game.pawns = [[8, 0], [0, 4]];
    const closingWall = h(1, 4);
    expect(() => game.placeWall(0, closingWall)).toThrow("block");
    expect(game.legalWalls(0)).not.toContainEqual(closingWall);
    expect(game.blocked.has(blockedEdges(closingWall)[0])).toBe(false);
  });

  test("three player wall that traps the left player is refused", () => {
    const game = new Game(3);
    // Wall in the left player's pawn on its right and below; a wall above would close the box.
    placeWallsDirectly(game, v(3, 0), h(4, 0));
    expect(() => game.placeWall(0, h(2, 0))).toThrow("block");
  });

  test("walls remember who placed them", () => {
    const game = new Game(3);
    game.placeWall(0, h(3, 3));
    game.placeWall(1, v(5, 5));
    expect(game.viewFor(2)).toMatchObject({
      walls: [
        { row: 3, col: 3, orientation: HORIZONTAL, player: 0 },
        { row: 5, col: 5, orientation: VERTICAL, player: 1 },
      ],
    });
  });

  test("wall count runs out", () => {
    const game = new Game(4);
    game.wallsLeft[0] = 0;
    expect(() => game.placeWall(0, h(0, 0))).toThrow("no walls");
    expect(game.legalWalls(0)).toEqual([]);
  });

  test("a fresh board allows every wall", () => {
    expect(new Game(2).legalWalls(0)).toHaveLength(8 * 8 * 2);
  });
});

describe("winning", () => {
  test("reaching goal wins and ends game", () => {
    const game = new Game(4);
    game.pawns = [[1, 4], [4, 0], [8, 8], [4, 8]];
    game.move(0, [0, 4]);
    expect(game.winner).toBe(0);
    expect(() => game.move(1, [4, 1])).toThrow("over");
  });

  test("three player left seat wins on right edge", () => {
    const game = new Game(3, 1);
    game.pawns = [[8, 4], [4, 7], [0, 4]];
    game.move(1, [4, 8]);
    expect(game.winner).toBe(1);
  });
});

describe("storage", () => {
  test("a game survives a round trip through its data", () => {
    const game = new Game(2);
    game.placeWall(0, h(3, 3));
    game.move(1, [1, 4]);
    const restored = Game.fromData(structuredClone(game.toData()));
    expect(restored.viewFor(0)).toEqual(game.viewFor(0));
    expect(() => restored.placeWall(0, h(3, 4))).toThrow("overlaps");
  });
});
