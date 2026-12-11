import { buildHistory } from "@/lib/history";
import { json } from "@/lib/http";
import { loadSnapshot, snapshotIdsForOwner } from "@/lib/store";
import type { Snapshot } from "@/lib/types";
import { rateLimit } from "@/lib/ratelimit";
import { fillDueOutcomes } from "@/lib/wallet-view";

export const dynamic = "force-dynamic";

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX = 100;

/** Every bide this wallet locked through Bide, with the 24-hour score. Bides are public on chain anyway. */
export async function GET(req: Request, ctx: { params: Promise<{ owner: string }> }) {
  const limited = await rateLimit(req, "read");
  if (limited) return limited;
  const { owner } = await ctx.params;
  if (!ADDRESS.test(owner)) return json({ error: "That doesn't look like a Solana wallet address." }, 400);
  const ids = (await snapshotIdsForOwner(owner)).slice(0, MAX);
  const snaps = (await Promise.all(ids.map((id) => loadSnapshot(id).catch(() => null)))).filter(
    (s): s is Snapshot => !!s && s.vault?.owner === owner,
  );
  await fillDueOutcomes(snaps); // scoring doesn't wait for the background job
  return json(buildHistory(snaps));
}
