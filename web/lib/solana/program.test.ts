import { createHash } from "node:crypto";
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  BIDE_ACCOUNT_SIZE,
  bidePda,
  cancelIx,
  createBideIx,
  decodeBide,
  DISCRIMINATORS,
  explainError,
  extendIx,
  releaseIx,
  usdcToBaseUnits,
  validWait,
  vaultPda,
  waitLabel,
} from "./program";
import { usdcMint } from "./config";

const disc = (s: string) => [...createHash("sha256").update(s).digest().subarray(0, 8)];

describe("bide program client", () => {
  it("uses Anchor's discriminators", () => {
    expect(DISCRIMINATORS.create_bide).toEqual(disc("global:create_bide"));
    expect(DISCRIMINATORS.cancel).toEqual(disc("global:cancel"));
    expect(DISCRIMINATORS.extend).toEqual(disc("global:extend"));
    expect(DISCRIMINATORS.release).toEqual(disc("global:release"));
    expect(DISCRIMINATORS.Bide).toEqual(disc("account:Bide"));
  });

  it("encodes create_bide args and accounts in the program's order", () => {
    const owner = Keypair.generate().publicKey;
    const target = Keypair.generate().publicKey;
    const { ix, bide } = createBideIx({ owner, bideId: 7n, amount: 2_500_000n, wait: 6 * 3600, strict: true, targetMint: target });
    expect(bide.equals(bidePda(owner, 7n))).toBe(true);
    const d = ix.data;
    expect([...d.subarray(0, 8)]).toEqual(DISCRIMINATORS.create_bide);
    expect(d.readBigUInt64LE(8)).toBe(7n);
    expect(d.readBigUInt64LE(16)).toBe(2_500_000n);
    expect(d.readUInt32LE(24)).toBe(6 * 3600); // wait in seconds
    expect(d[28]).toBe(1); // strict
    expect(new PublicKey(d.subarray(29, 61)).equals(target)).toBe(true);
    expect(d.length).toBe(61);
    expect(ix.keys.map((k) => [k.isSigner, k.isWritable])).toEqual([
      [true, true],
      [false, false],
      [false, true],
      [false, true],
      [false, true],
      [false, false],
      [false, false],
    ]);
    expect(ix.keys[1].pubkey.equals(usdcMint())).toBe(true);
    expect(ix.keys[4].pubkey.equals(vaultPda(bide))).toBe(true);
  });

  it("builds cancel, release and extend", () => {
    const owner = Keypair.generate().publicKey;
    const bide = bidePda(owner, 1n);
    expect([...cancelIx(owner, bide).data]).toEqual(DISCRIMINATORS.cancel);
    expect([...releaseIx(owner, bide).data]).toEqual(DISCRIMINATORS.release);
    const ext = extendIx(owner, bide, 24 * 3600);
    expect([...ext.data]).toEqual([...DISCRIMINATORS.extend, 0x80, 0x51, 0x01, 0x00]);
    expect(ext.keys).toHaveLength(2);
  });

  it("only builds waits from 30 minutes to 72 hours", () => {
    const owner = Keypair.generate().publicKey;
    const target = Keypair.generate().publicKey;
    const bide = bidePda(owner, 1n);
    expect(() => createBideIx({ owner, bideId: 1n, amount: 1n, wait: 29 * 60, strict: false, targetMint: target })).toThrow(/30 minutes and 72 hours/);
    expect(() => createBideIx({ owner, bideId: 1n, amount: 1n, wait: 30 * 60, strict: false, targetMint: target })).not.toThrow();
    expect(() => createBideIx({ owner, bideId: 1n, amount: 1n, wait: 72 * 3600, strict: false, targetMint: target })).not.toThrow();
    expect(() => extendIx(owner, bide, 73 * 3600)).toThrow(/30 minutes and 72 hours/);
    expect(waitLabel(5400)).toBe("90 minutes");
    expect(waitLabel(48 * 3600)).toBe("48 hours");
    expect(validWait(1800.5)).toBe(false);
  });

  it("decodes a bide account", () => {
    const owner = Keypair.generate().publicKey;
    const target = Keypair.generate().publicKey;
    const buf = Buffer.alloc(BIDE_ACCOUNT_SIZE);
    Buffer.from(DISCRIMINATORS.Bide).copy(buf, 0);
    owner.toBuffer().copy(buf, 8);
    target.toBuffer().copy(buf, 40);
    buf.writeBigUInt64LE(9n, 72);
    buf.writeBigUInt64LE(25_000_000n, 80);
    buf.writeBigInt64LE(1_700_000_000n, 88);
    buf.writeBigInt64LE(1_700_003_600n, 96);
    buf[104] = 1; // Extended
    buf[105] = 1; // strict
    buf[106] = 2; // extend_count
    const b = decodeBide(bidePda(owner, 9n), buf)!;
    expect(b).toMatchObject({ owner: owner.toBase58(), targetMint: target.toBase58(), bideId: 9n, amount: 25_000_000n, createdAt: 1_700_000_000, unlockAt: 1_700_003_600, status: "extended", strict: true, extendCount: 2 });
    buf[0] = 0;
    expect(decodeBide(owner, buf)).toBeNull();
  });

  it("reads USDC amounts exactly", () => {
    expect(usdcToBaseUnits("10")).toBe(10_000_000n);
    expect(usdcToBaseUnits("2.5")).toBe(2_500_000n);
    expect(usdcToBaseUnits("0.000001")).toBe(1n);
    expect(() => usdcToBaseUnits("1.0000001")).toThrow();
    expect(() => usdcToBaseUnits("-1")).toThrow();
  });

  it("explains program errors in plain words", () => {
    expect(explainError(new Error("failed: custom program error: 0x1776"))).toMatch(/Strict mode/);
    expect(explainError(new Error("custom program error: 0x1771"))).toMatch(/25 USDC/);
    expect(explainError(new Error("User rejected the request."))).toMatch(/declined/);
  });
});
