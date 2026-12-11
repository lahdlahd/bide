// Sends Web Push notifications with VAPID keys (npm run vapid makes a pair).
// The browser's service worker (public/sw.js) shows them, even with the tab closed.
import "server-only";
import webpush from "web-push";
import { pushSubscriptions, removePushSubscription } from "./store";
import type { PushSub } from "./types";

export interface PushMessage {
  title: string;
  body: string;
  url: string; // where a tap on the notification opens
  tag?: string; // same tag replaces an earlier notification instead of stacking
}

export function pushConfig(env: NodeJS.ProcessEnv = process.env) {
  const publicKey = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = env.VAPID_PRIVATE_KEY;
  const subject = env.VAPID_SUBJECT || "mailto:bide@example.com";
  return publicKey && privateKey ? { publicKey, privateKey, subject } : null;
}

export function pushReady(): boolean {
  return pushConfig() !== null;
}

/** Checks the shape of a subscription a browser sent us. */
export function validSubscription(v: unknown): v is PushSub {
  if (!v || typeof v !== "object") return false;
  const s = v as PushSub;
  if (typeof s.endpoint !== "string" || s.endpoint.length > 1000) return false;
  try {
    const u = new URL(s.endpoint);
    if (u.protocol !== "https:") return false;
  } catch {
    return false;
  }
  const k = s.keys;
  return !!k && typeof k.p256dh === "string" && typeof k.auth === "string" && k.p256dh.length < 200 && k.auth.length < 100;
}

export type Sender = (sub: PushSub, payload: string) => Promise<void>;

/** The real sender. Tests swap in their own. */
export const webPushSender: Sender = async (sub, payload) => {
  const cfg = pushConfig();
  if (!cfg) throw new Error("push not configured");
  await webpush.sendNotification(sub, payload, {
    vapidDetails: { subject: cfg.subject, publicKey: cfg.publicKey, privateKey: cfg.privateKey },
    TTL: 6 * 3600,
    urgency: "high",
  });
};

/** Sends one message to every browser subscribed to a snapshot. Returns how many got it. */
export async function notifySnapshot(id: string, msg: PushMessage, send: Sender = webPushSender): Promise<number> {
  const subs = await pushSubscriptions(id);
  let delivered = 0;
  const payload = JSON.stringify(msg);
  for (const sub of subs) {
    try {
      await send(sub, payload);
      delivered++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // 404/410: the browser dropped this subscription, so forget it.
      if (status === 404 || status === 410) await removePushSubscription(id, sub.endpoint);
    }
  }
  return delivered;
}
