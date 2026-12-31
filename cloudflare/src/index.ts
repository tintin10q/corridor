/**
 * The Worker in front of the rooms. Static files (the page itself) never reach this code:
 * wrangler.jsonc sends only /ws and /qr.svg here, and each of those goes to the room's Durable Object.
 *
 *   /ws              open a socket for a new room; the Worker picks a free room code
 *   /ws?room=CODE    open a socket to join room CODE
 *   /qr.svg?room=CODE  the room's join link as a QR code
 */

import { MAY_CREATE_HEADER, ROOM_CODE_HEADER, ROOM_CODE_TAKEN } from "./backbone/server";

export { RoomServer } from "./backbone/server";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 4;
const MAX_ROOM_CODE_LENGTH = 16;
// 31^4 codes, so a clash is rare and several in a row means something is broken.
const MAX_CREATE_ATTEMPTS = 10;

function newRoomCode(): string {
  const randomBytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  return Array.from(randomBytes, (byte) => ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length]).join("");
}

function forwardToRoom(env: Env, request: Request, code: string, mayCreate: boolean): Promise<Response> {
  const forwarded = new Request(request);
  forwarded.headers.set(ROOM_CODE_HEADER, code);
  if (mayCreate) forwarded.headers.set(MAY_CREATE_HEADER, "1");
  return env.ROOMS.getByName(code).fetch(forwarded);
}

async function openSocketForNewRoom(env: Env, request: Request): Promise<Response> {
  for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
    const response = await forwardToRoom(env, request, newRoomCode(), true);
    const isCodeTaken = response.status === ROOM_CODE_TAKEN;
    if (!isCodeTaken) return response;
  }
  return new Response("Could not find a free room code\n", { status: 503 });
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const code = url.searchParams.get("room")?.trim().toUpperCase() ?? "";
    const isValidCode = code.length > 0 && code.length <= MAX_ROOM_CODE_LENGTH;

    if (url.pathname === "/qr.svg") {
      if (!isValidCode) return new Response("Not found\n", { status: 404 });
      return forwardToRoom(env, request, code, false);
    }

    if (url.pathname !== "/ws") return new Response("Not found\n", { status: 404 });
    const isWebSocketUpgrade = request.headers.get("Upgrade")?.toLowerCase() === "websocket";
    if (!isWebSocketUpgrade) return new Response("Expected a websocket\n", { status: 426 });

    const isJoining = url.searchParams.has("room");
    if (!isJoining) return openSocketForNewRoom(env, request);
    if (!isValidCode) return new Response("Bad room code\n", { status: 400 });
    return forwardToRoom(env, request, code, false);
  },
} satisfies ExportedHandler<Env>;
