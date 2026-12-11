// Builds the snapshot: the token's state at the moment the user wanted it.
// Everything on the waiting and decision screens is compared against this.
import "server-only";
import { randomUUID } from "node:crypto";
import { tokenMarket, tokenSafety, topHolders, recentTrades, usingMock } from "./coingecko";
import { largeSellThresholdUsd } from "./compare";
import type { Snapshot } from "./types";

export async function takeSnapshot(mint: string): Promise<Snapshot> {
  const [market, safety, holders] = await Promise.all([tokenMarket(mint), tokenSafety(mint), topHolders(mint, 10)]);
  return {
    id: randomUUID(),
    mint,
    takenAt: new Date().toISOString(),
    market,
    safety,
    topHolders: holders,
    mock: usingMock(),
  };
}

/** The token as it is now, in the same shape as the snapshot, for comparing. */
export async function currentState(snap: Snapshot) {
  const [market, safety, holders, trades] = await Promise.all([
    tokenMarket(snap.mint),
    tokenSafety(snap.mint),
    // A deeper list now than at the snapshot, so a seller who drops a few places is still found.
    topHolders(snap.mint, 40),
    recentTrades(snap.mint, largeSellThresholdUsd(snap.market.liquidityUsd)),
  ]);
  return { market, safety, holders, trades };
}
