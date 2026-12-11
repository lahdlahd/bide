// Shapes Bide uses internally. CoinGecko's raw responses are mapped into
// these in lib/coingecko.ts, so the rest of the app never touches raw JSON.

export type Authority = "yes" | "no" | "unknown";

export interface TokenMarket {
  mint: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null; // total_reserve_in_usd across pools
  volume24hUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  topPool: PoolSummary | null;
}

export interface PoolSummary {
  address: string;
  name: string;
  dex: string | null;
  liquidityUsd: number | null; // reserve_in_usd of this pool
  priceUsd: number | null; // our token's price in this pool
  tokenIsBase: boolean;
}

export interface TokenSafety {
  mintAuthority: Authority;
  freezeAuthority: Authority;
  gtScore: number | null;
  holderCount: number | null;
  top10Percent: number | null; // from holders.distribution_percentage.top_10
}

export interface Holder {
  rank: number;
  address: string;
  amount: number;
  percent: number;
}

export interface Trade {
  txHash: string;
  kind: "buy" | "sell";
  volumeUsd: number;
  wallet: string;
  at: string; // ISO time
}

export interface Candle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** A field CoinGecko couldn't give us, with the reason shown in the app. */
export interface Missing {
  missing: true;
  reason: string;
}

export type Maybe<T> = T | Missing;

export function isMissing<T>(v: Maybe<T>): v is Missing {
  return typeof v === "object" && v !== null && (v as Missing).missing === true;
}

export interface Snapshot {
  id: string;
  mint: string;
  takenAt: string; // ISO time: "when you wanted it"
  market: TokenMarket;
  safety: TokenSafety;
  topHolders: Maybe<Holder[]>; // top 10 at the moment of the snapshot
  mock: boolean;
  /** The on-chain bide holding the USDC, once the vault transaction has landed. */
  vault?: VaultLink;
  /** What the user chose when the wait ended (or when they cancelled). */
  decisions?: Decision[];
}

export interface VaultLink {
  bide: string; // bide account address (PDA)
  owner: string; // wallet
  amountUsdc: number;
  strict: boolean;
  createdAt: number; // unix seconds, from the chain
  unlockAt: number; // unlock time when linked; the chain has the latest
  signature: string;
  cluster: string;
}

export type DecisionKind = "buy" | "walk" | "cancel" | "extend";

export interface Decision {
  kind: DecisionKind;
  at: string; // ISO time
  signatures: string[];
  priceUsd: number | null; // token price (CoinGecko) when decided
  usdcSpent?: number | null; // Buy now: USDC that went into the swap
  tokensReceived?: number | null; // Buy now: tokens that arrived, read from the transaction
  unlockAt?: number; // Bide again: when the new wait ends (unix seconds), worked out from the chain
  /** The token's price 24 hours after the decision, filled in by the watcher (history rule). */
  after24h?: PriceAt | null;
}

export interface PriceAt {
  priceUsd: number | null;
  at: string; // ISO time the price is for
  source: "live" | "ohlcv" | "none";
}

/** A browser's Web Push subscription, as PushSubscription.toJSON() gives it. */
export interface PushSub {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
}

/** What the watcher has already done for one bide, so nothing is sent twice. */
export interface WatchState {
  waitEndedFor: number | null; // unlock time we already sent "the wait is over" for
  alertsSent: string[]; // big-change alert keys already sent
  lastDeepCheck: number | null; // unix seconds of the last CoinGecko comparison
  closedSeenAt: number | null; // unix seconds when the watcher first saw the vault closed
  /** Big-change alerts the watcher found, for the in-app bell (newest last). */
  log?: { key: string; text: string; at: number }[];
}

export interface TrendingToken {
  mint: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  priceUsd: number | null;
  change24hPercent: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  poolAddress: string;
  dex: string | null;
}
