// Runs the watcher every minute against your local app (npm run dev in another
// terminal). On the live site a scheduler calls the same endpoint instead.
//   npm run watcher            -> http://localhost:3000
//   npm run watcher -- <url>   -> another address
import { readFileSync } from "node:fs";

function envFile(name) {
  try {
    const out = {};
    for (const line of readFileSync(name, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
    return out;
  } catch {
    return {};
  }
}

const env = { ...envFile(".env"), ...envFile(".env.local"), ...process.env };
const base = (process.argv[2] || "http://localhost:3000").replace(/\/+$/, "");
const headers = env.CRON_SECRET ? { authorization: `Bearer ${env.CRON_SECRET}` } : {};

async function round() {
  const t = new Date().toLocaleTimeString();
  try {
    const r = await fetch(`${base}/api/cron/watch`, { headers });
    const j = await r.json();
    if (!r.ok) return console.log(`${t}  ${r.status} ${j.error ?? ""}`);
    const lines = j.reports.map((x) => `${x.symbol} ${x.state}${x.sent ? `, ${x.sent} sent` : ""}${x.error ? ` (${x.error})` : ""}`);
    console.log(`${t}  ${j.checked} bide(s)${j.push ? "" : ", push off (no VAPID keys)"}${lines.length ? ": " + lines.join("; ") : ""}`);
  } catch (e) {
    console.log(`${t}  couldn't reach ${base}: ${e.message}`);
  }
}

console.log(`Watching ${base} every 60 seconds. Ctrl+C to stop.`);
await round();
setInterval(round, 60_000);
