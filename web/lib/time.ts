// Times in the user's own clock, said in plain words. Every time Bide shows is
// given two ways where it can: "42 min left (ends 16:27)". Safe in the browser.

const pad = (n: number) => n.toString().padStart(2, "0");

/** "16:27" in the browser's time zone. */
export function clock(unix: number): string {
  const d = new Date(unix * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "12 Dec" */
export function shortDate(unix: number): string {
  return new Date(unix * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** "at 19:30 today", "tomorrow at 09:15", "on Sat 13 Dec at 09:15". */
export function endsPhrase(unix: number, nowMs = Date.now()): string {
  const d = new Date(unix * 1000);
  const days = Math.round((dayStart(d) - dayStart(new Date(nowMs))) / 86_400_000);
  if (days === 0) return `at ${clock(unix)} today`;
  if (days === 1) return `tomorrow at ${clock(unix)}`;
  if (days === -1) return `yesterday at ${clock(unix)}`;
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return `on ${day} at ${clock(unix)}`;
}

/** "16:27 today", "tomorrow 09:15", "Sat 13 Dec 09:15": for tables. */
export function whenShort(unix: number, nowMs = Date.now()): string {
  const d = new Date(unix * 1000);
  const days = Math.round((dayStart(d) - dayStart(new Date(nowMs))) / 86_400_000);
  if (days === 0) return `${clock(unix)} today`;
  if (days === 1) return `tomorrow ${clock(unix)}`;
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} ${clock(unix)}`;
}

/** "17:07 on 12 Dec" */
export function timeOnDate(unix: number): string {
  return `${clock(unix)} on ${shortDate(unix)}`;
}

/** Time left in words: "42 min", "1h 10m", "2d 3h", "50s". */
export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

/** The sand timer's centre: "42:13", "1:05:09". */
export function timerText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** "42 min left (ends 16:27)" */
export function leftAndEnds(unlockAt: number, now: number): string {
  return `${duration(unlockAt - now)} left (ends ${clock(unlockAt)})`;
}

export function ago(unix: number, now = Math.floor(Date.now() / 1000)): string {
  const s = Math.max(0, now - unix);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}
