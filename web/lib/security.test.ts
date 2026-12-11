// The checks added after the security audit (Dec 11): owner-signed alerts,
// transaction checks for links and decisions, rate limits and image hosts.
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { safeImageUrl } from "./format";
import { FileKv, setKvForTests } from "./kv";
import { rateLimit } from "./ratelimit";
import { DISCRIMINATORS } from "./solana/program";
import { bideIxKind, checkCreate, checkSettle, linkMemo, MEMO_PROGRAM_ID, type TxFacts } from "./solana/verify";
import { saveLink } from "./store";
import { alertsMessage } from "./wallet-auth";
import { freshTime, verifyWalletSignature } from "./wallet-verify";

const PROGRAM = Keypair.generate().publicKey.toBase58();
const OWNER = Keypair.generate().publicKey.toBase58();
const OTHER = Keypair.generate().publicKey.toBase58();
const BIDE = Keypair.generate().publicKey.toBase58();
const SNAP = "0b7c1d0e-1111-4222-8333-444455556666";
const x = () => Keypair.generate().publicKey.toBase58();

const data = (d: readonly number[], ...rest: number[]) => Uint8Array.from([...d, ...rest]);
const settleAccounts = (owner: string, bide: string) => [owner, x(), x(), bide, x(), x()];
const memo = (text: string) => ({ program: MEMO_PROGRAM_ID.toBase58(), accounts: [], data: new TextEncoder().encode(text) });

function tx(over: Partial<TxFacts>): TxFacts {
  return { ok: true, blockTime: 1_000, signers: [OWNER], instructions: [], ...over };
}

describe("reading Bide instructions", () => {
  it("knows each instruction by its discriminator", () => {
    expect(bideIxKind(data(DISCRIMINATORS.cancel))).toBe("cancel");
    expect(bideIxKind(data(DISCRIMINATORS.release))).toBe("release");
    expect(bideIxKind(data(DISCRIMINATORS.extend, 1))).toBe("extend");
    expect(bideIxKind(data(DISCRIMINATORS.create_bide, 0, 0))).toBe("create_bide");
    expect(bideIxKind(Uint8Array.from([1, 2, 3]))).toBeNull();
  });
});

