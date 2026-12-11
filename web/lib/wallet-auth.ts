// Proof that a request comes from a bide's owner: the wallet signs a short
// message (no transaction, no fee) and the server checks the signature.
// The message builder is shared with the browser; the check is server-side.

/** How long a signed message stays valid. */
export const AUTH_MAX_AGE_SECONDS = 10 * 60;

export function alertsMessage(snapshotId: string, endpoint: string, at: number): string {
  return ["Bide: turn on alerts for this bide", `Snapshot: ${snapshotId}`, `Browser: ${endpoint}`, `Time: ${at}`].join("\n");
}
