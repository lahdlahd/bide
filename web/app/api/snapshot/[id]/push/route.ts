import { json } from "@/lib/http";
import { pushReady, validSubscription } from "@/lib/push";
import { rateLimit } from "@/lib/ratelimit";
import { addPushSubscription, loadSnapshot, pushSubscriptions, removePushSubscription } from "@/lib/store";
import { alertsMessage } from "@/lib/wallet-auth";
import { freshTime, verifyWalletSignature } from "@/lib/wallet-verify";

// Turns notifications for one bide on or off for one browser.
// Turning them on needs a signed message from the bide's owner, so nobody else
// can add browsers (and push the owner's own browser off the list).
// Turning them off needs the browser's push endpoint, which only that browser knows.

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
  const limited = await rateLimit(req, "alerts");
  if (limited) return limited;
  const { id } = await ctx.params;
  if (!pushReady()) return json({ error: "Notifications aren't set up on this server yet (no VAPID keys)." }, 503);
  const snap = await loadSnapshot(id);
  if (!snap?.vault) return json({ error: "Notifications are for bides with USDC in a vault." }, 404);
  const { subscription, signature, at } = await body(req);
  if (!validSubscription(subscription)) return json({ error: "That push subscription doesn't look right." }, 400);
  if (typeof signature !== "string" || !freshTime(at)) return json({ error: "Sign the request with the wallet that owns this bide." }, 401);
  if (!verifyWalletSignature(snap.vault.owner, alertsMessage(id, subscription.endpoint, at), signature))
    return json({ error: "Only the wallet that owns this bide can turn on its alerts." }, 403);
  await addPushSubscription(id, { endpoint: subscription.endpoint, keys: subscription.keys, expirationTime: subscription.expirationTime ?? null });
  return json({ subscribed: true }, 201);
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const limited = await rateLimit(req, "write");
  if (limited) return limited;
  const { id } = await ctx.params;
  const { endpoint } = await body(req);
  if (typeof endpoint !== "string") return json({ error: "Send the endpoint to remove." }, 400);
  await removePushSubscription(id, endpoint);
  return json({ subscribed: false });
}
