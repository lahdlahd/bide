import { fail, json } from "@/lib/http";
import { rateLimit } from "@/lib/ratelimit";
import { walletView } from "@/lib/wallet-view";

export const dynamic = "force-dynamic";

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** One wallet's open bides, history and bell items. All of it is public on chain, so no sign-in. */
export async function GET(req: Request, ctx: { params: Promise<{ owner: string }> }) {
  const limited = await rateLimit(req, "read");
  if (limited) return limited;
  const { owner } = await ctx.params;
  if (!ADDRESS.test(owner)) return json({ error: "That doesn't look like a Solana wallet address." }, 400);
  try {
    return json(await walletView(owner));
  } catch (e) {
    return fail(e);
  }
}
