import { isSolanaAddress, tokenMarket, tokenSafety, usingMock } from "@/lib/coingecko";
import { fail, json } from "@/lib/http";

export async function GET(_req: Request, ctx: { params: Promise<{ mint: string }> }) {
  const { mint } = await ctx.params;
  if (!isSolanaAddress(mint)) return json({ error: "That doesn't look like a Solana token address." }, 400);
  try {
    const [market, safety] = await Promise.all([tokenMarket(mint), tokenSafety(mint)]);
    return json({ market, safety, mock: usingMock() });
  } catch (e) {
    return fail(e);
  }
}
