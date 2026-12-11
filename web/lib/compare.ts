// "Since you wanted it": compares the token now with the snapshot taken when
// the user started a bide, and applies Bide's own alert rules. These rules are
// Bide's, not CoinGecko's, and the README says so. The watcher (Day 4) uses
// the same function, so the app and the notifications always agree.
import type { Authority, Holder, Maybe, Snapshot, TokenMarket, TokenSafety, Trade } from "./types";
import { isMissing } from "./types";

export const RULES = {
  liquidityDropPercent: 40, // liquidity down 40% or more since the snapshot
  holderSellPercent: 25, // a top-10 holder sells 25% or more of their holding
  priceMovePercent: 30, // price up or down 30% or more since the snapshot
  // A "large sell" is a sell of at least this much, or at least 1% of the
  // snapshot liquidity, whichever is bigger.
  largeSellMinUsd: 1000,
  largeSellLiquidityShare: 0.01,
} as const;

export function largeSellThresholdUsd(snapshotLiquidityUsd: number | null): number {
  return Math.max(RULES.largeSellMinUsd, (snapshotLiquidityUsd ?? 0) * RULES.largeSellLiquidityShare);
}

export interface Change {
  before: number | null;
  now: number | null;
  percent: number | null; // relative change, e.g. -42 means down 42%
}

export interface HolderMove {
  rank: number; // rank in the snapshot
  address: string;
  soldPercent: number; // share of their snapshot holding they no longer hold
  leftTopList: boolean; // not in the current list at all (we can't see the new amount)
}

export interface Alert {
  kind: "liquidity" | "holder_sell" | "authority" | "price";
  text: string; // plain English, Bide's own words
}

export interface Comparison {
  price: Change;
  liquidity: Change;
  holderCount: Change;
  top10Percent: { before: number | null; now: number | null; points: number | null };
  authority: {
    mint: { before: Authority; now: Authority; changed: boolean };
    freeze: { before: Authority; now: Authority; changed: boolean };
  };
  holderMoves: Maybe<HolderMove[]>;
  largeSells: Maybe<{ count: number; totalUsd: number; biggestUsd: number; thresholdUsd: number }>;
  alerts: Alert[];
  summary: string;
}

function change(before: number | null, now: number | null): Change {
  if (before === null || now === null || before === 0) return { before, now, percent: null };
  return { before, now, percent: ((now - before) / before) * 100 };
}

export function compareHolders(before: Holder[], now: Holder[]): HolderMove[] {
  const nowBy = new Map(now.map((h) => [h.address, h]));
  const moves: HolderMove[] = [];
  for (const h of before.slice(0, 10)) {
    if (h.amount <= 0) continue;
    const cur = nowBy.get(h.address);
    if (!cur) {
      // Gone from the current list. They hold less than whoever is last on it now.
      const floor = now.length ? Math.min(...now.map((x) => x.amount)) : 0;
      const sold = Math.max(0, (h.amount - floor) / h.amount) * 100;
      moves.push({ rank: h.rank, address: h.address, soldPercent: sold, leftTopList: true });
      continue;
    }
    const sold = ((h.amount - cur.amount) / h.amount) * 100;
    if (sold > 0.5) moves.push({ rank: h.rank, address: h.address, soldPercent: sold, leftTopList: false });
  }
  return moves.sort((a, b) => b.soldPercent - a.soldPercent);
}

const pct = (n: number) => `${Math.abs(n) >= 10 ? Math.round(Math.abs(n)) : Math.abs(n).toFixed(1)}%`;

