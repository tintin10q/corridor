/// <reference types="node" />
import { readFileSync } from "node:fs";

import { build } from "esbuild";
import { describe, expect, test } from "vitest";

import { LOCAL_ROOM, LocalRoom } from "../src/backbone/local-room";

interface Reply {
  type: string;
  message?: string;
  you?: number;
  local?: boolean;
  can_undo?: boolean;
  players?: { name: string; color: string }[];
  game?: { current: number; pawns: [number, number][]; legal_moves: [number, number][] };
}

/** A LocalRoom with a fake localStorage that records every reply it sends. */
function openRoom(storage = new Map<string, string>()) {
  const replies: Reply[] = [];
  const room = new LocalRoom({
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => void storage.set(key, value),
    removeItem: (key) => void storage.delete(key),
  });
  room.onmessage = (event) => replies.push(JSON.parse(event.data));
  const send = (message: object) => room.send(JSON.stringify(message));
  const lastState = () => replies.findLast((reply) => reply.type === "state")!;
  return { replies, send, lastState, storage };
}

function moveForward(send: (message: object) => void, state: Reply) {
  const [row, col] = state.game!.legal_moves[0];
  send({ type: "move", row, col });
}

describe("local mode", () => {
  test("creating seats every player, named after their colour", () => {
    const { replies, send, lastState } = openRoom();
    send({ type: "create", player_count: 4 });
    expect(replies[0]).toMatchObject({ type: "joined", room: LOCAL_ROOM });
    const state = lastState();
    expect(state.local).toBe(true);
    expect(state.players!.map((player) => player.name)).toEqual(["Red", "Blue", "Green", "Purple"]);
    expect(state.game).not.toBeNull();
  });

  test("the board is shown to whoever's turn it is", () => {
    const { send, lastState } = openRoom();
    send({ type: "create", player_count: 2 });
    expect(lastState().you).toBe(lastState().game!.current);
    const firstPlayer = lastState().game!.current;
    moveForward(send, lastState());
    expect(lastState().game!.current).not.toBe(firstPlayer);
    expect(lastState().you).toBe(lastState().game!.current);
  });

  test("only the last turn can be undone", () => {
    const { replies, send, lastState } = openRoom();
    send({ type: "create", player_count: 2 });
    const start = lastState();
    expect(start.can_undo).toBe(false);
    moveForward(send, lastState());
    expect(lastState().can_undo).toBe(true);
    send({ type: "undo" });
    expect(lastState().game).toEqual(start.game);
    expect(lastState().can_undo).toBe(false);
    send({ type: "undo" });
    expect(replies.at(-1)).toEqual({ type: "error", message: "There is nothing to undo." });
  });

  test("illegal moves come back as errors", () => {
    const { replies, send } = openRoom();
    send({ type: "create", player_count: 2 });
    send({ type: "move", row: 4, col: 4 });
    expect(replies.at(-1)).toEqual({ type: "error", message: "You cannot move there." });
  });

  test("a reload resumes the saved game, including undo", () => {
    const first = openRoom();
    first.send({ type: "create", player_count: 3 });
    moveForward(first.send, first.lastState());
    const second = openRoom(first.storage);
    second.send({ type: "join", room: LOCAL_ROOM });
    expect(second.lastState()).toEqual(first.lastState());
  });

  test("leaving forgets the saved game", () => {
    const first = openRoom();
    first.send({ type: "create", player_count: 2 });
    first.send({ type: "leave" });
    expect(first.replies.at(-1)).toEqual({ type: "removed", message: "" });
    const second = openRoom(first.storage);
    second.send({ type: "join", room: LOCAL_ROOM });
    expect(second.replies.at(-1)?.type).toBe("removed");
  });

  test("static/local-room.js is up to date (run npm run build:client)", async () => {
    const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
    const banner = packageJson.scripts["build:client"].match(/--banner:js="(.*)"/)[1];
    const result = await build({
      entryPoints: ["src/backbone/local-room.ts"],
      bundle: true,
      format: "esm",
      target: "es2022",
      banner: { js: banner },
      write: false,
    });
    expect(readFileSync("../static/local-room.js", "utf8")).toBe(result.outputFiles[0].text);
  });
});
