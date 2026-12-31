/**
 * One Durable Object per room. It holds the room in storage and the players' websockets.
 *
 * The object uses the WebSocket Hibernation API, so Cloudflare may evict it from memory
 * between messages while the sockets stay open. Nothing lives in memory between events:
 * the room is read from storage at the start of every event and written back after a change,
 * and each socket carries its own facts (room code, link origin, player token) in its attachment.
 */

import { DurableObject } from "cloudflare:workers";
import { renderSVG } from "uqr";

import { assert } from "./assert";
import { ClientError, type Message } from "./message";
import {
  type Dismissal,
  type RoomData,
  type SavedRoom,
  applyAction,
  newRoom,
  restoreRoom,
  seatOf,
  stateFor,
  takeSeat,
} from "./room";

export const ROOM_CODE_HEADER = "X-Corridor-Room";
export const MAY_CREATE_HEADER = "X-Corridor-May-Create";
export const ROOM_CODE_TAKEN = 409;

const ROOM_KEY = "room";
// Rooms nobody is connected to are cleared after a day, so storage does not fill with old games.
const ABANDONED_ROOM_LIFETIME_MS = 24 * 60 * 60 * 1000;
const CLOSE_NORMAL = 1000;
// One day covers a game; nobody needs the picture afterwards, so it need not stay on their device.
const QR_CODE_CACHE_CONTROL = "public, max-age=86400, immutable";

interface SocketAttachment {
  code: string;
  origin: string; // for the shareable link, e.g. https://corridor.example.workers.dev
  mayCreate: boolean;
  token: string | null; // null until the socket has joined, and again once it was sent away
}

function attachmentOf(ws: WebSocket): SocketAttachment {
  const attachment = ws.deserializeAttachment() as SocketAttachment | null;
  assert(attachment !== null, "every socket gets an attachment when it is accepted");
  return attachment;
}

function sendJson(ws: WebSocket, message: object): void {
  ws.send(JSON.stringify(message));
}

function sendError(ws: WebSocket, text: string): void {
  sendJson(ws, { type: "error", message: text });
}

function parseMessage(raw: string | ArrayBuffer): Message | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const isObject = typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
    return isObject ? (parsed as Message) : null;
  } catch {
    return null;
  }
}

export function joinUrl(origin: string, code: string): string {
  return `${origin}/?room=${code}`;
}

export class RoomServer extends DurableObject<Env> {
  // ----- storage -----

  loadRoom(): RoomData | null {
    const saved = this.ctx.storage.kv.get<SavedRoom>(ROOM_KEY);
    return saved === undefined ? null : restoreRoom(saved);
  }

  saveRoom(room: RoomData): void {
    this.ctx.storage.kv.put(ROOM_KEY, room);
  }

