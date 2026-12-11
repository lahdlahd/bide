// Server-only CoinGecko client. The API key is read here and never sent to
// the browser: every page calls Bide's own /api routes, which call this.
import "server-only";
import type {
  Authority,
  Candle,
  Holder,
  Maybe,
  PoolSummary,
  TokenMarket,
  TokenSafety,
  Trade,
  TrendingToken,
} from "./types";
import * as mock from "./mock";
import { isExcluded } from "./filters";
import { safeImageUrl } from "./format";

const NETWORK = "solana";

export function config() {
  const key = process.env.COINGECKO_API_KEY?.trim() || "";
  const plan = (process.env.COINGECKO_API_PLAN || "pro").toLowerCase() === "demo" ? "demo" : "pro";
  const useMock = process.env.COINGECKO_MOCK === "1" || !key;
  const base = plan === "demo" ? "https://api.coingecko.com/api/v3" : "https://pro-api.coingecko.com/api/v3";
  const header = plan === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key";
  return { key, plan, useMock, base, header } as const;
}

export function usingMock(): boolean {
  return config().useMock;
}

/** Thrown when CoinGecko answers with an error. `planLimited` means the key's plan doesn't include the endpoint. */
export class CoinGeckoError extends Error {
  constructor(
    message: string,
    public status: number,
    public planLimited: boolean,
  ) {
    super(message);
  }
}

