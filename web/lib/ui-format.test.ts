// Money, time and bell wording: the plan's exact formats.
import { describe, expect, it } from "vitest";
import { bellItems, scoreText, type OpenBide } from "./bell";
import { moneyTone, sol, usd } from "./format";
import { historySummary, type HistoryRow } from "./history";
import { clock, duration, endsPhrase, timeOnDate, timerText } from "./time";

describe("usd: one money format everywhere", () => {
  it("shortens big amounts", () => {
    expect(usd(383_800)).toBe("$383.8K");
    expect(usd(3_700)).toBe("$3.7K");
    expect(usd(2_500_000)).toBe("$2.5M");
    expect(usd(1_200_000_000)).toBe("$1.2B");
  });
  it("gives cents for ordinary amounts", () => {
    expect(usd(12.4)).toBe("$12.40");
    expect(usd(2)).toBe("$2.00");
    expect(usd(0.18)).toBe("$0.18");
  });
  it("keeps tiny token prices readable", () => {
    expect(usd(0.00537)).toBe("$0.00537");
    expect(usd(0.0000123)).toBe("$0.0000123");
  });
  it("shows zero and missing values plainly", () => {
    expect(usd(0)).toBe("$0.00");
    expect(usd(null)).toBe("–");
    expect(usd(-1.5)).toBe("-$1.50");
  });
  it("never colours zero red", () => {
    expect(moneyTone(0)).toBe("flat");
    expect(moneyTone(0.001)).toBe("flat");
    expect(moneyTone(1)).toBe("up");
    expect(moneyTone(-1)).toBe("down");
  });
  it("shows rent in SOL", () => {
    expect(sol(2_039_280 + 1_670_400)).toBe("0.004 SOL");
  });
});

describe("times", () => {
  const at = (y: number, mo: number, d: number, h: number, mi: number) => Math.floor(new Date(y, mo, d, h, mi).getTime() / 1000);
  const now = new Date(2026, 11, 12, 10, 0).getTime();
  it("uses a 24-hour clock", () => {
    expect(clock(at(2026, 11, 12, 9, 5))).toBe("09:05");
    expect(clock(at(2026, 11, 12, 19, 30))).toBe("19:30");
  });
  it("says when a wait ends in words", () => {
    expect(endsPhrase(at(2026, 11, 12, 19, 30), now)).toBe("at 19:30 today");
    expect(endsPhrase(at(2026, 11, 13, 9, 15), now)).toBe("tomorrow at 09:15");
    expect(endsPhrase(at(2026, 11, 14, 9, 15), now)).toMatch(/^on .*14 Dec at 09:15$/);
  });
  it("gives the 24-hour check time", () => {
    expect(timeOnDate(at(2026, 11, 12, 17, 7))).toBe("17:07 on 12 Dec");
  });
  it("gives time left", () => {
    expect(duration(42 * 60)).toBe("42 min");
    expect(duration(70 * 60)).toBe("1h 10m");
    expect(duration(51 * 3600)).toBe("2d 3h");
    expect(timerText(42 * 60 + 13)).toBe("42:13");
    expect(timerText(3909)).toBe("1:05:09");
  });
});

function row(p: Partial<HistoryRow>): HistoryRow {
  return {
    id: "s1",
    mint: "m",
    symbol: "MFROG",
    name: "Moonfrog",
    imageUrl: null,
    amountUsdc: 2,
    strict: false,
    wantedAt: "2026-12-11T10:00:00.000Z",
    wantedPriceUsd: 1,
    kind: "walk",
    rounds: 0,
    decidedAt: "2026-12-11T11:00:00.000Z",
    checkAt: "2026-12-12T11:00:00.000Z",
    priceAtDecision: 1,
    after24h: null,
    move24h: null,
    status: "scored",
    note: null,
    saved: 0.84,
    missed: 0,
    spentUsdc: null,
    tokensReceived: null,
    tokensEstimated: false,
    worth24h: null,
    gain: 0,
    loss: 0,
    mock: false,
    ...p,
  };
}

const bide: OpenBide = {
  bide: "B1",
  vault: "V1",
  snapshotId: "s2",
  mint: "m2",
  symbol: "CAT",
  name: "Cat",
  imageUrl: null,
  amountUsdc: 5,
  strict: false,
  createdAt: 1000,
  unlockAt: 4600,
  extendCount: 0,
  rentLamports: 0,
  priceThen: 1,
  priceNow: 1,
};

describe("bell", () => {
  it("has a wait-over item only once the wait has ended", () => {
    expect(bellItems([bide], [], new Map(), 4000).filter((i) => i.kind === "wait-over")).toHaveLength(0);
    const items = bellItems([bide], [], new Map(), 5000);
    expect(items[0]).toMatchObject({ id: "end:B1:4600", kind: "wait-over", href: "/app/bide/s2", text: "Your CAT wait is over. Time to decide." });
  });
  it("shows the watcher's big changes and score results, newest first", () => {
    const logs = new Map([["s2", [{ key: "liquidity", text: "CAT: liquidity fell 45%", at: 4200 }]]]);
    const items = bellItems([bide], [row({})], logs, 5000);
    expect(items.map((i) => i.kind)).toEqual(["score", "wait-over", "alert"]);
    expect(items[0]).toMatchObject({ id: "score:s1", href: "/app/history#s1" });
    expect(items[2].id).toBe("alert:s2:liquidity");
  });
  it("leaves out bides still waiting for their 24-hour check", () => {
    expect(bellItems([], [row({ status: "waiting" })], new Map(), 5000)).toHaveLength(0);
  });
  it("words the score in the shared money format", () => {
    expect(scoreText(row({}))).toBe("Score ready: walking away from MFROG saved you $0.84.");
    expect(scoreText(row({ kind: "buy", saved: 0, loss: 1.2 }))).toBe("Score ready: your MFROG buy is down $1.20.");
  });
});

describe("history summary line", () => {
  it("counts every state", () => {
    expect(historySummary({ bides: 7, scored: 3, waiting: 1, open: 2, cancelled: 1, saved: 0, missed: 0, gain: 0, loss: 0 })).toBe(
      "3 scored · 1 waiting for the 24-hour check · 2 still open · 1 cancelled (not scored)",
    );
  });
});