  async deleteRoom(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  // ----- sockets -----

  /** Open sockets that belong to a seated player, leaving out one that is closing right now. */
  seatedSockets(except: WebSocket | null = null): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws !== except && attachmentOf(ws).token !== null);
  }

  connectedTokens(except: WebSocket | null = null): Set<string> {
    return new Set(this.seatedSockets(except).map((ws) => attachmentOf(ws).token as string));
  }

  sendStateToEveryone(room: RoomData, except: WebSocket | null = null): void {
    const connectedTokens = this.connectedTokens(except);
    for (const ws of this.seatedSockets(except)) {
      const token = attachmentOf(ws).token as string;
      sendJson(ws, stateFor(room, seatOf(room, token), connectedTokens));
    }
  }

  /** Take the seat away from these sockets first, so closing them does not count as a disconnect. */
  closeSocketsOf(token: string, reason: string, goodbye: object | null): void {
    for (const ws of this.seatedSockets()) {
      const attachment = attachmentOf(ws);
      if (attachment.token !== token) continue;
      ws.serializeAttachment({ ...attachment, token: null });
      if (goodbye !== null) sendJson(ws, goodbye);
      ws.close(CLOSE_NORMAL, reason);
    }
  }

  dismiss(dismissal: Dismissal): void {
    this.closeSocketsOf(dismissal.token, "Removed from room", { type: "removed", message: dismissal.message });
  }

  // ----- events -----

  async fetch(request: Request): Promise<Response> {
    const code = request.headers.get(ROOM_CODE_HEADER);
    assert(code, "the Worker always names the room");
    const url = new URL(request.url);

    if (url.pathname === "/qr.svg") {
      if (this.loadRoom() === null) return new Response("Not found\n", { status: 404 });
      const svg = renderSVG(joinUrl(url.origin, code), { ecc: "M", border: 2, pixelSize: 8 });
      // The picture depends only on the site address and the room code, so it never changes.
      return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": QR_CODE_CACHE_CONTROL } });
    }

    const mayCreate = request.headers.has(MAY_CREATE_HEADER);
    const isCodeTaken = mayCreate && this.loadRoom() !== null;
    if (isCodeTaken) return new Response("Room code taken", { status: ROOM_CODE_TAKEN });

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const attachment: SocketAttachment = { code, origin: url.origin, mayCreate, token: null };
    server.serializeAttachment(attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const message = parseMessage(raw);
    if (message === null) {
      sendError(ws, "Malformed message.");
      return;
    }
    try {
      const isSeated = attachmentOf(ws).token !== null;
      if (isSeated) await this.act(ws, message);
      else this.join(ws, message);
    } catch (error) {
      if (!(error instanceof ClientError)) throw error;
      sendError(ws, error.message);
    }
  }

  /** Create or join this room, like join() in server.py. */
  join(ws: WebSocket, message: Message): void {
    const attachment = attachmentOf(ws);
    const kind = message.type;
    const isCreating = kind === "create" && attachment.mayCreate;
    const isJoining = kind === "join";
    if (!isCreating && !isJoining) throw new ClientError("Create or join a room first.");

    const room = isCreating ? newRoom(attachment.code, message) : this.loadRoom();
    if (room === null) throw new ClientError(`There is no room '${attachment.code}'.`);
    const player = takeSeat(room, message, crypto.randomUUID());
    this.saveRoom(room);

    this.closeSocketsOf(player.token, "Opened in another tab", null);
    ws.serializeAttachment({ ...attachment, token: player.token });
    const seat = seatOf(room, player.token);
    const joinLink = joinUrl(attachment.origin, room.code);
    sendJson(ws, { type: "joined", room: room.code, seat, token: player.token, join_url: joinLink });
    this.sendStateToEveryone(room);
  }

  async act(ws: WebSocket, message: Message): Promise<void> {
    const token = attachmentOf(ws).token;
    const room = this.loadRoom();
    assert(token !== null && room !== null, "a seated socket has a room");

    const dismissals = applyAction(room, token, message, this.connectedTokens());
    for (const dismissal of dismissals) this.dismiss(dismissal);
    if (!room.players.length) {
      await this.deleteRoom();
      return;
    }
    this.saveRoom(room);
    this.sendStateToEveryone(room);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    // Answer the client's close frame, as the hibernation docs show.
    const isEchoableCode = code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code);
    try {
      if (isEchoableCode) ws.close(code, reason);
      else ws.close();
    } catch {
      // Already closed: the runtime answers close frames by itself on recent compatibility dates.
    }

    const token = attachmentOf(ws).token;
    const room = this.loadRoom();
    const wasSeated = token !== null && room !== null;
    if (!wasSeated) return;
    this.sendStateToEveryone(room, ws);

    const isRoomAbandoned = !this.seatedSockets(ws).length;
    if (isRoomAbandoned) await this.ctx.storage.setAlarm(Date.now() + ABANDONED_ROOM_LIFETIME_MS);
  }

  async alarm(): Promise<void> {
    const hasSeatedSockets = this.seatedSockets().length > 0;
    if (hasSeatedSockets) return; // someone came back; the next abandonment sets a new alarm
    await this.deleteRoom();
  }
}
