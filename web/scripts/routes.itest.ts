// Checks the link and decision routes against a running app on a local validator.
// Needs BIDE_BASE_URL (e.g. http://localhost:3000) and the same env as localnet.itest.ts.
// The app must run with BIDE_DATA_DIR=$BIDE_DATA_DIR so this test can write its snapshot.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, sendAndConfirmTransaction, Transaction, TransactionInstruction } from "@solana/web3.js";
import { beforeAll, describe, expect, it } from "vitest";
import { rpcUrl, usdcMint } from "@/lib/solana/config";
import { associatedTokenAddress, cancelIx, createAtaIdempotentIx, createBideIx, TOKEN_PROGRAM_ID } from "@/lib/solana/program";
import { linkMemoIx } from "@/lib/solana/verify";

const base = process.env.BIDE_BASE_URL!;
const conn = new Connection(rpcUrl(), "confirmed");
const authority = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.LOCALNET_MINT_AUTHORITY!, "utf8"))));
const user = Keypair.generate();
const target = Keypair.generate().publicKey;
const send = (...ixs: TransactionInstruction[]) => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [user], { commitment: "confirmed" });

function writeSnapshot(mint: string, mock: boolean) {
  const id = randomUUID();
  const dir = path.resolve(process.env.BIDE_DATA_DIR!, "snapshots");
  mkdirSync(dir, { recursive: true });
  const market = { mint, name: "Test", symbol: "TEST", imageUrl: null, priceUsd: 1, liquidityUsd: 1000, volume24hUsd: 1, fdvUsd: null, marketCapUsd: null, topPool: null };
  const safety = { mintAuthority: "no", freezeAuthority: "no", gtScore: null, holderCount: null, top10Percent: null };
  writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, mint, takenAt: new Date().toISOString(), market, safety, topHolders: { missing: true, reason: "test" }, mock }));
  return id;
}

const post = (url: string, body: unknown) => fetch(`${base}${url}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  for (const k of [user.publicKey, authority.publicKey]) await conn.confirmTransaction(await conn.requestAirdrop(k, 2 * LAMPORTS_PER_SOL), "confirmed");
  const data = Buffer.alloc(9);
  data[0] = 7;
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

describe("link and decision routes", () => {
  it("links a real bide, refuses the wrong token, and records a cancel", async () => {
    const id = writeSnapshot(target.toBase58(), false);
    const wrongId = writeSnapshot(Keypair.generate().publicKey.toBase58(), false);
    const mockId = writeSnapshot(target.toBase58(), true);
    const { ix, bide } = createBideIx({ owner: user.publicKey, bideId: 42n, amount: 3_000_000n, wait: 6 * 3600, strict: false, targetMint: target });
    const sig = await send(ix, linkMemoIx(id));

    // Someone else's snapshot for the same token can't claim this bide: the memo names the owner's snapshot.
    const attackerId = writeSnapshot(target.toBase58(), false);
    const stolen = await post(`/api/snapshot/${attackerId}/link`, { bide: bide.toBase58(), signature: sig });
    expect(stolen.status).toBe(400);
    expect((await stolen.json()).error).toMatch(/different snapshot/);
    // A real transaction that didn't create this bide doesn't count either.
    const { ix: ix2, bide: bide2 } = createBideIx({ owner: user.publicKey, bideId: 43n, amount: 1_000_000n, wait: 3600, strict: false, targetMint: target });
    const sig2 = await send(ix2, linkMemoIx(attackerId));
    expect((await post(`/api/snapshot/${id}/link`, { bide: bide.toBase58(), signature: sig2 })).status).toBe(400);
    await send(cancelIx(user.publicKey, bide2));

    expect((await post(`/api/snapshot/${mockId}/link`, { bide: bide.toBase58(), signature: sig })).status).toBe(400);
    expect((await post(`/api/snapshot/${wrongId}/link`, { bide: bide.toBase58(), signature: sig })).status).toBe(400);
    const fake = Keypair.generate().publicKey.toBase58();
    expect((await post(`/api/snapshot/${id}/link`, { bide: fake, signature: sig })).status).toBe(404);

    const linked = await post(`/api/snapshot/${id}/link`, { bide: bide.toBase58(), signature: sig });
    expect(linked.status).toBe(201);
    const snap = await linked.json();
    expect(snap.vault).toMatchObject({ bide: bide.toBase58(), owner: user.publicKey.toBase58(), amountUsdc: 3, strict: false });
    expect(await (await fetch(`${base}/api/link/${bide.toBase58()}`)).json()).toEqual({ snapshotId: id });

    // A decision that doesn't match the chain is refused: the bide is still open.
    expect((await post(`/api/snapshot/${id}/decision`, { kind: "cancel", signatures: [sig] })).status).toBe(400);

    const cancelSig = await send(cancelIx(user.publicKey, bide));
    // The browser can't relabel a cancel as a Buy now.
    expect((await post(`/api/snapshot/${id}/decision`, { kind: "buy", signatures: [cancelSig] })).status).toBe(400);
    // A cancel before the wait ends is recorded as a cancel, even if the browser says Walk away.
    const decided = await post(`/api/snapshot/${id}/decision`, { kind: "walk", signatures: [cancelSig] });
    expect(decided.status).toBe(201);
    const after = await decided.json();
    expect(after.decisions).toHaveLength(1);
    expect(after.decisions[0]).toMatchObject({ kind: "cancel", signatures: [cancelSig] });
  });

  it("refuses Buy now quotes off mainnet", async () => {
    const r = await fetch(`${base}/api/jupiter/plan?bide=${target.toBase58()}`);
    expect(r.status).toBe(400);
  });
});
