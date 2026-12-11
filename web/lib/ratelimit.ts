// Per-IP rate limits for the API routes, so a script can't burn through the
// CoinGecko plan, the Jupiter quota or the Redis allowance. Counters live in
// the same store as everything else and reset every minute.
import "server-only";
import { createHash } from "node:crypto";
import { json } from "./http";
import { kv } from "./kv";

export const LIMITS = {
  snapshot: 10, // POST /api/snapshot: a CoinGecko call and a new record each time
  write: 20, // link, decision
  alerts: 10, // push subscribe
  read: 60, // token, live, ohlcv, trending, history
  quote: 30, // Jupiter plan
} as const;

export type LimitName = keyof typeof LIMITS;

const WINDOW_SECONDS = 60;

/** The caller's IP as Vercel reports it; "local" on your own machine. */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip");
  if (real) return real.trim();
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return "local";
}

/**
 * Counts this request and returns a 429 response when the caller is over the
 * limit, or null to carry on. If the store can't be reached it lets the
 * request through rather than taking the app down with it.
 */
export async function rateLimit(req: Request, name: LimitName, max: number = LIMITS[name]): Promise<Response | null> {
  const bucket = Math.floor(Date.now() / 1000 / WINDOW_SECONDS);
  const who = createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 24);
  let n: number;
  try {
    n = await kv().incr(`rl/${name}-${bucket}-${who}`, WINDOW_SECONDS + 5);
  } catch {
    return null;
  }
  if (n <= max) return null;
  const res = json({ error: "Too many requests. Wait a minute and try again." }, 429);
  res.headers.set("retry-after", String(WINDOW_SECONDS - (Math.floor(Date.now() / 1000) % WINDOW_SECONDS)));
  return res;
}
