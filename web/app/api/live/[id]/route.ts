import { usingMock } from "@/lib/coingecko";
import { compare } from "@/lib/compare";
import { fail, json } from "@/lib/http";
import { currentState } from "@/lib/snapshot";
import { loadSnapshot } from "@/lib/store";
import { rateLimit } from "@/lib/ratelimit";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(req, "read");
  if (limited) return limited;
  const { id } = await ctx.params;
  const snap = await loadSnapshot(id);
  if (!snap) return json({ error: "No snapshot with that id." }, 404);
  try {
    const now = await currentState(snap);
    return json({
      checkedAt: new Date().toISOString(),
      market: now.market,
      safety: now.safety,
      comparison: compare(snap, now),
      mock: usingMock(),
    });
  } catch (e) {
    return fail(e);
  }
}
