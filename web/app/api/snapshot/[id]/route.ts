import { json } from "@/lib/http";
import { loadSnapshot } from "@/lib/store";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const snap = await loadSnapshot(id);
  return snap ? json(snap) : json({ error: "No snapshot with that id." }, 404);
}
