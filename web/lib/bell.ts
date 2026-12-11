// The in-app bell. Items are worked out from the wallet's state every time the
// app loads, so nothing extra is stored on the server; the browser remembers
// which ids it has opened (per wallet). Only three kinds: a wait is over, the
// watcher saw a big change, a 24-hour score is ready. Nothing for the user's own
// actions. Pure functions: safe on server and client.
import type { HistoryRow } from "./history";
import { usd } from "./format";

export interface OpenBide {
  bide: string;
  vault: string; // the bide's USDC token account
  snapshotId: string | null;
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  amountUsdc: number;
  strict: boolean;
  createdAt: number; // unix seconds
  unlockAt: number;
  extendCount: number;
  rentLamports: number; // SOL held as rent for the bide and its vault, returned when it closes
  priceThen: number | null;
  priceNow: number | null;
}

export interface BellItem {
  id: string; // stable, so the browser can remember what's been read
  kind: "wait-over" | "alert" | "score";
  text: string;
  href: string;
  at: number; // unix seconds
}

const money = usd;

export function scoreText(r: HistoryRow): string {
  const s = r.symbol || "your token";
  if (r.kind === "walk") {
    if (r.saved > 0) return `Score ready: walking away from ${s} saved you ${money(r.saved)}.`;
    if (r.missed > 0) return `Score ready: walking away from ${s} missed ${money(r.missed)}.`;
    return `Score ready: ${s} hardly moved after you walked away.`;
  }
  if (r.gain > 0) return `Score ready: your ${s} buy is up ${money(r.gain)}.`;
  if (r.loss > 0) return `Score ready: your ${s} buy is down ${money(r.loss)}.`;
  return `Score ready: your ${s} buy is worth what you paid.`;
}

export function bellItems(
  open: OpenBide[],
  rows: HistoryRow[],
  logs: Map<string, { key: string; text: string; at: number }[]>,
  now: number,
): BellItem[] {
  const items: BellItem[] = [];
  for (const b of open) {
    const href = b.snapshotId ? `/app/bide/${b.snapshotId}` : `/app/bides`;
    if (now >= b.unlockAt) {
      items.push({
        id: `end:${b.bide}:${b.unlockAt}`,
        kind: "wait-over",
        text: `Your ${b.symbol || "token"} wait is over. Time to decide.`,
        href,
        at: b.unlockAt,
      });
    }
    if (!b.snapshotId) continue;
    for (const l of logs.get(b.snapshotId) ?? []) {
      items.push({ id: `alert:${b.snapshotId}:${l.key}`, kind: "alert", text: l.text, href, at: l.at });
    }
  }
  for (const r of rows) {
    if (r.status !== "scored" || !r.checkAt) continue;
    items.push({ id: `score:${r.id}`, kind: "score", text: scoreText(r), href: `/app/history#${r.id}`, at: Math.floor(Date.parse(r.checkAt) / 1000) });
  }
  return items.sort((a, b) => b.at - a.at).slice(0, 40);
}

/** Read ids are kept in the browser, per wallet. */
export const readKey = (owner: string) => `bide:bell-read:${owner}`;