describe("linking a snapshot to a bide", () => {
  const create = { program: PROGRAM, accounts: [OWNER, x(), x(), BIDE, x(), x(), x()], data: data(DISCRIMINATORS.create_bide) };

  it("accepts the owner's create transaction with this snapshot's memo", () => {
    expect(checkCreate(tx({ instructions: [create, memo(linkMemo(SNAP))] }), PROGRAM, OWNER, BIDE, SNAP)).toBeNull();
  });
  it("refuses a create transaction made for another snapshot (front-running)", () => {
    expect(checkCreate(tx({ instructions: [create, memo(linkMemo("another"))] }), PROGRAM, OWNER, BIDE, SNAP)).toMatch(/different snapshot/);
    expect(checkCreate(tx({ instructions: [create] }), PROGRAM, OWNER, BIDE, SNAP)).toMatch(/different snapshot/);
  });
  it("refuses a transaction the owner didn't sign, a failed one, or one that didn't create this bide", () => {
    expect(checkCreate(tx({ signers: [OTHER], instructions: [create, memo(linkMemo(SNAP))] }), PROGRAM, OWNER, BIDE, SNAP)).toMatch(/signed/);
    expect(checkCreate(tx({ ok: false, instructions: [create, memo(linkMemo(SNAP))] }), PROGRAM, OWNER, BIDE, SNAP)).toMatch(/failed/);
    const elsewhere = { ...create, accounts: [OWNER, x(), x(), x(), x(), x(), x()] };
    expect(checkCreate(tx({ instructions: [elsewhere, memo(linkMemo(SNAP))] }), PROGRAM, OWNER, BIDE, SNAP)).toMatch(/didn't create/);
    const otherProgram = { ...create, program: x() };
    expect(checkCreate(tx({ instructions: [otherProgram, memo(linkMemo(SNAP))] }), PROGRAM, OWNER, BIDE, SNAP)).toMatch(/didn't create/);
  });
});

describe("recording a decision", () => {
  const cancel = { program: PROGRAM, accounts: settleAccounts(OWNER, BIDE), data: data(DISCRIMINATORS.cancel) };
  const release = { program: PROGRAM, accounts: settleAccounts(OWNER, BIDE), data: data(DISCRIMINATORS.release) };
  const extend = { program: PROGRAM, accounts: [OWNER, BIDE], data: data(DISCRIMINATORS.extend, 0x60, 0x54, 0, 0) }; // 6 hours

  it("works out cancel or walk away from the time, whatever the browser says", () => {
    expect(checkSettle(tx({ blockTime: 500, instructions: [cancel] }), PROGRAM, OWNER, BIDE, "walk", 1_000)).toEqual({ ok: true, kind: "cancel" });
    expect(checkSettle(tx({ blockTime: 1_000, instructions: [cancel] }), PROGRAM, OWNER, BIDE, "cancel", 1_000)).toEqual({ ok: true, kind: "walk" });
  });
  it("refuses a decision that doesn't match the instruction", () => {
    expect(checkSettle(tx({ instructions: [cancel] }), PROGRAM, OWNER, BIDE, "buy", 0)).toMatchObject({ ok: false });
    expect(checkSettle(tx({ instructions: [release] }), PROGRAM, OWNER, BIDE, "walk", 0)).toMatchObject({ ok: false });
    expect(checkSettle(tx({ instructions: [extend] }), PROGRAM, OWNER, BIDE, "cancel", 0)).toMatchObject({ ok: false });
  });
  it("refuses a transaction from someone else, or one that only mentions the bide", () => {
    expect(checkSettle(tx({ signers: [OTHER], instructions: [cancel] }), PROGRAM, OWNER, BIDE, "cancel", 0)).toMatchObject({ ok: false });
    const touch = { program: x(), accounts: [OTHER, BIDE], data: data(DISCRIMINATORS.cancel) };
    expect(checkSettle(tx({ signers: [OTHER], instructions: [touch] }), PROGRAM, OWNER, BIDE, "cancel", 0)).toMatchObject({ ok: false });
    const otherBide = { ...cancel, accounts: settleAccounts(OWNER, x()) };
    expect(checkSettle(tx({ instructions: [otherBide] }), PROGRAM, OWNER, BIDE, "cancel", 0)).toMatchObject({ ok: false });
    expect(checkSettle(tx({ ok: false, instructions: [cancel] }), PROGRAM, OWNER, BIDE, "cancel", 0)).toMatchObject({ ok: false });
  });
  it("accepts Buy now and Bide again, with the new unlock time from the chain", () => {
    expect(checkSettle(tx({ instructions: [release] }), PROGRAM, OWNER, BIDE, "buy", 0)).toEqual({ ok: true, kind: "buy" });
    expect(checkSettle(tx({ blockTime: 2_000, instructions: [extend] }), PROGRAM, OWNER, BIDE, "extend", 0)).toEqual({ ok: true, kind: "extend", unlockAt: 2_000 + 6 * 3600 });
  });
});

describe("owner-signed alerts", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const owner = bs58.encode(Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url"));
  const endpoint = "https://push.example.com/abc";
  const at = 1_700_000_000;
  const signed = bs58.encode(sign(null, Buffer.from(alertsMessage(SNAP, endpoint, at)), privateKey));

  it("accepts the owner's signature over this snapshot, browser and time", () => {
    expect(verifyWalletSignature(owner, alertsMessage(SNAP, endpoint, at), signed)).toBe(true);
  });
  it("refuses another wallet, another browser or another time", () => {
    expect(verifyWalletSignature(OTHER, alertsMessage(SNAP, endpoint, at), signed)).toBe(false);
    expect(verifyWalletSignature(owner, alertsMessage(SNAP, "https://push.example.com/attacker", at), signed)).toBe(false);
    expect(verifyWalletSignature(owner, alertsMessage(SNAP, endpoint, at + 1), signed)).toBe(false);
    expect(verifyWalletSignature(owner, alertsMessage(SNAP, endpoint, at), "not-a-signature")).toBe(false);
  });
  it("only accepts a recent time", () => {
    expect(freshTime(at, at + 60)).toBe(true);
    expect(freshTime(at, at + 11 * 60)).toBe(false);
    expect(freshTime(at + 120, at)).toBe(false);
    expect(freshTime("1700000000", at)).toBe(false);
  });
});

describe("rate limits and links", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "bide-sec-"));
    setKvForTests(new FileKv(dir));
  });
  afterAll(() => {
    setKvForTests(null);
    rmSync(dir, { recursive: true, force: true });
  });

  it("lets a caller through up to the limit, then answers 429", async () => {
    const req = () => new Request("http://local/api/x", { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" } });
    for (let i = 0; i < 3; i++) expect(await rateLimit(req(), "snapshot", 3)).toBeNull();
    const r = await rateLimit(req(), "snapshot", 3);
    expect(r?.status).toBe(429);
    expect(r?.headers.get("retry-after")).toBeTruthy();
    // Another IP has its own count.
    expect(await rateLimit(new Request("http://local/api/x", { headers: { "x-real-ip": "198.51.100.7" } }), "snapshot", 3)).toBeNull();
  });

  it("keeps a bide's first link", async () => {
    const other = "0b7c1d0e-1111-4222-8333-777788889999";
    expect(await saveLink(BIDE, SNAP, OWNER)).toBe(true);
    expect(await saveLink(BIDE, SNAP, OWNER)).toBe(true);
    expect(await saveLink(BIDE, other, OTHER)).toBe(false);
  });
});

describe("token images", () => {
  it("shows only CoinGecko's own image hosts over https", () => {
    expect(safeImageUrl("https://coin-images.coingecko.com/coins/images/1/small/x.png")).toBe("https://coin-images.coingecko.com/coins/images/1/small/x.png");
    expect(safeImageUrl("https://assets.geckoterminal.com/abc.png")).toBeTruthy();
    expect(safeImageUrl("https://tracker.example.com/pixel.png")).toBeNull();
    expect(safeImageUrl("http://assets.geckoterminal.com/abc.png")).toBeNull();
    expect(safeImageUrl("javascript:alert(1)")).toBeNull();
    expect(safeImageUrl(null)).toBeNull();
  });
});
