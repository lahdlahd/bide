import { ComputeBudgetProgram, Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { buildBuyNow, buildSwapOnly, jupiterComputeLimit, lookupTables } from "./buy";
import type { JupInstruction, SwapPlan } from "./jupiter-types";
import { bidePda, DISCRIMINATORS } from "./program";
import { programId } from "./config";
import type { Connection } from "@solana/web3.js";

const key = () => Keypair.generate().publicKey.toBase58();
const owner = Keypair.generate().publicKey;
const bide = bidePda(owner, 1n);
const blockhash = Keypair.generate().publicKey.toBase58();

function ix(program: string, n: number, signer?: string, data = "AQID"): JupInstruction {
  const accounts = Array.from({ length: n }, () => ({ pubkey: key(), isSigner: false, isWritable: true }));
  if (signer) accounts.unshift({ pubkey: signer, isSigner: true, isWritable: true });
  return { programId: program, accounts, data };
}

function plan(swapAccounts: number, tableAccounts: boolean): SwapPlan {
  const swap = ix("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", swapAccounts, owner.toBase58(), Buffer.alloc(40, 7).toString("base64"));
  const limit = ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 });
  const price = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 });
  const asJup = (i: typeof limit): JupInstruction => ({ programId: i.programId.toBase58(), accounts: [], data: i.data.toString("base64") });
  const tableAddrs = swap.accounts.filter((a) => !a.isSigner).map((a) => a.pubkey);
  return {
    inAmount: "10000000",
    outAmount: "123456789",
    otherAmountThreshold: "122222222",
    priceImpactPct: "0.001",
    slippageBps: 100,
    route: ["Raydium"],
    computeBudgetInstructions: [asJup(limit), asJup(price)],
    setupInstructions: [ix("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", 4, owner.toBase58())],
    swapInstruction: swap,
    cleanupInstruction: null,
    otherInstructions: [],
    lookupTables: tableAccounts ? { [key()]: tableAddrs } : null,
    lookupTableAddresses: [],
    outputDecimals: 6,
  };
}

const noConnection = {} as Connection;

describe("Buy now transaction", () => {
  it("reads Jupiter's compute limit", () => {
    expect(jupiterComputeLimit(plan(5, false))).toBe(300_000);
  });

  it("puts release before the swap in one transaction, using lookup tables", async () => {
    const p = plan(40, true);
    const tables = await lookupTables(noConnection, p);
    const tx = buildBuyNow(owner, bide, p, tables, blockhash);
    expect(tx).toBeInstanceOf(VersionedTransaction);
    const msg = tx!.message;
    const keys = msg.getAccountKeys({ addressLookupTableAccounts: tables });
    const programs = msg.compiledInstructions.map((c) => keys.get(c.programIdIndex)!.toBase58());
    const releaseAt = msg.compiledInstructions.findIndex(
      (c) => keys.get(c.programIdIndex)!.equals(programId()) && Buffer.from(c.data).equals(Buffer.from(DISCRIMINATORS.release)),
    );
    const swapAt = programs.indexOf("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
    expect(releaseAt).toBeGreaterThan(0);
    expect(swapAt).toBeGreaterThan(releaseAt);
    // Compute limit is Jupiter's plus room for release, and appears once.
    const cb = msg.compiledInstructions.filter((c) => keys.get(c.programIdIndex)!.equals(ComputeBudgetProgram.programId));
    expect(cb).toHaveLength(2);
    const limit = cb.find((c) => c.data[0] === 2)!;
    expect(Buffer.from(limit.data).readUInt32LE(1)).toBe(360_000);
    expect(tx!.serialize().length).toBeLessThanOrEqual(1232);
  });

  it("returns null when it can't fit, so the app falls back to two steps", async () => {
    const p = plan(40, false); // no lookup tables: 40 accounts * 32 bytes is too big
    const tx = buildBuyNow(owner, bide, p, await lookupTables(noConnection, p), blockhash);
    expect(tx).toBeNull();
  });

  it("builds the swap on its own for the second step", async () => {
    const p = plan(40, true);
    const tx = buildSwapOnly(owner, p, await lookupTables(noConnection, p), blockhash);
    expect(tx).not.toBeNull();
    const keys = tx!.message.getAccountKeys({ addressLookupTableAccounts: await lookupTables(noConnection, p) });
    expect(tx!.message.compiledInstructions.some((c) => keys.get(c.programIdIndex)!.equals(programId()))).toBe(false);
  });

  it("keeps the payer as the wallet", async () => {
    const p = plan(10, true);
    const tx = buildBuyNow(owner, bide, p, await lookupTables(noConnection, p), blockhash)!;
    expect(tx.message.staticAccountKeys[0].equals(owner)).toBe(true);
    expect(new PublicKey(tx.message.recentBlockhash).toBase58()).toBe(blockhash);
  });
});
