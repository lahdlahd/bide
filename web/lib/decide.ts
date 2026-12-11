// The decision screen's plain-English points: what changed since you wanted the
// token, and what your USDC would be worth if you had bought then. These are
// Bide's own readings of CoinGecko data, not CoinGecko fields and not advice.
import { RULES, type Comparison } from "./compare";
import { isMissing } from "./types";

const pct = (n: number) => `${Math.abs(n) >= 10 ? Math.round(Math.abs(n)) : Math.abs(n).toFixed(1)}%`;
const money = (n: number) => `$${n >= 100 ? n.toFixed(0) : n.toFixed(2)}`;

export interface DecisionPoint {
  text: string;
  tone: "good" | "bad" | "neutral";
}

export function decisionPoints(cmp: Comparison, amountUsdc: number, symbol: string): DecisionPoint[] {
  const out: DecisionPoint[] = [];
  const p = cmp.price.percent;
  if (p !== null) {
    const worth = amountUsdc * (1 + p / 100);
    if (Math.abs(p) < 1) {
      out.push({ text: `${symbol}'s price is about where it was when you wanted it.`, tone: "neutral" });
    } else {
      out.push({
        text: `${symbol} is ${p > 0 ? "up" : "down"} ${pct(p)} since you wanted it. Had you bought then, your ${amountUsdc} USDC would be worth about ${money(worth)} now.`,
        tone: p > 0 ? "good" : "bad",
      });
    }
  }
  const l = cmp.liquidity.percent;
  if (l !== null && Math.abs(l) >= 5) {
    out.push({
      text:
        l <= -RULES.liquidityDropPercent
          ? `Liquidity fell ${pct(l)}. Selling later could cost more than it would have.`
          : `Liquidity is ${l > 0 ? "up" : "down"} ${pct(l)}.`,
      tone: l < 0 ? "bad" : "good",
    });
  }
  if (!isMissing(cmp.holderMoves)) {
    const big = cmp.holderMoves.filter((m) => m.soldPercent >= RULES.holderSellPercent);
    if (big.length === 1) out.push({ text: `The #${big[0].rank} holder sold at least ${pct(big[0].soldPercent)} of their tokens.`, tone: "bad" });
    else if (big.length > 1) out.push({ text: `${big.length} of the top 10 holders each sold ${RULES.holderSellPercent}% or more of their tokens.`, tone: "bad" });
    else out.push({ text: "None of the top 10 holders sold a big part of their tokens.", tone: "good" });
  }
  if (!isMissing(cmp.largeSells) && cmp.largeSells.count > 0) {
    out.push({
      text: `${cmp.largeSells.count} large sell${cmp.largeSells.count === 1 ? "" : "s"} (${money(cmp.largeSells.totalUsd)} in all) since you wanted it.`,
      tone: "bad",
    });
  }
  if (cmp.authority.mint.changed || cmp.authority.freeze.changed) {
    out.push({ text: "Control of the token changed: check the mint and freeze rows below before you buy.", tone: "bad" });
  }
  const h = cmp.holderCount.percent;
  if (h !== null && Math.abs(h) >= 5) out.push({ text: `The number of holders is ${h > 0 ? "up" : "down"} ${pct(h)}.`, tone: h > 0 ? "good" : "bad" });
  return out;
}
