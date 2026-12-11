import { describe, expect, it } from "vitest";
import type { Alert } from "./compare";
import type { Decision, Snapshot, WatchState } from "./types";
import { alertKey, CLOSED_GRACE_S, DEEP_CHECK_EVERY_S, needsDeepCheck, OUTCOME_AFTER_S, planRound, priceFromCandles } from "./watcher";

const ID = "11111111-2222-3333-4444-555555555555";
const EMPTY: WatchState = { waitEndedFor: null, alertsSent: [], lastDeepCheck: null, closedSeenAt: null };
const T0 = 1_800_000_000;

function snap(decisions: Decision[] = []): Snapshot {
  return {
    id: ID,
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    takenAt: new Date(T0 * 1000).toISOString(),
    market: { mint: "m", name: "Bonk", symbol: "BONK", imageUrl: null, priceUsd: 1, liquidityUsd: 1, volume24hUsd: 1, fdvUsd: null, marketCapUsd: null, topPool: null },
    safety: { mintAuthority: "no", freezeAuthority: "no", gtScore: null, holderCount: null, top10Percent: null },
    topHolders: [],
    mock: false,
    vault: { bide: "B", owner: "O", amountUsdc: 5, strict: false, createdAt: T0, unlockAt: T0 + 3600, signature: "s", cluster: "mainnet" },
    decisions,
  };
}
const liq: Alert = { kind: "liquidity", text: "Liquidity is down 45% since you wanted it." };
const up: Alert = { kind: "price", text: "Price is up 35% since you wanted it." };
const down: Alert = { kind: "price", text: "Price is down 35% since you wanted it." };
const bide = { unlockAt: T0 + 3600, extendCount: 0 };

describe("planRound while waiting", () => {
  it("sends nothing when nothing changed", () => {
    const r = planRound(EMPTY, { now: T0 + 60, snap: snap(), bide, check: { alerts: [], summary: "x" } });
    expect(r.messages).toEqual([]);
    expect(r.state.lastDeepCheck).toBe(T0 + 60);
    expect(r.done).toBe(false);
  });

  it("sends each big change once", () => {
    const first = planRound(EMPTY, { now: T0 + 60, snap: snap(), bide, check: { alerts: [liq], summary: "x" } });
    expect(first.messages).toHaveLength(1);
    expect(first.messages[0].body).toBe(liq.text);
    expect(first.messages[0].url).toBe(`/app/bide/${ID}`);
    const again = planRound(first.state, { now: T0 + 400, snap: snap(), bide, check: { alerts: [liq], summary: "x" } });
    expect(again.messages).toEqual([]);
  });

  it("treats a price move up and a later move down as two alerts", () => {
    expect(alertKey(up)).not.toBe(alertKey(down));
    const a = planRound(EMPTY, { now: T0 + 60, snap: snap(), bide, check: { alerts: [up], summary: "x" } });
    const b = planRound(a.state, { now: T0 + 400, snap: snap(), bide, check: { alerts: [down], summary: "x" } });
    expect(b.messages).toHaveLength(1);
  });
});

describe("planRound when the wait ends", () => {
  it("sends 'the wait is over' once, with the summary, linking to the decision", () => {
    const r = planRound(EMPTY, { now: T0 + 3600, snap: snap(), bide, check: { alerts: [liq], summary: "Since you wanted it: price down 12%." } });
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0].title).toBe("The wait is over: BONK");
    expect(r.messages[0].body).toContain("price down 12%");
    expect(r.messages[0].url).toBe(`/app/bide/${ID}#decide`);
    // The liquidity alert rode along in the summary, so it isn't sent again later.
    const later = planRound(r.state, { now: T0 + 4000, snap: snap(), bide, check: { alerts: [liq], summary: "x" } });
    expect(later.messages).toEqual([]);
  });

  it("still sends it when CoinGecko couldn't be checked", () => {
    const r = planRound(EMPTY, { now: T0 + 3700, snap: snap(), bide, check: null });
    expect(r.messages[0].body).toBe("Open Bide to buy now, walk away or bide again.");
  });

  it("sends it again after Bide again sets a new unlock time", () => {
    const r1 = planRound(EMPTY, { now: T0 + 3600, snap: snap(), bide, check: null });
    const extended = { unlockAt: T0 + 3600 + 6 * 3600, extendCount: 1 };
    const waiting = planRound(r1.state, { now: T0 + 4000, snap: snap(), bide: extended, check: null });
    expect(waiting.messages).toEqual([]);
    const r2 = planRound(waiting.state, { now: extended.unlockAt + 5, snap: snap(), bide: extended, check: null });
    expect(r2.messages.map((m) => m.title)).toEqual(["The wait is over: BONK"]);
  });
});