// Small in-memory cache, so a page refreshing every few seconds doesn't spend
// API credits on data CoinGecko itself only updates every so often.
const cache = new Map<string, { until: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();

async function get<T>(path: string, ttlSeconds: number): Promise<T> {
  const { key, base, header } = config();
  const now = Date.now();
  const hit = cache.get(path);
  if (hit && hit.until > now) return hit.value as T;
  const running = inflight.get(path);
  if (running) return running as Promise<T>;

  const p = (async () => {
    const res = await fetch(base + path, {
      headers: { accept: "application/json", [header]: key },
      cache: "no-store",
    });
    if (!res.ok) {
      const planLimited = res.status === 401 || res.status === 403;
      throw new CoinGeckoError(`CoinGecko ${res.status} on ${path.split("?")[0]}`, res.status, planLimited);
    }
    const json = (await res.json()) as T;
    cache.set(path, { until: Date.now() + ttlSeconds * 1000, value: json });
    return json;
  })();
  inflight.set(path, p);
  try {
    return await p;
  } finally {
    inflight.delete(path);
  }
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

const authority = (v: unknown): Authority => (v === "yes" ? "yes" : v === "no" ? "no" : "unknown");

/** Solana addresses are base58, 32 to 44 characters. Anything else never reaches CoinGecko. */
export function isSolanaAddress(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

const stripNetwork = (id: string | undefined | null): string => (id ? id.replace(/^solana_/, "") : "");

// ---------- Trending ----------

interface RawPool {
  id: string;
  attributes: Record<string, any>;
  relationships?: Record<string, { data?: { id: string } | null }>;
}
interface RawIncluded {
  id: string;
  type: string;
  attributes: Record<string, any>;
}

export async function trending(): Promise<TrendingToken[]> {
  if (usingMock()) return mock.trending();
  const seen = new Set<string>();
  const out: TrendingToken[] = [];
  for (const page of [1, 2]) {
    const raw = await get<{ data: RawPool[]; included?: RawIncluded[] }>(
      `/onchain/networks/${NETWORK}/trending_pools?include=base_token,quote_token,dex&duration=1h&page=${page}`,
      60,
    );
    const inc = new Map((raw.included || []).map((i) => [i.id, i]));
    for (const pool of raw.data || []) {
      const baseId = pool.relationships?.base_token?.data?.id;
      const quoteId = pool.relationships?.quote_token?.data?.id;
      const dexId = pool.relationships?.dex?.data?.id;
      // Pick the side of the pool that isn't SOL, a stablecoin or an LST.
      const sides = [
        { tok: baseId ? inc.get(baseId) : undefined, isBase: true },
        { tok: quoteId ? inc.get(quoteId) : undefined, isBase: false },
      ];
      const pick = sides.find((s) => s.tok && !isExcluded(s.tok.attributes.address, s.tok.attributes.symbol));
      if (!pick?.tok) continue;
      const mint = pick.tok.attributes.address as string;
      if (!mint || seen.has(mint)) continue;
      seen.add(mint);
      const a = pool.attributes;
      out.push({
        mint,
        name: pick.tok.attributes.name ?? "",
        symbol: pick.tok.attributes.symbol ?? "",
        imageUrl: safeImageUrl(pick.tok.attributes.image_url),
        priceUsd: num(pick.isBase ? a.base_token_price_usd : a.quote_token_price_usd),
        change24hPercent: pick.isBase ? num(a.price_change_percentage?.h24) : null,
        liquidityUsd: num(a.reserve_in_usd),
        volume24hUsd: num(a.volume_usd?.h24),
        poolAddress: a.address,
        dex: dexId ? (inc.get(dexId)?.attributes.name ?? dexId) : null,
      });
    }
    if (out.length >= 15) break;
  }
  return out.slice(0, 15);
}

// ---------- Token market data ----------

export async function tokenMarket(mint: string): Promise<TokenMarket> {
  if (usingMock()) return mock.tokenMarket(mint);
  const raw = await get<{ data: RawPool; included?: RawIncluded[] }>(
    `/onchain/networks/${NETWORK}/tokens/${mint}?include=top_pools`,
    20,
  );
  const a = raw.data.attributes;
  const pools = (raw.included || []).filter((i) => i.type === "pool");
  let topPool: PoolSummary | null = null;
  // CoinGecko lists top pools by liquidity; take the deepest one.
  const best = pools
    .map((p) => ({ p, liq: num(p.attributes.reserve_in_usd) ?? 0 }))
    .sort((x, y) => y.liq - x.liq)[0]?.p;
  if (best) {
    const rel = (best as unknown as RawPool).relationships;
    const baseMint = stripNetwork(rel?.base_token?.data?.id);
    const tokenIsBase = !baseMint || baseMint === mint;
    topPool = {
      address: best.attributes.address,
      name: best.attributes.name ?? "",
      dex: stripNetwork(rel?.dex?.data?.id) || null,
      liquidityUsd: num(best.attributes.reserve_in_usd),
      priceUsd: num(tokenIsBase ? best.attributes.base_token_price_usd : best.attributes.quote_token_price_usd),
      tokenIsBase,
    };
  }
  return {
    mint,
    name: a.name ?? "",
    symbol: a.symbol ?? "",
    imageUrl: safeImageUrl(a.image_url),
    priceUsd: num(a.price_usd),
    liquidityUsd: num(a.total_reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    topPool,
  };
}

// ---------- Safety: authorities, GT Score, holders ----------

export async function tokenSafety(mint: string): Promise<TokenSafety> {
  if (usingMock()) return mock.tokenSafety(mint);
  const raw = await get<{ data: { attributes: Record<string, any> } }>(
    `/onchain/networks/${NETWORK}/tokens/${mint}/info`,
    120,
  );
  const a = raw.data.attributes;
  return {
    mintAuthority: authority(a.mint_authority),
    freezeAuthority: authority(a.freeze_authority),
    gtScore: num(a.gt_score),
    holderCount: num(a.holders?.count),
    top10Percent: num(a.holders?.distribution_percentage?.top_10),
  };
}

// ---------- Top holders (paid plans) ----------

export async function topHolders(mint: string, count = 10): Promise<Maybe<Holder[]>> {
  if (usingMock()) return mock.topHolders(mint, count);
  try {
    const raw = await get<{ data: { attributes: { holders: Record<string, any>[] } } }>(
      `/onchain/networks/${NETWORK}/tokens/${mint}/top_holders?holders=${count}`,
      90,
    );
    return (raw.data.attributes.holders || []).map((h) => ({
      rank: Number(h.rank),
      address: String(h.address),
      amount: num(h.amount) ?? 0,
      percent: num(h.percentage) ?? 0,
    }));
  } catch (e) {
    return missingFrom(e, "Top holders");
  }
}

// ---------- Large trades (paid plans) ----------

export async function recentTrades(mint: string, minUsd: number): Promise<Maybe<Trade[]>> {
  if (usingMock()) return mock.recentTrades(mint, minUsd);
  try {
    const raw = await get<{ data: { attributes: Record<string, any> }[] }>(
      `/onchain/networks/${NETWORK}/tokens/${mint}/trades?trade_volume_in_usd_greater_than=${Math.floor(minUsd)}&trading_period=1d`,
      30,
    );
    return (raw.data || []).map((t) => ({
      txHash: String(t.attributes.tx_hash),
      kind: t.attributes.kind === "sell" ? "sell" : "buy",
      volumeUsd: num(t.attributes.volume_in_usd) ?? 0,
      wallet: String(t.attributes.tx_from_address ?? ""),
      at: String(t.attributes.block_timestamp),
    }));
  } catch (e) {
    return missingFrom(e, "Large trades");
  }
}

// ---------- OHLCV for the token's top pool ----------

export type Timeframe = { timeframe: "minute" | "hour"; aggregate: number; seconds: number };

/** Picks a candle size so "since you wanted it" fills the chart without going past the 1000-candle limit. */
export function pickTimeframe(elapsedSeconds: number): Timeframe {
  if (elapsedSeconds <= 2 * 3600) return { timeframe: "minute", aggregate: 1, seconds: 60 };
  if (elapsedSeconds <= 12 * 3600) return { timeframe: "minute", aggregate: 5, seconds: 300 };
  if (elapsedSeconds <= 72 * 3600) return { timeframe: "minute", aggregate: 15, seconds: 900 };
  return { timeframe: "hour", aggregate: 1, seconds: 3600 };
}

export async function poolCandles(pool: string, mint: string, tf: Timeframe, limit: number): Promise<Candle[]> {
  if (usingMock()) return mock.poolCandles(pool, mint, tf, limit);
  // token=<mint> makes CoinGecko price the candles in our token, whichever side of the pool it is on.
  const raw = await get<{ data: { attributes: { ohlcv_list: number[][] } } }>(
    `/onchain/networks/${NETWORK}/pools/${pool}/ohlcv/${tf.timeframe}?aggregate=${tf.aggregate}&limit=${Math.min(1000, Math.max(1, limit))}&currency=usd&token=${mint}&include_empty_intervals=true`,
    30,
  );
  return (raw.data.attributes.ohlcv_list || [])
    .map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
    .sort((a, b) => a.time - b.time);
}

function missingFrom(e: unknown, what: string) {
  if (e instanceof CoinGeckoError && e.planLimited) {
    return { missing: true as const, reason: `${what} need a paid CoinGecko plan` };
  }
  return { missing: true as const, reason: `${what} couldn't be loaded just now` };
}
