/** What players send, and how we refuse it. Shared by the rooms and by every game's rules. */

// Messages come straight from JSON.parse, so every field is checked before use.
export type Message = Record<string, unknown>;

/** A request we refuse. The message is shown to the player. */
export class ClientError extends Error {}

/** A player tried something the rules do not allow. */
export class IllegalAction extends ClientError {}

export function toInteger(value: unknown): number {
  const number = Number(value);
  if (value === null || value === "" || !Number.isInteger(number)) throw new ClientError("Malformed action.");
  return number;
}
