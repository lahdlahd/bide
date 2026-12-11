import { json } from "@/lib/http";
import { pushReady, validSubscription } from "@/lib/push";
import { addPushSubscription, loadSnapshot, pushSubscriptions, removePushSubscription } from "@/lib/store";

// Turns notifications for one bide on or off for one browser.

async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Is this browser (by its push endpoint) subscribed to this bide? */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const endpoint = new URL(req.url).searchParams.get("endpoint") ?? "";
  const subs = await pushSubscriptions(id);
  return json({ subscribed: subs.some((s) => s.endpoint === endpoint), pushReady: pushReady() });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!pushReady()) return json({ error: "Notifications aren't set up on this server yet (no VAPID keys)." }, 503);
  const snap = await loadSnapshot(id);
  if (!snap?.vault) return json({ error: "Notifications are for bides with USDC in a vault." }, 404);
  const { subscription } = await body(req);
  if (!validSubscription(subscription)) return json({ error: "That push subscription doesn't look right." }, 400);
  await addPushSubscription(id, { endpoint: subscription.endpoint, keys: subscription.keys, expirationTime: subscription.expirationTime ?? null });
  return json({ subscribed: true }, 201);
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const { endpoint } = await body(req);
  if (typeof endpoint !== "string") return json({ error: "Send the endpoint to remove." }, 400);
  await removePushSubscription(id, endpoint);
  return json({ subscribed: false });
}
