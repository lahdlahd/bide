// A tiny key-value store with two backends:
//  - Redis over Upstash's REST API, when UPSTASH_REDIS_REST_URL/TOKEN (or Vercel's
//    KV_REST_API_URL/TOKEN) are set. This is the hosted database for the live app.
//  - JSON files under BIDE_DATA_DIR otherwise, for running on your own machine.
// Keys look like "snapshots/<id>"; sets are named the same way.
import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";

export interface Kv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
  sadd(set: string, member: string): Promise<void>;
  srem(set: string, member: string): Promise<void>;
  smembers(set: string): Promise<string[]>;
  /** Adds 1 to a counter that disappears after `ttlSeconds`; returns the new count. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  readonly kind: "redis" | "files";
}

const KEY = /^[a-z]+\/[A-Za-z0-9_-]{1,64}$/;
function checkKey(k: string) {
  if (!KEY.test(k)) throw new Error(`bad store key: ${k}`);
}

export function redisConfig(env: NodeJS.ProcessEnv = process.env): { url: string; token: string } | null {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

/** Redis through Upstash's REST API: one POST per command, no client library. */
export class RedisKv implements Kv {
  readonly kind = "redis" as const;
  constructor(
    private url: string,
    private token: string,
    private prefix = "bide:",
    private fetcher: typeof fetch = fetch,
  ) {}

  private async cmd(...args: string[]): Promise<unknown> {
    const r = await this.fetcher(this.url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    const j = (await r.json().catch(() => ({}))) as { result?: unknown; error?: string };
    if (!r.ok || j.error) throw new Error(`Database error: ${j.error || r.status}`);
    return j.result;
  }

  async get(key: string) {
    checkKey(key);
    const v = await this.cmd("GET", this.prefix + key);
    return typeof v === "string" ? v : null;
  }
  async set(key: string, value: string) {
    checkKey(key);
    await this.cmd("SET", this.prefix + key, value);
  }
  async del(key: string) {
    checkKey(key);
    await this.cmd("DEL", this.prefix + key);
  }
  async sadd(set: string, member: string) {
    checkKey(set);
    await this.cmd("SADD", this.prefix + set, member);
  }
  async srem(set: string, member: string) {
    checkKey(set);
    await this.cmd("SREM", this.prefix + set, member);
  }
  async smembers(set: string) {
    checkKey(set);
    const v = await this.cmd("SMEMBERS", this.prefix + set);
    return Array.isArray(v) ? v.map(String) : [];
  }
  async incr(key: string, ttlSeconds: number) {
    checkKey(key);
    const n = Number(await this.cmd("INCR", this.prefix + key));
    if (n === 1) await this.cmd("EXPIRE", this.prefix + key, String(ttlSeconds));
    return n;
  }
}

/** One JSON file per key under BIDE_DATA_DIR. Fine for one person on one machine. */
export class FileKv implements Kv {
  readonly kind = "files" as const;
  constructor(private root: string) {}

  private file(key: string) {
    checkKey(key);
    const [ns, name] = key.split("/");
    return path.join(/*turbopackIgnore: true*/ this.root, ns, `${name}.json`);
  }
  private setFile(set: string) {
    checkKey(set);
    const [ns, name] = set.split("/");
    return path.join(/*turbopackIgnore: true*/ this.root, "sets", ns, `${name}.json`);
  }

  async get(key: string) {
    try {
      return await fs.readFile(this.file(key), "utf8");
    } catch {
      return null;
    }
  }
  async set(key: string, value: string) {
    const f = this.file(key);
    await fs.mkdir(path.dirname(f), { recursive: true });
    const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, value, "utf8");
    await fs.rename(tmp, f);
  }
  async del(key: string) {
    await fs.rm(this.file(key), { force: true });
  }
  async smembers(set: string) {
    try {
      const v = JSON.parse(await fs.readFile(this.setFile(set), "utf8"));
      return Array.isArray(v) ? v.map(String) : [];
    } catch {
      return [];
    }
  }
  private async writeSet(set: string, members: string[]) {
    const f = this.setFile(set);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, JSON.stringify(members), "utf8");
  }
  async sadd(set: string, member: string) {
    const m = await this.smembers(set);
    if (!m.includes(member)) await this.writeSet(set, [...m, member]);
  }
  async srem(set: string, member: string) {
    const m = await this.smembers(set);
    if (m.includes(member)) await this.writeSet(set, m.filter((x) => x !== member));
  }
  // Counters only matter for rate limits, so on your own machine they live in memory.
  private counters = new Map<string, { n: number; until: number }>();
  async incr(key: string, ttlSeconds: number) {
    checkKey(key);
    const now = Date.now();
    const c = this.counters.get(key);
    const next = c && c.until > now ? { n: c.n + 1, until: c.until } : { n: 1, until: now + ttlSeconds * 1000 };
    this.counters.set(key, next);
    if (this.counters.size > 10_000) for (const [k, v] of this.counters) if (v.until <= now) this.counters.delete(k);
    return next.n;
  }
}

let cached: Kv | null = null;

export function kv(): Kv {
  if (cached) return cached;
  const redis = redisConfig();
  cached = redis ? new RedisKv(redis.url, redis.token) : new FileKv(path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.BIDE_DATA_DIR || ".data"));
  return cached;
}

/** For tests. */
export function setKvForTests(k: Kv | null) {
  cached = k;
}
