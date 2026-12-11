// Runs one watcher round over every bide on the watch list. See lib/watcher.ts
// for the rules; this file does the reading, sending and saving.
import "server-only";
import { poolCandles, tokenMarket } from "./coingecko";
import { compare } from "./compare";
import { notifySnapshot, pushReady, webPushSender, type Sender } from "./push";
import { currentState } from "./snapshot";
import { readBide } from "./solana/server";
import { activeSnapshotIds, loadSnapshot, loadWatchState, saveSnapshot, saveWatchState, stopWatching } from "./store";
import type { PriceAt, Snapshot } from "./types";
import { emptyPrice, finalDecision, LIVE_PRICE_WINDOW_S, needsDeepCheck, outcomeTarget, planRound, priceFromCandles, type BideView } from "./watcher";

export interface WatchDeps {
  now: () => number;
  readBide: (address: string) => Promise<BideView | null>;
  check: (snap: Snapshot) => Promise<{ alerts: ReturnType<typeof compare>["alerts"]; summary: string }>;
  priceAt: (snap: Snapshot, target: number, now: number) => Promise<PriceAt>;
  send: Sender | null; // null when push isn't configured
}

export interface BideReport {
  id: string;
  symbol: string;
  state: "waiting" | "wait over" | "closed" | "done" | "error";
  sent: number;
  outcome?: PriceAt;
  error?: string;
}

export async function realPriceAt(snap: Snapshot, target: number, now: number): Promise<PriceAt> {
  if (now - target <= LIVE_PRICE_WINDOW_S) {
    const p = (await tokenMarket(snap.mint)).priceUsd;
    return { priceUsd: p, at: new Date(now * 1000).toISOString(), source: p === null ? "none" : "live" };
  }
  // The watcher missed the moment, so read it from 15-minute candles (CoinGecko keeps about 10 days of those).
  const pool = snap.market.topPool?.address ?? (await tokenMarket(snap.mint)).topPool?.address;
  if (!pool) return emptyPrice(target);
  const seconds = 900;
  const limit = Math.ceil((now - target) / seconds) + 2;
  if (limit > 1000) return emptyPrice(target);
  const candles = await poolCandles(pool, snap.mint, { timeframe: "minute", aggregate: 15, seconds }, limit);
  const p = priceFromCandles(candles, target, seconds);
  return p === null ? emptyPrice(target) : { priceUsd: p, at: new Date(target * 1000).toISOString(), source: "ohlcv" };
}

export function realDeps(): WatchDeps {
  return {
    now: () => Math.floor(Date.now() / 1000),
    readBide: async (a) => {
      const b = await readBide(a, 1);
      return b ? { unlockAt: b.unlockAt, extendCount: b.extendCount } : null;
    },
    check: async (snap) => {
      const c = compare(snap, await currentState(snap));
      return { alerts: c.alerts, summary: c.summary };
    },
    priceAt: realPriceAt,
    send: pushReady() ? webPushSender : null,
  };
}

export async function watchOne(id: string, deps: WatchDeps): Promise<BideReport> {
  const snap = await loadSnapshot(id);
  if (!snap?.vault) {
    await stopWatching(id);
    return { id, symbol: "?", state: "done", sent: 0 };
  }
  const symbol = snap.market.symbol;
  const now = deps.now();
  const prev = await loadWatchState(id);
  const bide = await deps.readBide(snap.vault.bide); // throws on RPC trouble: try again next round

  let check = null;
  if (needsDeepCheck(prev, bide, now)) {
    try {
      check = await deps.check(snap);
    } catch {
      // CoinGecko hiccup: "the wait is over" still goes out, just without the summary.
    }
  }

  const plan = planRound(prev, { now, snap, bide, check });
  let sent = 0;
  if (deps.send) for (const m of plan.messages) sent += await notifySnapshot(id, m, deps.send);

  let outcome: PriceAt | undefined;
  if (plan.outcomeDue) {
    const final = finalDecision(snap)!;
    outcome = await deps.priceAt(snap, outcomeTarget(final), now);
    // Reload before writing, in case the app saved a decision meanwhile.
    const fresh = (await loadSnapshot(id)) ?? snap;
    const d = finalDecision(fresh);
    if (d && d.at === final.at && !d.after24h) {
      d.after24h = outcome;
      // History needs the price at the decision too; fill it if CoinGecko missed it then.
      if (d.priceUsd === null) d.priceUsd = (await deps.priceAt(fresh, Math.floor(Date.parse(d.at) / 1000), now).catch(() => null))?.priceUsd ?? null;
      await saveSnapshot(fresh);
    }
    plan.done = true;
  }

  await saveWatchState(id, plan.state);
  if (plan.done) await stopWatching(id);

  const state: BideReport["state"] = plan.done ? "done" : !bide ? "closed" : now >= bide.unlockAt ? "wait over" : "waiting";
  return { id, symbol, state, sent, ...(outcome ? { outcome } : {}) };
}

/** One round over every active bide, a few at a time. */
export async function watchAll(deps: WatchDeps = realDeps(), concurrency = 4): Promise<{ checked: number; reports: BideReport[]; push: boolean }> {
  const ids = await activeSnapshotIds();
  const reports: BideReport[] = [];
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        reports.push(await watchOne(id, deps));
      } catch (e) {
        reports.push({ id, symbol: "?", state: "error", sent: 0, error: (e as Error).message.slice(0, 200) });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
  return { checked: ids.length, reports, push: deps.send !== null };
}
