/** Fail fast: an unexpected condition is a bug, so stop before it corrupts the room. */
export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}
