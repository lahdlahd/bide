// The watcher: run on a schedule (every minute is ideal) by /api/cron/watch.
// For each bide with USDC in a vault it:
//  1. sends "the wait is over" once per unlock time (Bide again sets a new one),
//  2. compares the token with the snapshot every few minutes and sends each of
//     Bide's big-change alerts once (rules in lib/compare.ts),
//  3. after the final decision, records the token's price 24 hours later, which
//     is the history rule,
// then stops watching it. The decisions here are pure (planRound) so they're tested
// without a chain, CoinGecko or a push service.
import type { Alert } from "./compare";
import type { PushMessage } from "./push";
import type { Decision, PriceAt, Snapshot, WatchState } from "./types";

export const DEEP_CHECK_EVERY_S = 5 * 60; // CoinGecko comparison at most every 5 minutes per bide
export const OUTCOME_AFTER_S = 24 * 3600; // history rule: price 24h after the decision
export const LIVE_PRICE_WINDOW_S = 30 * 60; // within 30 min of the 24h mark, today's price counts
export const CLOSED_GRACE_S = 2 * 3600; // closed with no decision recorded: give up after this

export interface BideView {
  unlockAt: number;
  extendCount: number;
}

export const FINAL_KINDS: Decision["kind"][] = ["buy", "walk", "cancel"];

export function finalDecision(snap: Snapshot): Decision | null {
  const d = [...(snap.decisions ?? [])].reverse().find((x) => FINAL_KINDS.includes(x.kind));
  return d ?? null;
}

/** Should this round ask CoinGecko how the token is doing? */
export function needsDeepCheck(state: WatchState, bide: BideView | null, now: number): boolean {
  if (!bide) return false;
  const waitOver = now >= bide.unlockAt;
  if (waitOver && state.waitEndedFor !== bide.unlockAt) return true; // so "the wait is over" can say what changed
  return state.lastDeepCheck === null || now - state.lastDeepCheck >= DEEP_CHECK_EVERY_S;
}

export function alertKey(a: Alert): string {
  if (a.kind === "price") return a.text.includes(" up ") ? "price:up" : "price:down";
  if (a.kind === "authority") return a.text.startsWith("Mint") ? "authority:mint" : "authority:freeze";
  return a.kind;
}

export interface RoundInput {
  now: number;
  snap: Snapshot;
  bide: BideView | null; // null: the vault is closed
  check: { alerts: Alert[]; summary: string } | null; // null: no CoinGecko check this round
}

export interface RoundPlan {
  messages: PushMessage[];
  state: WatchState;
  outcomeDue: boolean; // record the 24h-after price now
  done: boolean; // nothing left to do for this bide
}

/** What to send and remember this round, for one bide. */
export function planRound(prev: WatchState, input: RoundInput): RoundPlan {
  const { now, snap, bide, check } = input;
  const state: WatchState = { ...prev, alertsSent: [...prev.alertsSent], log: [...(prev.log ?? [])] };
  const messages: PushMessage[] = [];
  const symbol = snap.market.symbol || "your token";
  const url = `/app/bide/${snap.id}`;
  const log = (key: string, text: string) => {
    state.log = [...(state.log ?? []).filter((l) => l.key !== key), { key, text, at: now }].slice(-20);
  };

  if (check) state.lastDeepCheck = now;

  if (bide) {
    state.closedSeenAt = null;
    const waitOver = now >= bide.unlockAt;
    const fresh = check ? check.alerts.filter((a) => !state.alertsSent.includes(alertKey(a))) : [];
    for (const a of fresh) {
      state.alertsSent.push(alertKey(a));
      log(`alert:${alertKey(a)}`, `${symbol}: ${a.text}`);
    }

    if (waitOver && state.waitEndedFor !== bide.unlockAt) {
      state.waitEndedFor = bide.unlockAt;
      const what = check?.summary && !check.summary.includes("not enough data") ? `${check.summary} ` : "";
      messages.push({
        title: `The wait is over: ${symbol}`,
        body: `${what}Open Bide to buy now, walk away or bide again.`,
        url: `${url}#decide`,
        tag: `bide-${snap.id}-end`,
      });
    } else {
      for (const a of fresh) {
        messages.push({ title: `${symbol}: a big change while you wait`, body: a.text, url, tag: `bide-${snap.id}-${alertKey(a)}` });
      }
    }
    return { messages, state, outcomeDue: false, done: false };
  }

  // The vault is closed.
  state.closedSeenAt ??= now;
  const final = finalDecision(snap);
  if (!final) {
    // Closed but nothing recorded (yet): the app records it right after the transaction.
    return { messages, state, outcomeDue: false, done: now - state.closedSeenAt >= CLOSED_GRACE_S };
  }
  // Cancelled bides are never scored, so there's nothing left to watch.
  if (final.after24h || final.kind === "cancel") return { messages, state, outcomeDue: false, done: true };
  const due = now >= Math.floor(Date.parse(final.at) / 1000) + OUTCOME_AFTER_S;
  return { messages, state, outcomeDue: due, done: false };
}

/** Picks the candle that holds a moment in time, from candles sorted by time. */
export function priceFromCandles(candles: { time: number; close: number }[], target: number, candleSeconds: number): number | null {
  const c = candles.find((x) => x.time <= target && target < x.time + candleSeconds);
  return c && c.close > 0 ? c.close : null;
}

export function outcomeTarget(final: Decision): number {
  return Math.floor(Date.parse(final.at) / 1000) + OUTCOME_AFTER_S;
}

export function emptyPrice(target: number): PriceAt {
  return { priceUsd: null, at: new Date(target * 1000).toISOString(), source: "none" };
}
