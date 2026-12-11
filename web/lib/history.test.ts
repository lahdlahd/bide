import { describe, expect, it } from "vitest";
import { buildHistory, historyRow } from "./history";
import type { Decision, Snapshot } from "./types";

const DAY = 24 * 3600 * 1000;

function snap(decisions: Decision[], over: Partial<Snapshot> = {}): Snapshot {
  return {
    id: over.id ?? "s1",
    mint: "Mint1111111111111111111111111111111111111",
    takenAt: over.takenAt ?? "2026-12-01T10:00:00.000Z",
    market: { mint: "m", name: "Test", symbol: "TST", imageUrl: null, priceUsd: 1, liquidityUsd: 1e5, volume24hUsd: 1e4, fdvUsd: null, marketCapUsd: null, topPool: null },
    safety: { mintAuthority: "no", freezeAuthority: "no", gtScore: null, holderCount: null, top10Percent: null },
    topHolders: [],
    mock: false,
    vault: { bide: "B", owner: "O", amountUsdc: 10, strict: false, createdAt: 0, unlockAt: 0, signature: "x", cluster: "mainnet" },
    decisions,
    ...over,
  };
}
const at = "2026-12-02T10:00:00.000Z";
const later = (priceUsd: number | null) => ({ priceUsd, at: "2026-12-03T10:00:00.000Z", source: "ohlcv" as const });

describe("history rule", () => {
  it("walk away: price fell 40% -> saved 40% of the amount", () => {
    const r = historyRow(snap([{ kind: "walk", at, signatures: ["a"], priceUsd: 2, after24h: later(1.2) }]))!;
    expect(r).toMatchObject({ status: "scored", saved: 4, missed: 0, kind: "walk" });
    expect(r.move24h).toBeCloseTo(-40);
  });

  it("walk away: price rose 25% -> missed 25% of the amount", () => {
    const r = historyRow(snap([{ kind: "walk", at, signatures: ["a"], priceUsd: 2, after24h: later(2.5) }]))!;
    expect(r).toMatchObject({ status: "scored", saved: 0, missed: 2.5 });
  });

  it("buy now: values the swap's real tokens at the 24h price", () => {
    const r = historyRow(snap([{ kind: "buy", at, signatures: ["a"], priceUsd: 1, usdcSpent: 10, tokensReceived: 9, after24h: later(1.5) }]))!;
    expect(r).toMatchObject({ status: "scored", worth24h: 13.5, gain: 3.5, loss: 0, tokensEstimated: false });
    const down = historyRow(snap([{ kind: "buy", at, signatures: ["a"], priceUsd: 1, usdcSpent: 10, tokensReceived: 10, after24h: later(0.7) }]))!;
    expect(down).toMatchObject({ gain: 0, loss: 3 });
  });

  it("buy now without a token count estimates it from the price, and says so", () => {
    const r = historyRow(snap([{ kind: "buy", at, signatures: ["a"], priceUsd: 2, usdcSpent: 10, tokensReceived: null, after24h: later(3) }]))!;
    expect(r).toMatchObject({ tokensReceived: 5, tokensEstimated: true, worth24h: 15, gain: 5 });
  });

  it("uses the last final decision, counts Bide again rounds", () => {
    const r = historyRow(
      snap([
        { kind: "extend", at, signatures: ["a"], priceUsd: 1 },
        { kind: "extend", at, signatures: ["b"], priceUsd: 1 },
        { kind: "walk", at, signatures: ["c"], priceUsd: 1, after24h: later(0.5) },
      ]),
    )!;
    expect(r).toMatchObject({ rounds: 2, kind: "walk", saved: 5 });
  });

  it("open, waiting, cancelled and no-price bides are listed but not scored", () => {
    expect(historyRow(snap([]))!.status).toBe("open");
    expect(historyRow(snap([{ kind: "extend", at, signatures: ["a"], priceUsd: 1 }]))!.status).toBe("open");
    const waiting = historyRow(snap([{ kind: "walk", at, signatures: ["a"], priceUsd: 1 }]), Date.parse(at) + 1000)!;
    expect(waiting).toMatchObject({ status: "waiting", note: "Scored 24 hours after the decision." });
    const late = historyRow(snap([{ kind: "walk", at, signatures: ["a"], priceUsd: 1 }]), Date.parse(at) + 2 * DAY)!;
    expect(late.note).toBe("Waiting for the 24-hour price.");
    expect(historyRow(snap([{ kind: "cancel", at, signatures: ["a"], priceUsd: 1, after24h: later(0.1) }]))).toMatchObject({ status: "unscored", saved: 0 });
    expect(historyRow(snap([{ kind: "walk", at, signatures: ["a"], priceUsd: 1, after24h: later(null) }]))!.status).toBe("unscored");
    expect(historyRow(snap([{ kind: "walk", at, signatures: ["a"], priceUsd: null, after24h: later(2) }]))!.status).toBe("unscored");
    expect(historyRow(snap([], { vault: undefined }))).toBeNull();
  });

  it("totals show both sides and only count scored bides, newest first", () => {
    const { rows, totals } = buildHistory([
      snap([{ kind: "walk", at, signatures: ["a"], priceUsd: 1, after24h: later(0.8) }], { id: "a", takenAt: "2026-12-01T00:00:00Z" }),
      snap([{ kind: "walk", at, signatures: ["b"], priceUsd: 1, after24h: later(1.3) }], { id: "b", takenAt: "2026-12-03T00:00:00Z" }),
      snap([{ kind: "buy", at, signatures: ["c"], priceUsd: 1, usdcSpent: 10, tokensReceived: 10, after24h: later(0.9) }], { id: "c", takenAt: "2026-12-02T00:00:00Z" }),
      snap([{ kind: "walk", at, signatures: ["d"], priceUsd: 1 }], { id: "d", takenAt: "2026-11-30T00:00:00Z" }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["b", "c", "a", "d"]);
    expect(totals).toEqual({ bides: 4, scored: 3, waiting: 1, saved: 2, missed: 3, gain: 0, loss: 1 });
  });
});
