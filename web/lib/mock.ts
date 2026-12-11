// Made-up data for running Bide without a CoinGecko key. Every number moves
// with the clock, so the live panel and chart change while you watch.
// The app shows a "sample data" banner whenever this is in use.
import type { Candle, Holder, Maybe, TokenMarket, TokenSafety, Trade, TrendingToken } from "./types";
import type { Timeframe } from "./coingecko";

const SAMPLE = [
  { mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", name: "Popcat Sample", symbol: "SPOP", base: 0.42 },
  { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", name: "Bonk Sample", symbol: "SBONK", base: 0.000021 },
  { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", name: "Wif Sample", symbol: "SWIF", base: 1.9 },
  { mint: "HeLp6NuQkmYB4pYWo2zYs22mESHXPQYzXbB8n4V98jwC", name: "Agent Sample", symbol: "SAGNT", base: 0.0031 },
  { mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", name: "Fartcoin Sample", symbol: "SFART", base: 0.88 },
];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rand(seed: number): number {
  // mulberry32, one step
  let t = (seed + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function info(mint: string) {
  const s = SAMPLE.find((x) => x.mint === mint);
  if (s) return s;
  const h = hash(mint);
  return { mint, name: `Sample ${mint.slice(0, 4)}`, symbol: `S${mint.slice(0, 3).toUpperCase()}`, base: 0.001 + (h % 1000) / 1000 };
}

/** Price at a given minute: a smooth drift plus noise, mostly downward over hours, like most new tokens. */
function priceAt(mint: string, minute: number): number {
  const { base } = info(mint);
  const h = hash(mint);
  const drift = 0.45 * Math.sin(minute / 400 + (h % 13)) - 0.15;
  const wave = 0.08 * Math.sin(minute / 47 + (h % 10)) + 0.04 * Math.sin(minute / 9 + (h % 7));
  const noise = (rand(h ^ minute) - 0.5) * 0.03;
  return base * Math.exp(Math.max(-2.5, Math.min(1.5, drift + wave + noise)));
}

const nowMinute = () => Math.floor(Date.now() / 60000);

export function trending(): TrendingToken[] {
  const m = nowMinute();
  return SAMPLE.map((s) => {
    const p = priceAt(s.mint, m);
    const p24 = priceAt(s.mint, m - 1440);
    const h = hash(s.mint);
    return {
      mint: s.mint,
      name: s.name,
      symbol: s.symbol,
      imageUrl: null,
      priceUsd: p,
      change24hPercent: ((p - p24) / p24) * 100,
      liquidityUsd: 40_000 + (h % 900_000),
      volume24hUsd: 100_000 + (h % 4_000_000),
      poolAddress: "Pool" + s.mint.slice(4),
      dex: "Sample DEX",
    };
  });
}

function liquidity(mint: string, minute: number): number {
  const h = hash(mint);
  const base = 40_000 + (h % 900_000);
  return base * (0.75 + 0.25 * Math.cos(minute / 180 + (h % 5)));
}

export function tokenMarket(mint: string): TokenMarket {
  const m = nowMinute();
  const i = info(mint);
  const p = priceAt(mint, m);
  const liq = liquidity(mint, m);
  return {
    mint,
    name: i.name,
    symbol: i.symbol,
    imageUrl: null,
    priceUsd: p,
    liquidityUsd: liq,
    volume24hUsd: liq * 3.1,
    fdvUsd: p * 1_000_000_000,
    marketCapUsd: p * 800_000_000,
    topPool: { address: "Pool" + mint.slice(4), name: `${i.symbol} / SOL`, dex: "Sample DEX", liquidityUsd: liq * 0.8, priceUsd: p, tokenIsBase: true },
  };
}

export function tokenSafety(mint: string): TokenSafety {
  const h = hash(mint);
  const m = nowMinute();
  return {
    mintAuthority: "no",
    freezeAuthority: h % 5 === 0 ? "yes" : "no",
    gtScore: 40 + (h % 50),
    holderCount: 3000 + (h % 20000) + Math.floor((m % 600) / 3),
    top10Percent: 18 + (h % 30) + 3 * Math.sin(m / 300),
  };
}

export function topHolders(mint: string, count: number): Maybe<Holder[]> {
  const h = hash(mint);
  const m = nowMinute();
  return Array.from({ length: count }, (_, i) => {
    // Holder 3 sells down over time, so the "top holders" line has something to show.
    const selling = i === 2 ? Math.max(0.4, 1 - (m % 720) / 900) : 1;
    const pct = ((12 - i) * (1 + (h % 7) / 10)) * selling;
    return { rank: i + 1, address: `SampleHolder${i + 1}${mint.slice(0, 20)}`.slice(0, 44), amount: pct * 1e7, percent: pct };
  });
}

export function recentTrades(mint: string, minUsd: number): Maybe<Trade[]> {
  const h = hash(mint);
  const m = nowMinute();
  const out: Trade[] = [];
  for (let k = 0; k < 40; k++) {
    const minute = m - k * 7;
    const r = rand(h ^ (minute * 31));
    const vol = 200 + r * 15_000;
    if (vol < minUsd) continue;
    out.push({
      txHash: `sample${minute}${k}`,
      kind: r > 0.45 ? "sell" : "buy",
      volumeUsd: vol,
      wallet: `SampleWallet${(h + k) % 97}`,
      at: new Date(minute * 60000).toISOString(),
    });
  }
  return out;
}

export function poolCandles(_pool: string, mint: string, tf: Timeframe, limit: number): Candle[] {
  const step = tf.seconds / 60;
  const end = Math.floor(nowMinute() / step) * step;
  const out: Candle[] = [];
  for (let i = limit - 1; i >= 0; i--) {
    const start = end - i * step;
    let open = priceAt(mint, start);
    let high = open;
    let low = open;
    let close = open;
    for (let k = 1; k <= step; k++) {
      const p = priceAt(mint, start + k);
      high = Math.max(high, p);
      low = Math.min(low, p);
      close = p;
    }
    out.push({ time: start * 60, open, high, low, close, volume: 500 + rand(hash(mint) ^ start) * 20_000 });
  }
  return out;
}