export function compare(
  snap: Snapshot,
  now: { market: TokenMarket; safety: TokenSafety; holders: Maybe<Holder[]>; trades: Maybe<Trade[]> },
): Comparison {
  const price = change(snap.market.priceUsd, now.market.priceUsd);
  const liquidity = change(snap.market.liquidityUsd, now.market.liquidityUsd);
  const holderCount = change(snap.safety.holderCount, now.safety.holderCount);
  const t10b = snap.safety.top10Percent;
  const t10n = now.safety.top10Percent;
  const top10Percent = { before: t10b, now: t10n, points: t10b !== null && t10n !== null ? t10n - t10b : null };

  const mintAuth = snap.safety.mintAuthority;
  const freezeAuth = snap.safety.freezeAuthority;
  const authority = {
    mint: { before: mintAuth, now: now.safety.mintAuthority, changed: known(mintAuth, now.safety.mintAuthority) },
    freeze: { before: freezeAuth, now: now.safety.freezeAuthority, changed: known(freezeAuth, now.safety.freezeAuthority) },
  };

  let holderMoves: Maybe<HolderMove[]>;
  if (isMissing(snap.topHolders)) holderMoves = snap.topHolders;
  else if (isMissing(now.holders)) holderMoves = now.holders;
  else holderMoves = compareHolders(snap.topHolders, now.holders);

  const thresholdUsd = largeSellThresholdUsd(snap.market.liquidityUsd);
  let largeSells: Comparison["largeSells"];
  if (isMissing(now.trades)) largeSells = now.trades;
  else {
    const since = Date.parse(snap.takenAt);
    const sells = now.trades.filter((t) => t.kind === "sell" && t.volumeUsd >= thresholdUsd && Date.parse(t.at) >= since);
    largeSells = {
      count: sells.length,
      totalUsd: sells.reduce((s, t) => s + t.volumeUsd, 0),
      biggestUsd: sells.reduce((m, t) => Math.max(m, t.volumeUsd), 0),
      thresholdUsd,
    };
  }

  const alerts: Alert[] = [];
  if (liquidity.percent !== null && liquidity.percent <= -RULES.liquidityDropPercent) {
    alerts.push({ kind: "liquidity", text: `Liquidity is down ${pct(liquidity.percent)} since you wanted it.` });
  }
  if (!isMissing(holderMoves)) {
    const big = holderMoves.filter((m) => m.soldPercent >= RULES.holderSellPercent);
    if (big.length === 1) {
      alerts.push({ kind: "holder_sell", text: `The #${big[0].rank} holder sold at least ${pct(big[0].soldPercent)} of their tokens.` });
    } else if (big.length > 1) {
      alerts.push({ kind: "holder_sell", text: `${big.length} of the top 10 holders each sold ${RULES.holderSellPercent}% or more of their tokens.` });
    }
  }
  if (authority.mint.changed) {
    alerts.push({ kind: "authority", text: `Mint authority changed: someone ${authority.mint.now === "yes" ? "can now" : "can no longer"} create new tokens.` });
  }
  if (authority.freeze.changed) {
    alerts.push({ kind: "authority", text: `Freeze authority changed: someone ${authority.freeze.now === "yes" ? "can now" : "can no longer"} freeze holders' tokens.` });
  }
  if (price.percent !== null && Math.abs(price.percent) >= RULES.priceMovePercent) {
    alerts.push({ kind: "price", text: `Price is ${price.percent > 0 ? "up" : "down"} ${pct(price.percent)} since you wanted it.` });
  }

  return { price, liquidity, holderCount, top10Percent, authority, holderMoves, largeSells, alerts, summary: summarize(price, liquidity, holderMoves, authority) };
}

function known(before: Authority, now: Authority): boolean {
  return before !== "unknown" && now !== "unknown" && before !== now;
}

/** One plain sentence, e.g. "Since you wanted it: price down 42%, liquidity halved, two of the biggest holders sold." */
export function summarize(
  price: Change,
  liquidity: Change,
  holderMoves: Maybe<HolderMove[]>,
  authority: Comparison["authority"],
): string {
  const parts: string[] = [];
  if (price.percent !== null) {
    if (Math.abs(price.percent) < 1) parts.push("price about the same");
    else parts.push(`price ${price.percent > 0 ? "up" : "down"} ${pct(price.percent)}`);
  }
  if (liquidity.percent !== null) {
    const l = liquidity.percent;
    if (l <= -45 && l >= -55) parts.push("liquidity halved");
    else if (l <= -1) parts.push(`liquidity down ${pct(l)}`);
    else if (l >= 1) parts.push(`liquidity up ${pct(l)}`);
  }
  if (!isMissing(holderMoves)) {
    const sellers = holderMoves.filter((m) => m.soldPercent >= RULES.holderSellPercent).length;
    if (sellers === 1) parts.push("one of the biggest holders sold");
    else if (sellers > 1) parts.push(`${words(sellers)} of the biggest holders sold`);
  }
  if (authority.mint.changed || authority.freeze.changed) parts.push("control of the token changed");
  if (!parts.length) return "Since you wanted it: not enough data yet.";
  return `Since you wanted it: ${parts.join(", ")}.`;
}

function words(n: number): string {
  return ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][n] ?? String(n);
}
