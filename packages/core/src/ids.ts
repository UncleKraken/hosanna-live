/** Every record gets a permanent random UUID (decision 6 in the design doc). */
export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}
