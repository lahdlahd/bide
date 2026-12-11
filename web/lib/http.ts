import "server-only";
import { CoinGeckoError } from "./coingecko";

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}

/** Turns an error into a short message for the app. Never includes the API key or full upstream URL. */
export function fail(e: unknown) {
  if (e instanceof CoinGeckoError) {
    if (e.status === 404) return json({ error: "CoinGecko doesn't have this token on Solana." }, 404);
    if (e.status === 429) return json({ error: "CoinGecko rate limit reached. Try again in a minute." }, 429);
    if (e.planLimited) return json({ error: "The CoinGecko key was refused. Check COINGECKO_API_KEY and COINGECKO_API_PLAN." }, 502);
    return json({ error: "CoinGecko didn't answer properly. Try again shortly." }, 502);
  }
  console.error(e);
  return json({ error: "Something went wrong on Bide's side." }, 500);
}
