// End-to-end check of the app's own program client against a local validator
// running the compiled bide.so and a test USDC mint at the mainnet USDC address.
//   solana-test-validator --reset --bpf-program <PROGRAM_ID> bide.so --account EPjF… usdc.json
//   (usdc.json: a mint account you control, at the mainnet USDC address; see README)
//   LOCALNET_MINT_AUTHORITY=mint-auth.json NEXT_PUBLIC_SOLANA_CLUSTER=localnet NEXT_PUBLIC_BIDE_PROGRAM_ID=<id> \
//     npx vitest run -c vitest.localnet.config.ts
import { readFileSync } from "node:fs";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  sendAndConfirmTransaction,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { beforeAll, describe, expect, it } from "vitest";
import { rpcUrl, usdcMint } from "@/lib/solana/config";
import {
  associatedTokenAddress,
  cancelIx,
  createAtaIdempotentIx,
  createBideIx,
  explainError,
  extendIx,
  fetchBide,
  fetchBidesForOwner,
  releaseIx,
  TOKEN_PROGRAM_ID,
} from "@/lib/solana/program";

const conn = new Connection(rpcUrl(), "confirmed");
const authority = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.LOCALNET_MINT_AUTHORITY!, "utf8"))));
const user = Keypair.generate();
const target = Keypair.generate().publicKey;

const send = (...ixs: TransactionInstruction[]) => sendAndConfirmTransaction(conn, new Transaction().add(...ixs), [user], { commitment: "confirmed" });
const usdcBalance = async () => Number((await conn.getTokenAccountBalance(associatedTokenAddress(user.publicKey, usdcMint()))).value.amount);

async function failsWith(p: Promise<unknown>, pattern: RegExp) {
  try {
    await p;
  } catch (e) {
    expect(explainError(e)).toMatch(pattern);
    return;
  }
  throw new Error("expected the transaction to fail");
}

beforeAll(async () => {
  for (const k of [user.publicKey, authority.publicKey]) {
    const sig = await conn.requestAirdrop(k, 2 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
  }
  // MintTo (instruction 7): 100 test USDC to the user.
  const ata = associatedTokenAddress(user.publicKey, usdcMint());
  const data = Buffer.alloc(9);
  data[0] = 7;
  data.writeBigUInt64LE(100_000_000n, 1);
  await sendAndConfirmTransaction(
    conn,
    new Transaction().add(
      createAtaIdempotentIx(authority.publicKey, user.publicKey, usdcMint()),
      new TransactionInstruction({
        programId: TOKEN_PROGRAM_ID,
        keys: [
          { pubkey: usdcMint(), isSigner: false, isWritable: true },
          { pubkey: ata, isSigner: false, isWritable: true },
          { pubkey: authority.publicKey, isSigner: true, isWritable: false },
        ],
        data,
      }),
    ),
    [authority],
    { commitment: "confirmed" },
  );
});

describe("bide program client on a local validator", () => {
  let open: PublicKey;
  let strictBide: PublicKey;

  it("creates a bide and reads it back", async () => {
    const { ix, bide } = createBideIx({ owner: user.publicKey, bideId: 1n, amount: 10_000_000n, wait: 3600, strict: false, targetMint: target });
    await send(ix);
    open = bide;
    const b = await fetchBide(conn, bide);
    expect(b).toMatchObject({ owner: user.publicKey.toBase58(), targetMint: target.toBase58(), amount: 10_000_000n, strict: false, extendCount: 0, status: "active" });
    expect(b!.unlockAt - b!.createdAt).toBe(3600);
    expect(await usdcBalance()).toBe(90_000_000);
  });

  it("refuses more than 25 USDC", async () => {
    const { ix } = createBideIx({ owner: user.publicKey, bideId: 2n, amount: 25_000_001n, wait: 3600, strict: false, targetMint: target });
    await failsWith(send(ix), /25 USDC cap/);
  });

  it("creates a strict bide and lists both for the wallet", async () => {
    const { ix, bide } = createBideIx({ owner: user.publicKey, bideId: 3n, amount: 5_000_000n, wait: 24 * 3600, strict: true, targetMint: target });
    await send(ix);
    strictBide = bide;
    const list = await fetchBidesForOwner(conn, user.publicKey);
    expect(list.map((b) => b.address).sort()).toEqual([open.toBase58(), strictBide.toBase58()].sort());
  });

  it("blocks release, Bide again and strict cancel before the wait ends", async () => {
    await failsWith(send(releaseIx(user.publicKey, open)), /wait hasn't ended/);
    await failsWith(send(extendIx(user.publicKey, open, 6 * 3600)), /wait hasn't ended/);
    await failsWith(send(cancelIx(user.publicKey, strictBide)), /Strict mode/);
  });

  it("cancels a normal bide and returns the USDC and rent", async () => {
    const before = await conn.getBalance(user.publicKey);
    await send(createAtaIdempotentIx(user.publicKey, user.publicKey, usdcMint()), cancelIx(user.publicKey, open));
    expect(await fetchBide(conn, open)).toBeNull();
    expect(await usdcBalance()).toBe(95_000_000);
    expect(await conn.getBalance(user.publicKey)).toBeGreaterThan(before); // rent back, minus the fee
    await failsWith(send(cancelIx(user.publicKey, open)), /.+/); // closed: can't settle twice
  });

  it("won't let another wallet cancel", async () => {
    const other = Keypair.generate();
    await conn.confirmTransaction(await conn.requestAirdrop(other.publicKey, LAMPORTS_PER_SOL), "confirmed");
    const mint = usdcMint();
    const ix = cancelIx(other.publicKey, strictBide);
    // Point the bide account at the strict bide but sign as someone else.
    ix.keys[2].pubkey = associatedTokenAddress(other.publicKey, mint);
    await expect(
      sendAndConfirmTransaction(conn, new Transaction().add(createAtaIdempotentIx(other.publicKey, other.publicKey, mint), ix), [other], { commitment: "confirmed" }),
    ).rejects.toThrow();
    expect(await fetchBide(conn, strictBide)).not.toBeNull();
  });
});
