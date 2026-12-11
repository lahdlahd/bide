import { isSolanaAddress } from "@/lib/coingecko";
import { fail, json } from "@/lib/http";
import { takeSnapshot } from "@/lib/snapshot";
import { saveSnapshot } from "@/lib/store";
import { rateLimit } from "@/lib/ratelimit";

// Day 3 ties each snapshot to the bide's on-chain account when the vault is created.
export async function POST(req: Request) {
  const limited = await rateLimit(req, "snapshot");
  if (limited) return limited;
  let mint = "";
  try {
    mint = String(((await req.json()) as { mint?: unknown }).mint ?? "").trim();
  } catch {
    return json({ error: "Send JSON with a mint address." }, 400);
  }
  if (!isSolanaAddress(mint)) return json({ error: "That doesn't look like a Solana token address." }, 400);
  try {
    const snap = await takeSnapshot(mint);
    if (snap.market.priceUsd === null) return json({ error: "CoinGecko has no price for this token yet, so there's nothing to compare against." }, 422);
    await saveSnapshot(snap);
    return json(snap, 201);
  } catch (e) {
    return fail(e);
  }
}
