// End-to-end check of Day 4 against a running app on a local validator:
// push subscription route, the watcher endpoint, a real encrypted Web Push
// delivery to a stand-in push service, and the 24h-after price for history.
// Needs the same env as routes.itest.ts, plus:
//   CRON_SECRET (same as the app's), PUSH_TLS_CERT / PUSH_TLS_KEY (a localhost
//   certificate the app trusts through NODE_EXTRA_CA_CERTS), PUSH_PORT.
// The app must run with COINGECKO_MOCK=1 and VAPID keys set.
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:https";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, sendAndConfirmTransaction, Transaction, TransactionInstruction } from "@solana/web3.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rpcUrl, usdcMint } from "@/lib/solana/config";
import { associatedTokenAddress, cancelIx, createAtaIdempotentIx, createBideIx, TOKEN_PROGRAM_ID } from "@/lib/solana/program";
import { linkMemoIx } from "@/lib/solana/verify";
import { alertsMessage } from "@/lib/wallet-auth";
import { signMessage } from "./itest-sign";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ece = require("http_ece") as { decrypt: (b: Buffer, o: Record<string, unknown>) => Buffer };

const base = process.env.BIDE_BASE_URL!;
const dataDir = process.env.BIDE_DATA_DIR!;
const conn = new Connection(rpcUrl(), "confirmed");
const authority = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.LOCALNET_MINT_AUTHORITY!, "utf8"))));
const user = Keypair.generate();
const target = Keypair.generate().publicKey;
const send = (...ixs: TransactionInstruction[]) => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [user], { commitment: "confirmed" });
const post = (url: string, body: unknown) => fetch(`${base}${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const cron = (auth = true) => fetch(`${base}/api/cron/watch`, { headers: auth ? { authorization: `Bearer ${process.env.CRON_SECRET}` } : {} });

// A stand-in push service that keeps what it receives.
const received: { path: string; headers: Record<string, string | string[] | undefined>; body: Buffer }[] = [];
let server: Server;
const port = Number(process.env.PUSH_PORT || 8443);

// The "browser": its own key pair and auth secret, so we can decrypt what arrives.
const ecdh = createECDH("prime256v1");
const browserPublic = ecdh.generateKeys();
const authSecret = randomBytes(16);
const b64u = (b: Buffer) => b.toString("base64url");
const subscription = { endpoint: `https://localhost:${port}/push/${randomUUID()}`, keys: { p256dh: b64u(browserPublic), auth: b64u(authSecret) } };

function decrypt(body: Buffer) {
  return JSON.parse(ece.decrypt(body, { version: "aes128gcm", privateKey: ecdh, authSecret: b64u(authSecret) }).toString("utf8"));
}

function snapFile(id: string) {
  return path.resolve(dataDir, "snapshots", `${id}.json`);
}

async function writeSnapshot(mint: string) {
  // Make the snapshot look very different from now, so Bide's big-change rules fire.
  const now = (await (await fetch(`${base}/api/token/${mint}`)).json()).market;
  const id = randomUUID();
  mkdirSync(path.dirname(snapFile(id)), { recursive: true });
  const market = { ...now, symbol: "TEST", priceUsd: now.priceUsd * 2, liquidityUsd: now.liquidityUsd * 3 };
  const safety = { mintAuthority: "no", freezeAuthority: "no", gtScore: null, holderCount: null, top10Percent: null };
  writeFileSync(snapFile(id), JSON.stringify({ id, mint, takenAt: new Date().toISOString(), market, safety, topHolders: { missing: true, reason: "test" }, mock: false }));
  return id;
}

beforeAll(async () => {
  server = createServer({ cert: readFileSync(process.env.PUSH_TLS_CERT!), key: readFileSync(process.env.PUSH_TLS_KEY!) }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      received.push({ path: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(201).end();
    });
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));

  for (const k of [user.publicKey, authority.publicKey]) await conn.confirmTransaction(await conn.requestAirdrop(k, 2 * LAMPORTS_PER_SOL), "confirmed");
  const data = Buffer.alloc(9);
  data[0] = 7; // MintTo
  data.writeBigUInt64LE(50_000_000n, 1);
  await sendAndConfirmTransaction(
    conn,
    new Transaction().add(
      createAtaIdempotentIx(authority.publicKey, user.publicKey, usdcMint()),
      new TransactionInstruction({
        programId: TOKEN_PROGRAM_ID,
        keys: [
          { pubkey: usdcMint(), isSigner: false, isWritable: true },
          { pubkey: associatedTokenAddress(user.publicKey, usdcMint()), isSigner: false, isWritable: true },
          { pubkey: authority.publicKey, isSigner: true, isWritable: false },
        ],
        data,
      }),
    ),
    [authority],
    { commitment: "confirmed" },
  );
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("watcher and Web Push", () => {
  let id: string;
  let bide: string;

  it("refuses the watcher endpoint without the secret", async () => {
    expect((await cron(false)).status).toBe(401);
  });

  it("subscribes a browser to a bide", async () => {
    id = await writeSnapshot(target.toBase58());
    const { ix, bide: b } = createBideIx({ owner: user.publicKey, bideId: 7n, amount: 2_000_000n, wait: 3600, strict: false, targetMint: target });
    const sig = await send(ix, linkMemoIx(id));
    bide = b.toBase58();
    expect((await post(`/api/snapshot/${id}/link`, { bide, signature: sig })).status).toBe(201);

    const at = Math.floor(Date.now() / 1000);
    const ownerSig = signMessage(user, alertsMessage(id, subscription.endpoint, at));
    expect((await post(`/api/snapshot/${id}/push`, { subscription: { ...subscription, endpoint: "http://insecure.example" }, signature: ownerSig, at })).status).toBe(400);
    // Nobody but the owner can add a browser to this bide's alerts.
    expect((await post(`/api/snapshot/${id}/push`, { subscription })).status).toBe(401);
    const stranger = signMessage(Keypair.generate(), alertsMessage(id, subscription.endpoint, at));
    expect((await post(`/api/snapshot/${id}/push`, { subscription, signature: stranger, at })).status).toBe(403);
    expect((await post(`/api/snapshot/${id}/push`, { subscription, signature: ownerSig, at: at - 3600 })).status).toBe(401);
    expect((await post(`/api/snapshot/${id}/push`, { subscription, signature: ownerSig, at })).status).toBe(201);
    const check = await (await fetch(`${base}/api/snapshot/${id}/push?endpoint=${encodeURIComponent(subscription.endpoint)}`)).json();
    expect(check).toEqual({ subscribed: true, pushReady: true });
  });

  it("sends each big change once, encrypted for the browser", async () => {
    const r = await (await cron()).json();
    const mine = r.reports.find((x: { id: string }) => x.id === id);
    expect(mine).toMatchObject({ state: "waiting", symbol: "TEST" });
    expect(mine.sent).toBeGreaterThanOrEqual(2); // price and liquidity

    const msgs = received.filter((x) => subscription.endpoint.endsWith(x.path));
    expect(msgs.length).toBe(mine.sent);
    expect(String(msgs[0].headers.authorization)).toMatch(/^vapid t=.+, k=.+/);
    expect(msgs[0].headers["content-encoding"]).toBe("aes128gcm");
    const bodies = msgs.map((m) => decrypt(m.body));
    expect(bodies.map((b) => b.title)).toEqual(bodies.map(() => "TEST: a big change while you wait"));
    expect(bodies.map((b) => b.body).join(" ")).toMatch(/Price is down 50%/);
    expect(bodies.map((b) => b.body).join(" ")).toMatch(/Liquidity is down 67%/);
    expect(bodies[0].url).toBe(`/app/bide/${id}`);

    const again = await (await cron()).json();
    expect(again.reports.find((x: { id: string }) => x.id === id).sent).toBe(0);
  });

  it("records the price 24 hours after the decision, then stops watching", async () => {
    const cancelSig = await send(cancelIx(user.publicKey, new (await import("@solana/web3.js")).PublicKey(bide)));
    expect((await post(`/api/snapshot/${id}/decision`, { kind: "cancel", signatures: [cancelSig] })).status).toBe(201);

    // Pretend it was a Walk away (a cancel is never scored) a day and an hour ago.
    const s = JSON.parse(readFileSync(snapFile(id), "utf8"));
    s.decisions[0].kind = "walk";
    s.decisions[0].at = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
    writeFileSync(snapFile(id), JSON.stringify(s));

    const r = await (await cron()).json();
    const mine = r.reports.find((x: { id: string }) => x.id === id);
    expect(mine.state).toBe("done");
    expect(mine.outcome.source).toBe("ohlcv");
    expect(mine.outcome.priceUsd).toBeGreaterThan(0);

    const saved = JSON.parse(readFileSync(snapFile(id), "utf8"));
    expect(saved.decisions[0].after24h).toEqual(mine.outcome);
    const next = await (await cron()).json();
    expect(next.reports.some((x: { id: string }) => x.id === id)).toBe(false);
  });

  it("lists the bide in the wallet's history", async () => {
    expect((await fetch(`${base}/api/history/not-a-wallet`)).status).toBe(400);
    const h = await (await fetch(`${base}/api/history/${user.publicKey.toBase58()}`)).json();
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]).toMatchObject({ id, symbol: "TEST", kind: "walk", status: "scored", amountUsdc: 2 });
    expect(h.totals).toMatchObject({ bides: 1, scored: 1, cancelled: 0 });
    const empty = await (await fetch(`${base}/api/history/${Keypair.generate().publicKey.toBase58()}`)).json();
    expect(empty.rows).toEqual([]);
  });
});
