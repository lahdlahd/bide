import { pickTimeframe, poolCandles, tokenMarket, usingMock } from "@/lib/coingecko";
import { fail, json } from "@/lib/http";
import { loadSnapshot } from "@/lib/store";
import { rateLimit } from "@/lib/ratelimit";

// Candles for the token's top pool, from a little before the snapshot until now.
// The lead-in gives the chart some context in the first minutes of a bide.
const LEAD_IN_CANDLES = 30;

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(req, "read");
  if (limited) return limited;
  const { id } = await ctx.params;
  const snap = await loadSnapshot(id);
  if (!snap) return json({ error: "No snapshot with that id." }, 404);
  try {
    // Use the pool from the snapshot; if it had none, look again now.
    const pool = snap.market.topPool?.address ?? (await tokenMarket(snap.mint)).topPool?.address;
    if (!pool) return json({ error: "CoinGecko lists no pool for this token, so there's no chart." }, 404);
    const takenAt = Math.floor(Date.parse(snap.takenAt) / 1000);
    const nowSec = Math.floor(Date.now() / 1000);
    const tf = pickTimeframe(nowSec - takenAt);
    const sinceCandles = Math.ceil((nowSec - takenAt) / tf.seconds) + 1;
    const candles = await poolCandles(pool, snap.mint, tf, Math.min(1000, sinceCandles + LEAD_IN_CANDLES));
    const from = takenAt - LEAD_IN_CANDLES * tf.seconds;
    return json({
      pool,
      timeframe: tf,
      snapshot: { time: takenAt, priceUsd: snap.market.priceUsd },
      candles: candles.filter((c) => c.time >= from - tf.seconds),
      mock: usingMock(),
    });
  } catch (e) {
    return fail(e);
  }
}
