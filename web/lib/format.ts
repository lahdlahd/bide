// Number formatting shared by the pages. Safe to use in the browser.

/**
 * One money format everywhere: $383.8K, $3.7K, $12.40, $0.18, $0.00537.
 * Thousands and up are shortened; under $1, three significant digits (at
 * least two decimals), so tiny token prices stay readable.
 */
export function usd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a < 0.000005) return "$0.00";
  const sign = n < 0 ? "-" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  if (a >= 0.995) return `${sign}$${a.toFixed(2)}`;
  const decimals = Math.max(2, Math.min(12, Math.ceil(-Math.log10(a)) + 2));
  let t = a.toFixed(decimals);
  t = t.replace(/0+$/, "");
  if ((t.split(".")[1] ?? "").length < 2) t = a.toFixed(2);
  return `${sign}$${t}`;
}

/** Tone for a money amount: zero is neutral, never red. */
export function moneyTone(n: number | null | undefined): "up" | "down" | "flat" {
  if (n === null || n === undefined || Math.abs(n) < 0.005) return "flat";
  return n > 0 ? "up" : "down";
}

export function sol(lamports: number): string {
  const v = lamports / 1e9;
  return `${v >= 0.1 ? v.toFixed(2) : v.toFixed(3)} SOL`;
}

export function percent(n: number | null | undefined, signed = true): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const v = Math.abs(n) >= 10 ? Math.round(n).toString() : n.toFixed(1);
  return `${signed && n > 0 ? "+" : ""}${v}%`;
}

export function count(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  return Math.round(n).toLocaleString("en-US");
}

export function shortAddress(a: string): string {
  return a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h >= 48) return `${Math.floor(h / 24)} days ago`;
  return `${h}h ${m % 60}m ago`;
}

export function tone(n: number | null | undefined): "up" | "down" | "flat" {
  if (n === null || n === undefined || Math.abs(n) < 0.5) return "flat";
  return n > 0 ? "up" : "down";
}

/** Token pictures come from metadata the token's creator sets, so only CoinGecko's own image hosts are shown. */
const IMAGE_HOSTS = new Set(["coin-images.coingecko.com", "assets.coingecko.com", "assets.geckoterminal.com"]);
export function safeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && IMAGE_HOSTS.has(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}
