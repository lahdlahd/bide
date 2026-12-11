import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compare } from "./compare";
import { decisionPoints } from "./decide";
import { FileKv, RedisKv, redisConfig, setKvForTests } from "./kv";
import { notifySnapshot, validSubscription } from "./push";
import { addPushSubscription, pushSubscriptions, removePushSubscription, saveLink, activeSnapshotIds, snapshotIdsForOwner, stopWatching } from "./store";
import type { Snapshot } from "./types";

const ID = "11111111-2222-3333-4444-555555555555";
const BIDE = "AyoVLEKdWNEkZvs7KPvxEmYQQpA39GpTMT3XF2xvttQW";
const OWNER = "5YjxftdoL62ZqK3DgdwNZizgDeGkY3WacQQxdtCJYZBY";
const sub = (n: number) => ({ endpoint: `https://push.example.com/${n}`, keys: { p256dh: "p", auth: "a" } });

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "bide-kv-"));
  setKvForTests(new FileKv(dir));
});
afterAll(() => {
  setKvForTests(null);
  rmSync(dir, { recursive: true, force: true });
});

describe("store on files", () => {
  it("keeps push subscriptions per bide, without duplicates", async () => {
    await addPushSubscription(ID, sub(1));
    await addPushSubscription(ID, sub(1));
    await addPushSubscription(ID, sub(2));
    expect((await pushSubscriptions(ID)).map((s) => s.endpoint)).toEqual([sub(1).endpoint, sub(2).endpoint]);
    await removePushSubscription(ID, sub(1).endpoint);
    expect(await pushSubscriptions(ID)).toHaveLength(1);
  });

  it("puts a linked bide on the watch list and under its owner", async () => {
    await saveLink(BIDE, ID, OWNER);
    expect(await activeSnapshotIds()).toEqual([ID]);
    expect(await snapshotIdsForOwner(OWNER)).toEqual([ID]);
    await stopWatching(ID);
    expect(await activeSnapshotIds()).toEqual([]);
  });

  it("refuses odd keys", async () => {
    await expect(new FileKv(dir).set("../x/y", "1")).rejects.toThrow();
  });
});

describe("Redis over REST", () => {
  it("sends commands with the token and a key prefix", async () => {
    const calls: unknown[] = [];
    const fake = (async (_url: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      expect((init.headers as Record<string, string>).authorization).toBe("Bearer t");
      return new Response(JSON.stringify({ result: calls.length === 2 ? "v" : ["a", "b"] }));
    }) as unknown as typeof fetch;
    const r = new RedisKv("https://db.example.com", "t", "bide:", fake);
    await r.set("snapshots/abc", "v");
    expect(await r.get("snapshots/abc")).toBe("v");
    expect(await r.smembers("watch/active")).toEqual(["a", "b"]);
    expect(calls).toEqual([["SET", "bide:snapshots/abc", "v"], ["GET", "bide:snapshots/abc"], ["SMEMBERS", "bide:watch/active"]]);
  });

  it("reads Upstash or Vercel's variable names", () => {
    expect(redisConfig({ KV_REST_API_URL: "https://x/", KV_REST_API_TOKEN: "t" } as unknown as NodeJS.ProcessEnv)).toEqual({ url: "https://x", token: "t" });
    expect(redisConfig({} as unknown as NodeJS.ProcessEnv)).toBeNull();
  });
});

describe("push", () => {
  it("accepts only https subscriptions with keys", () => {
    expect(validSubscription(sub(1))).toBe(true);
    expect(validSubscription({ ...sub(1), endpoint: "http://x" })).toBe(false);
    expect(validSubscription({ endpoint: "https://x" })).toBe(false);
  });

  it("forgets a browser that the push service says is gone", async () => {
    const id = "99999999-2222-3333-4444-555555555555";
    await addPushSubscription(id, sub(7));
    await addPushSubscription(id, sub(8));
    const sent: string[] = [];
    const n = await notifySnapshot(id, { title: "t", body: "b", url: "/" }, async (s) => {
      if (s.endpoint.endsWith("/7")) throw Object.assign(new Error("gone"), { statusCode: 410 });
      sent.push(s.endpoint);
    });
    expect(n).toBe(1);
    expect(sent).toEqual([sub(8).endpoint]);
    expect((await pushSubscriptions(id)).map((s) => s.endpoint)).toEqual([sub(8).endpoint]);
  });
});

describe("decision points", () => {
  const market = (priceUsd: number, liquidityUsd: number) => ({ mint: "m", name: "T", symbol: "T", imageUrl: null, priceUsd, liquidityUsd, volume24hUsd: 0, fdvUsd: null, marketCapUsd: null, topPool: null });
  const safety = { mintAuthority: "no" as const, freezeAuthority: "no" as const, gtScore: null, holderCount: 1000, top10Percent: 30 };
  const snap: Snapshot = { id: ID, mint: "m", takenAt: "2026-12-10T12:00:00Z", market: market(1, 100_000), safety, topHolders: [], mock: false };

  it("says what the USDC would be worth had they bought, and flags a liquidity drop", () => {
    const c = compare(snap, { market: market(0.8, 50_000), safety, holders: [], trades: [] });
    const pts = decisionPoints(c, 10, "BONK");
    expect(pts[0]).toEqual({ text: "BONK is down 20% since you wanted it. Had you bought then, your 10 USDC would be worth about $8.00 now.", tone: "bad" });
    expect(pts[1].text).toBe("Liquidity fell 50%. Selling later could cost more than it would have.");
  });

  it("stays calm when little moved", () => {
    const c = compare(snap, { market: market(1.004, 101_000), safety, holders: [], trades: [] });
    expect(decisionPoints(c, 5, "BONK").map((p) => p.text)).toEqual([
      "BONK's price is about where it was when you wanted it.",
      "None of the top 10 holders sold a big part of their tokens.",
    ]);
  });
});
