import { describe, expect, test } from "vitest";

import { ClientError } from "../src/backbone/message";
import {
  DEFAULT_COLORS,
  type RoomData,
  applyAction,
  cleanProfile,
  newRoom,
  removePlayer,
  restoreRoom,
  stateFor,
  takeSeat,
} from "../src/backbone/room";

const nobodyConnected = new Set<string>();

function roomWith(playerCount: number, ...names: string[]): RoomData {
  const room = newRoom("ABCD", { player_count: playerCount });
  names.forEach((name, seat) => takeSeat(room, { name }, `token-${seat}`));
  return room;
}

describe("profiles", () => {
  test("valid choices are kept", () => {
    const profile = cleanProfile({ name: " Ada ", color: "#ABCDEF", image: "https://x.test/a.png" }, 0, new Set());
    expect(profile).toEqual({ name: "Ada", color: "#abcdef", image: "https://x.test/a.png" });
  });

  test("bad input falls back", () => {
    const profile = cleanProfile({ name: "", color: "red", image: "javascript:alert(1)" }, 2, new Set());
    expect(profile).toEqual({ name: "Player 3", color: DEFAULT_COLORS[0], image: null });
  });

  test("a colour already taken is avoided", () => {
    expect(cleanProfile({ color: "#e63946" }, 1, new Set(["#e63946"])).color).toBe(DEFAULT_COLORS[1]);
  });
});

describe("rooms", () => {
  test.each([2, 3, 4])("can be made for %i players", (playerCount) => {
    expect(newRoom("ABCD", { player_count: playerCount }).playerCount).toBe(playerCount);
  });

  test.each([1, 5, "3", null])("refuse %s players", (playerCount) => {
    expect(() => newRoom("ABCD", { player_count: playerCount })).toThrow(ClientError);
  });

  test("the game starts when every seat is filled, and a full room refuses more", () => {
    const room = roomWith(3, "A", "B");
    expect(room.game).toBeNull();
    takeSeat(room, { name: "C" }, "token-2");
    expect(room.game).not.toBeNull();
    expect(() => takeSeat(room, { name: "D" }, "token-3")).toThrow("full");
  });

  test("a matching token gets the same seat back", () => {
    const room = roomWith(2, "A", "B");
    expect(takeSeat(room, { token: "token-1", name: "Someone else" }, "new").name).toBe("B");
    expect(room.players).toHaveLength(2);
  });

  test("a room saved before there were several games is a Corridor room", () => {
    const { gameId, ...savedRoom } = roomWith(2, "A", "B");
    expect(restoreRoom(savedRoom)).toEqual({ ...savedRoom, gameId: "corridor" });
  });

  test("host passes to a connected player over an offline one", () => {
    const room = roomWith(4, "Host", "Offline", "Online");
    removePlayer(room, "token-0", new Set(["token-0", "token-2"]));
    expect(room.hostToken).toBe("token-2");
  });

  test("only the host can kick, and not themselves", () => {
    const room = roomWith(2, "Host", "Guest");
    expect(() => applyAction(room, "token-1", { type: "kick", seat: 0 }, nobodyConnected)).toThrow("Only the host");
    expect(() => applyAction(room, "token-0", { type: "kick", seat: 0 }, nobodyConnected)).toThrow("kick yourself");
    const dismissals = applyAction(room, "token-0", { type: "kick", seat: 1 }, nobodyConnected);
    expect(dismissals).toEqual([{ token: "token-1", message: "The host removed you from the room." }]);
    expect(room.game).toBeNull();
  });

  test("moves are checked and malformed ones refused", () => {
    const room = roomWith(2, "A", "B");
    applyAction(room, "token-0", { type: "move", row: 7, col: 4 }, nobodyConnected);
    expect(room.game).toMatchObject({ pawns: [[7, 4], [0, 4]] });
    expect(() => applyAction(room, "token-0", { type: "move", row: 6, col: 4 }, nobodyConnected)).toThrow("not your turn");
    expect(() => applyAction(room, "token-1", { type: "move", row: "x" }, nobodyConnected)).toThrow("Malformed");
    expect(() => applyAction(room, "token-1", { type: "dance" }, nobodyConnected)).toThrow("Unknown action");
  });

  test("the state shows each player their own seat and only their own legal moves", () => {
    const room = roomWith(2, "A", "B");
    const connected = new Set(["token-0"]);
    const first = stateFor(room, 0, connected) as { you: number; players: { connected: boolean }[]; game: { legal_moves: unknown[] } };
    const second = stateFor(room, 1, connected) as typeof first;
    expect(first.you).toBe(0);
    expect(first.players.map((p) => p.connected)).toEqual([true, false]);
    expect(first.game.legal_moves).not.toHaveLength(0);
    expect(second.game.legal_moves).toHaveLength(0);
  });
});
