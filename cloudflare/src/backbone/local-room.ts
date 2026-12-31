/**
 * Local mode: a room that lives in the browser, where everyone plays on one device.
 *
 * To index.html it looks like the game's WebSocket (send, onopen, onmessage, readyState),
 * so the page needs no second code path. Behind it run the same rooms and rules as on the
 * Cloudflare server, so they exist once in TypeScript.
 *
 * `npm run build:client` bundles this file into static/local-room.js.
 */

import { assert } from "./assert";
import { rulesOf } from "../games";
import { ClientError, type Message } from "./message";
import { DEFAULT_COLORS, type RoomData, applyAction, isMove, newRoom, restoreRoom, stateFor, takeSeat } from "./room";

/** The room code of a local game. Server room codes have 4 letters, so this one never clashes. */
export const LOCAL_ROOM = "LOCAL";
const SAVE_KEY = "corridor-local-game";
const COLOR_NAMES = ["Red", "Blue", "Green", "Purple"]; // in the order of DEFAULT_COLORS
const HOST_TOKEN = tokenOf(0);
const WEBSOCKET_OPEN = 1;

/** The part of localStorage we use, so tests can pass a Map-like stand-in. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface SavedGame {
  room: RoomData;
  beforeLastTurn: RoomData | null; // what undo goes back to; only the last turn can be undone
}

function tokenOf(seat: number): string {
  return `seat-${seat}`;
}

function seatOnTurn(room: RoomData): number {
  return room.game === null ? 0 : rulesOf(room.gameId).currentPlayer(room.game);
}

function copyOf(room: RoomData): RoomData {
  return JSON.parse(JSON.stringify(room));
}

export class LocalRoom {
  readonly readyState = WEBSOCKET_OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { reason: string }) => void) | null = null;
  private saved: SavedGame | null = null;

  constructor(private readonly storage: KeyValueStorage) {
    queueMicrotask(() => this.onopen?.()); // like a socket: open only after the page set its handlers
  }

  send(text: string): void {
    const message: Message = JSON.parse(text);
    try {
      this.handle(message);
    } catch (error) {
      if (!(error instanceof ClientError)) throw error;
      this.reply({ type: "error", message: error.message });
    }
  }

  close(): void {
    // Nothing to close; the page calls this when it opens another connection.
  }

  private handle(message: Message): void {
    const kind = message.type;
    if (kind === "create") return this.create(message);
    if (kind === "join") return this.resume();
    assert(this.saved !== null, "the page only acts after joining");
    const isEnding = kind === "leave" || kind === "end_room";
    if (isEnding) return this.end();
    if (kind === "undo") return this.undo(this.saved);
    this.act(this.saved, message);
  }

  private create(message: Message): void {
    const room = newRoom(LOCAL_ROOM, message);
    for (let seat = 0; seat < room.playerCount; seat++) {
      takeSeat(room, { name: COLOR_NAMES[seat], color: DEFAULT_COLORS[seat] }, tokenOf(seat));
    }
    this.saved = { room, beforeLastTurn: null };
    this.joined();
  }

  private resume(): void {
    const text = this.storage.getItem(SAVE_KEY);
    if (text === null) {
      this.reply({ type: "removed", message: "The local game is no longer saved on this device." });
      return;
    }
    const { room, beforeLastTurn }: SavedGame = JSON.parse(text);
    this.saved = { room: restoreRoom(room), beforeLastTurn: beforeLastTurn && restoreRoom(beforeLastTurn) };
    this.joined();
  }

  private joined(): void {
    this.reply({ type: "joined", room: LOCAL_ROOM, seat: 0, token: HOST_TOKEN, join_url: "" });
    this.saveAndShow();
  }

  /** Moves are made by whoever's turn it is; everything else by the host, seat 0. */
  private act(saved: SavedGame, message: Message): void {
    const isTurn = isMove(message);
    const token = isTurn ? tokenOf(seatOnTurn(saved.room)) : HOST_TOKEN;
    const before = copyOf(saved.room);
    applyAction(saved.room, token, message, this.everyone(saved.room));
    saved.beforeLastTurn = isTurn ? before : null;
    this.saveAndShow();
  }

  private undo(saved: SavedGame): void {
    if (saved.beforeLastTurn === null) throw new ClientError("There is nothing to undo.");
    saved.room = saved.beforeLastTurn;
    saved.beforeLastTurn = null;
    this.saveAndShow();
  }

  private end(): void {
    this.saved = null;
    this.storage.removeItem(SAVE_KEY);
    this.reply({ type: "removed", message: "" });
  }

  private everyone(room: RoomData): Set<string> {
    return new Set(room.players.map((player) => player.token));
  }

  /** Show the board from the seat whose turn it is, so their moves are clickable. */
  private saveAndShow(): void {
    const saved = this.saved;
    assert(saved !== null, "there is a game to show");
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(saved));
    } catch {
      // A full or blocked storage only costs resuming after a reload.
    }
    const state = stateFor(saved.room, seatOnTurn(saved.room), this.everyone(saved.room));
    this.reply({ ...state, local: true, can_undo: saved.beforeLastTurn !== null });
  }

  private reply(message: object): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}
