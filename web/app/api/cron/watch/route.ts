import { timingSafeEqual } from "node:crypto";
import { json } from "@/lib/http";
import { watchAll } from "@/lib/watch-run";

// One watcher round. Call it every minute from a scheduler (README: "Watcher"),
// with the header  Authorization: Bearer <CRON_SECRET>.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function allowed(req: Request): boolean | "no-secret" {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV === "production" ? "no-secret" : true; // open on your own machine only
  const got = req.headers.get("authorization") ?? "";
  const want = `Bearer ${secret}`;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(req: Request) {
  const ok = allowed(req);
  if (ok === "no-secret") return json({ error: "Set CRON_SECRET on the server first." }, 503);
  if (!ok) return json({ error: "Not allowed." }, 401);
  const started = Date.now();
  const result = await watchAll();
  return json({ ...result, ms: Date.now() - started, at: new Date().toISOString() });
}

export const GET = run;
export const POST = run;