describe("needsDeepCheck", () => {
  it("checks every few minutes, and right away when the wait ends", () => {
    expect(needsDeepCheck(EMPTY, bide, T0)).toBe(true);
    const s = { ...EMPTY, lastDeepCheck: T0 };
    expect(needsDeepCheck(s, bide, T0 + 60)).toBe(false);
    expect(needsDeepCheck(s, bide, T0 + DEEP_CHECK_EVERY_S)).toBe(true);
    expect(needsDeepCheck({ ...s, lastDeepCheck: T0 + 3590 }, bide, T0 + 3600)).toBe(true);
    expect(needsDeepCheck({ ...s, lastDeepCheck: T0 + 3590, waitEndedFor: T0 + 3600 }, bide, T0 + 3610)).toBe(false);
    expect(needsDeepCheck(s, null, T0 + 9999)).toBe(false);
  });
});

describe("planRound after the vault closes", () => {
  const walk = (at: number, after24h?: Decision["after24h"]): Decision => ({ kind: "walk", at: new Date(at * 1000).toISOString(), signatures: ["s"], priceUsd: 1, after24h });

  it("waits 24 hours after the decision, then asks for the price", () => {
    const decidedAt = T0 + 4000;
    const before = planRound(EMPTY, { now: decidedAt + OUTCOME_AFTER_S - 1, snap: snap([walk(decidedAt)]), bide: null, check: null });
    expect(before.outcomeDue).toBe(false);
    const at = planRound(before.state, { now: decidedAt + OUTCOME_AFTER_S, snap: snap([walk(decidedAt)]), bide: null, check: null });
    expect(at.outcomeDue).toBe(true);
  });

  it("is done once the 24h price is recorded", () => {
    const r = planRound(EMPTY, { now: T0 + 999_999, snap: snap([walk(T0, { priceUsd: 2, at: "x", source: "live" })]), bide: null, check: null });
    expect(r.done).toBe(true);
  });

  it("ignores Bide again when looking for the final decision", () => {
    const ext: Decision = { kind: "extend", at: new Date((T0 + 9000) * 1000).toISOString(), signatures: ["e"], priceUsd: 1 };
    const r = planRound(EMPTY, { now: T0 + 4000 + OUTCOME_AFTER_S, snap: snap([walk(T0 + 4000), ext]), bide: null, check: null });
    expect(r.outcomeDue).toBe(true);
  });

  it("stops at once for a cancelled bide, which is never scored", () => {
    const cancel: Decision = { kind: "cancel", at: new Date(T0 * 1000).toISOString(), signatures: ["c"], priceUsd: 1 };
    const r = planRound(EMPTY, { now: T0 + 60, snap: snap([cancel]), bide: null, check: null });
    expect(r).toMatchObject({ done: true, outcomeDue: false });
  });

  it("keeps a log of big changes for the in-app bell", () => {
    const bide = { unlockAt: T0 + 3600, extendCount: 0 };
    const liq = { kind: "liquidity" as const, text: "Liquidity dropped 45% since you wanted it." };
    const r = planRound(EMPTY, { now: T0 + 60, snap: snap(), bide, check: { alerts: [liq], summary: "x" } });
    expect(r.state.log).toEqual([{ key: "alert:liquidity", text: expect.stringContaining("Liquidity dropped 45%"), at: T0 + 60 }]);
  });

  it("gives up on a vault closed with nothing recorded", () => {
    const first = planRound(EMPTY, { now: T0, snap: snap(), bide: null, check: null });
    expect(first.done).toBe(false);
    const later = planRound(first.state, { now: T0 + CLOSED_GRACE_S, snap: snap(), bide: null, check: null });
    expect(later.done).toBe(true);
  });
});

describe("priceFromCandles", () => {
  it("takes the close of the candle that holds the moment", () => {
    const c = [
      { time: 900, close: 1 },
      { time: 1800, close: 2 },
      { time: 2700, close: 3 },
    ];
    expect(priceFromCandles(c, 1800, 900)).toBe(2);
    expect(priceFromCandles(c, 2699, 900)).toBe(2);
    expect(priceFromCandles(c, 5000, 900)).toBeNull();
  });
});
