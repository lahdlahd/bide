// Where Bide keeps its records: snapshots, which snapshot each on-chain bide
// belongs to, push subscriptions, and what the watcher has already sent.
// The storage itself is lib/kv.ts: Redis when it's configured (the live app),
// JSON files on disk otherwise (your own machine).
import "server-only";
import { kv } from "./kv";
import type { PushSub, Snapshot, WatchState } from "./types";

const validId = (id: string) => /^[a-f0-9-]{36}$/.test(id);
const validAddress = (a: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);

async function getJson<T>(key: string): Promise<T | null> {
  const v = await kv().get(key);
  if (v === null) return null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
}

// ---- snapshots ----

export async function saveSnapshot(s: Snapshot): Promise<void> {
  if (!validId(s.id)) throw new Error("bad snapshot id");
  await kv().set(`snapshots/${s.id}`, JSON.stringify(s, null, 2));
}

export async function loadSnapshot(id: string): Promise<Snapshot | null> {
  if (!validId(id)) return null;
  return getJson<Snapshot>(`snapshots/${id}`);
}

// ---- bide account -> snapshot ----

/** Remembers which snapshot a bide account belongs to, and puts it on the watch list. */
/** Ties a bide to its snapshot. A bide keeps its first link: returns false if it already belongs to another snapshot. */
export async function saveLink(bide: string, snapshotId: string, owner?: string): Promise<boolean> {
  if (!validAddress(bide) || !validId(snapshotId)) throw new Error("bad link");
  const existing = await getJson<{ snapshotId: string }>(`links/${bide}`);
  if (existing && existing.snapshotId !== snapshotId) return false;
  await kv().set(`links/${bide}`, JSON.stringify({ snapshotId }));
  await kv().sadd("watch/active", snapshotId);
  if (owner && validAddress(owner)) await kv().sadd(`owners/${owner}`, snapshotId);
  return true;
}

export async function findSnapshotIdForBide(bide: string): Promise<string | null> {
  if (!validAddress(bide)) return null;
  return (await getJson<{ snapshotId: string }>(`links/${bide}`))?.snapshotId ?? null;
}

/** Every snapshot with a vault that a wallet started (for history). */
export async function snapshotIdsForOwner(owner: string): Promise<string[]> {
  if (!validAddress(owner)) return [];
  return (await kv().smembers(`owners/${owner}`)).filter(validId);
}

// ---- the watcher's list ----

export async function activeSnapshotIds(): Promise<string[]> {
  return (await kv().smembers("watch/active")).filter(validId);
}

export async function stopWatching(id: string): Promise<void> {
  await kv().srem("watch/active", id);
}

export const EMPTY_WATCH: WatchState = { waitEndedFor: null, alertsSent: [], lastDeepCheck: null, closedSeenAt: null };

export async function loadWatchState(id: string): Promise<WatchState> {
  if (!validId(id)) return { ...EMPTY_WATCH };
  return { ...EMPTY_WATCH, ...(await getJson<WatchState>(`watch/${id}`)) };
}

export async function saveWatchState(id: string, s: WatchState): Promise<void> {
  if (!validId(id)) throw new Error("bad snapshot id");
  await kv().set(`watch/${id}`, JSON.stringify(s));
}

// ---- push subscriptions, per snapshot ----

const MAX_SUBS = 5; // a few browsers per bide is plenty

export async function pushSubscriptions(id: string): Promise<PushSub[]> {
  if (!validId(id)) return [];
  return (await getJson<PushSub[]>(`subs/${id}`)) ?? [];
}

export async function addPushSubscription(id: string, sub: PushSub): Promise<void> {
  if (!validId(id)) throw new Error("bad snapshot id");
  const subs = (await pushSubscriptions(id)).filter((s) => s.endpoint !== sub.endpoint);
  subs.push(sub);
  await kv().set(`subs/${id}`, JSON.stringify(subs.slice(-MAX_SUBS)));
}

export async function removePushSubscription(id: string, endpoint: string): Promise<void> {
  if (!validId(id)) return;
  const subs = await pushSubscriptions(id);
  const left = subs.filter((s) => s.endpoint !== endpoint);
  if (left.length !== subs.length) await kv().set(`subs/${id}`, JSON.stringify(left));
}
