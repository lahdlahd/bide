import { isSolanaAddress, poolCandles, tokenMarket, usingMock } from "@/lib/coingecko";
import { fail, json } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";

// The last 24 hours of 15-minute candles for a token's top pool, for the token page.
const TF = { timeframe: "minute" as const, aggregate: 15, seconds: 900 };

export async function GET(req: Request, ctx: { params: Promise<{ mint: string }> }) {
  const limited = await rateLimit(req, "read");
  if (limited) return limited;
  const { mint } = await ctx.params;
  if (!isSolanaAddress(mint)) return json({ error: "That doesn't look like a Solana token address." }, 400);
  try {
    const pool = (await tokenMarket(mint)).topPool?.address;
    if (!pool) return json({ error: "CoinGecko lists no pool for this token, so there's no chart." }, 404);
    const candles = await poolCandles(pool, mint, TF, 97);
    const first = candles[0]?.open ?? null;
    const last = candles.at(-1)?.close ?? null;
    const change24hPercent = first && last ? ((last - first) / first) * 100 : null;
    return json({ timeframe: TF, candles, change24hPercent, mock: usingMock() });
  } catch (e) {
    return fail(e);
  }
}
