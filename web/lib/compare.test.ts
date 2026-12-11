import { describe, expect, it } from "vitest";
import { compare, compareHolders, largeSellThresholdUsd, summarize } from "./compare";
import { isExcluded } from "./filters";
import type { Holder, Snapshot, TokenMarket, TokenSafety, Trade } from "./types";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

function market(p: Partial<TokenMarket> = {}): TokenMarket {
  return { mint: MINT, name: "T", symbol: "T", imageUrl: null, priceUsd: 1, liquidityUsd: 100_000, volume24hUsd: 0, fdvUsd: null, marketCapUsd: null, topPool: null, ...p };
}
function safety(p: Partial<TokenSafety> = {}): TokenSafety {
  return { mintAuthority: "no", freezeAuthority: "no", gtScore: 50, holderCount: 1000, top10Percent: 30, ...p };
}
const holders = (amounts: number[]): Holder[] => amounts.map((a, i) => ({ rank: i + 1, address: `H${i + 1}`, amount: a, percent: a / 100 }));

function snap(p: Partial<Snapshot> = {}): Snapshot {
  return { id: "x", mint: MINT, takenAt: "2026-12-10T12:00:00Z", market: market(), safety: safety(), topHolders: holders([1000, 900, 800]), mock: false, ...p };
}
const noTrades: Trade[] = [];

describe("compare", () => {
  it("reports nothing when nothing moved", () => {
    const c = compare(snap(), { market: market(), safety: safety(), holders: holders([1000, 900, 800]), trades: noTrades });
    expect(c.alerts).toEqual([]);
    expect(c.summary).toBe("Since you wanted it: price about the same.");
  });

  it("flags a 40% liquidity drop but not a 39% one", () => {
    const at = (liq: number) => compare(snap(), { market: market({ liquidityUsd: liq }), safety: safety(), holders: holders([1000, 900, 800]), trades: noTrades });
    expect(at(60_000).alerts.map((a) => a.kind)).toContain("liquidity");
    expect(at(61_000).alerts.map((a) => a.kind)).not.toContain("liquidity");
  });

  it("flags a 30% price move either way", () => {
    const at = (p: number) => compare(snap(), { market: market({ priceUsd: p }), safety: safety(), holders: holders([1000, 900, 800]), trades: noTrades });
    expect(at(0.7).alerts.map((a) => a.kind)).toContain("price");
    expect(at(1.3).alerts.map((a) => a.kind)).toContain("price");
    expect(at(1.29).alerts.map((a) => a.kind)).not.toContain("price");
  });

  it("flags a top-10 holder selling 25% or more", () => {
    const c = compare(snap(), { market: market(), safety: safety(), holders: holders([1000, 600, 800]), trades: noTrades });
    expect(c.alerts.map((a) => a.kind)).toContain("holder_sell");
    expect(c.summary).toContain("one of the biggest holders sold");
  });

  it("flags mint or freeze authority changes, but not unknown", () => {
    const c = compare(snap(), { market: market(), safety: safety({ mintAuthority: "yes" }), holders: holders([1000, 900, 800]), trades: noTrades });
    expect(c.alerts.map((a) => a.kind)).toContain("authority");
    const u = compare(snap(), { market: market(), safety: safety({ freezeAuthority: "unknown" }), holders: holders([1000, 900, 800]), trades: noTrades });
    expect(u.alerts).toEqual([]);
  });

  it("counts only large sells after the snapshot", () => {
    const trades: Trade[] = [
      { txHash: "a", kind: "sell", volumeUsd: 5000, wallet: "w", at: "2026-12-10T12:05:00Z" },
      { txHash: "b", kind: "sell", volumeUsd: 5000, wallet: "w", at: "2026-12-10T11:55:00Z" },
      { txHash: "c", kind: "sell", volumeUsd: 500, wallet: "w", at: "2026-12-10T12:06:00Z" },
      { txHash: "d", kind: "buy", volumeUsd: 9000, wallet: "w", at: "2026-12-10T12:07:00Z" },
    ];
    const c = compare(snap(), { market: market(), safety: safety(), holders: holders([1000, 900, 800]), trades });
    expect(c.largeSells).toMatchObject({ count: 1, totalUsd: 5000, thresholdUsd: 1000 });
  });

  it("says why holder data is missing instead of guessing", () => {
    const c = compare(snap({ topHolders: { missing: true, reason: "Top holders need a paid CoinGecko plan" } }), {
      market: market(),
      safety: safety(),
      holders: { missing: true, reason: "Top holders need a paid CoinGecko plan" },
      trades: noTrades,
    });
    expect(c.holderMoves).toEqual({ missing: true, reason: "Top holders need a paid CoinGecko plan" });
  });
});

describe("compareHolders", () => {
  it("treats a holder who left the list as having sold at least down to the smallest listed holding", () => {
    const moves = compareHolders(holders([1000, 900]), [{ rank: 1, address: "H1", amount: 1000, percent: 10 }, { rank: 2, address: "X", amount: 300, percent: 3 }]);
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ address: "H2", leftTopList: true });
    expect(moves[0].soldPercent).toBeCloseTo(66.67, 1);
  });
});

describe("summarize", () => {
  it("reads like the spec example", () => {
    const s = summarize(
      { before: 1, now: 0.58, percent: -42 },
      { before: 100, now: 50, percent: -50 },
      [
        { rank: 1, address: "a", soldPercent: 40, leftTopList: false },
        { rank: 2, address: "b", soldPercent: 30, leftTopList: false },
      ],
      { mint: { before: "no", now: "no", changed: false }, freeze: { before: "no", now: "no", changed: false } },
    );
    expect(s).toBe("Since you wanted it: price down 42%, liquidity halved, two of the biggest holders sold.");
  });
});

describe("large sell threshold", () => {
  it("is $1,000 or 1% of liquidity, whichever is bigger", () => {
    expect(largeSellThresholdUsd(50_000)).toBe(1000);
    expect(largeSellThresholdUsd(500_000)).toBe(5000);
    expect(largeSellThresholdUsd(null)).toBe(1000);
  });
});

describe("trending filter", () => {
  it("drops SOL, stables and liquid staking tokens", () => {
    expect(isExcluded("So11111111111111111111111111111111111111112", "SOL")).toBe(true);
    expect(isExcluded("anything", "USDC")).toBe(true);
    expect(isExcluded("anything", "jitoSOL")).toBe(true);
    expect(isExcluded("anything", "JitoSOL")).toBe(true);
    expect(isExcluded("anything", "mSOL")).toBe(true);
    expect(isExcluded(MINT, "Bonk")).toBe(false);
    expect(isExcluded("anything", "SOLAMA")).toBe(false);
  });
});
