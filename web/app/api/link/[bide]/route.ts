import { json } from "@/lib/http";
import { findSnapshotIdForBide } from "@/lib/store";

/** Which snapshot a bide belongs to, for the "Your bides" list. */
export async function GET(_req: Request, ctx: { params: Promise<{ bide: string }> }) {
  const { bide } = await ctx.params;
  const snapshotId = await findSnapshotIdForBide(bide);
  return snapshotId ? json({ snapshotId }) : json({ error: "No snapshot for that bide." }, 404);
}
