import { PublicKey } from "@solana/web3.js";
import { json } from "@/lib/http";
import { isSolanaAddress } from "@/lib/coingecko";
import { JupiterError, swapPlan } from "@/lib/jupiter";
import { canBuyNow } from "@/lib/solana/config";
import { readBide, serverConnection } from "@/lib/solana/server";
import { MAX_DEPOSIT_USDC } from "@/lib/solana/program";
import { rateLimit } from "@/lib/ratelimit";

// The Jupiter swap plan for a bide: all of its USDC into its token, for its
// owner. Everything comes from the bide on chain, not from the browser.
export async function GET(req: Request) {
  const limited = await rateLimit(req, "quote");
  if (limited) return limited;
  if (!canBuyNow()) return json({ error: "Buy now only works on mainnet, where Jupiter's routes are." }, 400);
  const url = new URL(req.url);
  const bide = url.searchParams.get("bide") ?? "";
  const slippage = Math.round(Number(url.searchParams.get("slippageBps") ?? "100"));
  if (!Number.isFinite(slippage) || slippage < 10 || slippage > 1000) return json({ error: "Slippage must be between 0.1% and 10%." }, 400);

  try {
    let outputMint: string, amount: bigint, taker: string;
    if (bide) {
      if (!isSolanaAddress(bide)) return json({ error: "That bide address doesn't look right." }, 400);
      const account = await readBide(bide, 2);
      if (!account) return json({ error: "That bide isn't on chain (or it has already been closed)." }, 404);
      [outputMint, amount, taker] = [account.targetMint, account.amount, account.owner];
    } else {
      // Retrying the swap after a two-step Buy now, when the bide is already closed.
      outputMint = url.searchParams.get("outputMint") ?? "";
      taker = url.searchParams.get("taker") ?? "";
      const raw = url.searchParams.get("amount") ?? "";
      if (!isSolanaAddress(outputMint) || !isSolanaAddress(taker) || !/^\d{1,9}$/.test(raw)) return json({ error: "Missing the token, wallet or amount." }, 400);
      amount = BigInt(raw);
      if (amount <= 0n || amount > BigInt(MAX_DEPOSIT_USDC) * 1_000_000n) return json({ error: "The amount must be between 0 and 25 USDC." }, 400);
    }
    const plan = await swapPlan(outputMint, amount, taker, slippage);
    const mint = await serverConnection().getParsedAccountInfo(new PublicKey(outputMint)).catch(() => null);
    const parsed = mint?.value?.data as { parsed?: { info?: { decimals?: number } } } | undefined;
    plan.outputDecimals = parsed?.parsed?.info?.decimals ?? null;
    return json(plan);
  } catch (e) {
    if (e instanceof JupiterError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Couldn't get a swap route right now." }, 502);
  }
}
