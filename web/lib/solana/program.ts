// A small hand-written client for the Bide vault program: PDAs, the four
// instructions and the account decoder. Written by hand (Anchor discriminators
// plus Borsh) so the app doesn't need Anchor's TypeScript client.
import { Buffer } from "buffer";
import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  type AccountInfo,
  type Connection,
} from "@solana/web3.js";
import { programId, usdcMint } from "./config";

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

/** sha256("global:<name>")[0..8] and sha256("account:Bide")[0..8]. Checked in program.test.ts. */
export const DISCRIMINATORS = {
  create_bide: [12, 254, 221, 157, 41, 251, 119, 89],
  cancel: [232, 219, 223, 41, 219, 236, 220, 190],
  extend: [228, 127, 0, 1, 227, 154, 54, 168],
  release: [253, 249, 15, 206, 28, 127, 193, 241],
  Bide: [66, 29, 222, 90, 98, 249, 38, 126],
} as const;

export const USDC_DECIMALS = 6;
export const MAX_DEPOSIT_USDC = 25;
export const MAX_EXTENDS = 3;

export type WaitChoice = "1h" | "6h" | "24h";
export const WAITS: Record<WaitChoice, { index: number; seconds: number; label: string }> = {
  "1h": { index: 0, seconds: 3600, label: "1 hour" },
  "6h": { index: 1, seconds: 6 * 3600, label: "6 hours" },
  "24h": { index: 2, seconds: 24 * 3600, label: "24 hours" },
};

/** Program errors 6000 to 6008, in the program's order, in plain words. */
export const PROGRAM_ERRORS = [
  "The amount must be more than zero.",
  "The amount is over the 25 USDC cap for this build.",
  "The token to buy can't be USDC.",
  "Deposits must be USDC.",
  "Only the wallet that started this bide can do that.",
  "The wait hasn't ended yet.",
  "Strict mode is on, so cancel unlocks when the wait ends.",
  "This bide has already been extended 3 times.",
  "Time overflow.",
];

export interface BideAccount {
  address: string;
  owner: string;
  targetMint: string;
  bideId: bigint;
  amount: bigint; // USDC base units
  createdAt: number; // unix seconds
  unlockAt: number;
  status: "active" | "extended";
  strict: boolean;
  extendCount: number;
}

export const BIDE_ACCOUNT_SIZE = 8 + 32 + 32 + 8 + 8 + 8 + 8 + 1 + 1 + 1 + 1 + 1;

const u64le = (v: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, v, true);
  return b;
};

const concat = (...parts: ArrayLike<number>[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

const enc = new TextEncoder();

export function bidePda(owner: PublicKey, bideId: bigint): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("bide"), owner.toBytes(), u64le(bideId)], programId())[0];
}

export function vaultPda(bide: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([enc.encode("vault"), bide.toBytes()], programId())[0];
}

export function associatedTokenAddress(owner: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}

/** Creates the owner's USDC account if it's missing; does nothing if it exists. */
export function createAtaIdempotentIx(payer: PublicKey, owner: PublicKey, mint: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: associatedTokenAddress(owner, mint), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

/** A new bide id per bide. Milliseconds are unique enough for one wallet. */
export const newBideId = () => BigInt(Date.now());

export function usdcToBaseUnits(usdc: string | number): bigint {
  const s = String(usdc).trim();
  if (!/^\d+(\.\d{0,6})?$/.test(s)) throw new Error("Enter an amount like 10 or 2.50.");
  const [whole, frac = ""] = s.split(".");
  return BigInt(whole) * 1_000_000n + BigInt((frac + "000000").slice(0, 6));
}

export const baseUnitsToUsdc = (v: bigint) => Number(v) / 10 ** USDC_DECIMALS;

export function createBideIx(args: {
  owner: PublicKey;
  bideId: bigint;
  amount: bigint;
  wait: WaitChoice;
  strict: boolean;
  targetMint: PublicKey;
}): { ix: TransactionInstruction; bide: PublicKey } {
  const mint = usdcMint();
  const bide = bidePda(args.owner, args.bideId);
  const data = concat(
    DISCRIMINATORS.create_bide,
    u64le(args.bideId),
    u64le(args.amount),
    [WAITS[args.wait].index],
    [args.strict ? 1 : 0],
    args.targetMint.toBytes(),
  );
  const ix = new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: associatedTokenAddress(args.owner, mint), isSigner: false, isWritable: true },
      { pubkey: bide, isSigner: false, isWritable: true },
      { pubkey: vaultPda(bide), isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(data),
  });
  return { ix, bide };
}

function settleIx(kind: "cancel" | "release", owner: PublicKey, bide: PublicKey): TransactionInstruction {
  const mint = usdcMint();
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: owner, isSigner: true, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: associatedTokenAddress(owner, mint), isSigner: false, isWritable: true },
      { pubkey: bide, isSigner: false, isWritable: true },
      { pubkey: vaultPda(bide), isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(DISCRIMINATORS[kind]),
  });
}

export const cancelIx = (owner: PublicKey, bide: PublicKey) => settleIx("cancel", owner, bide);
export const releaseIx = (owner: PublicKey, bide: PublicKey) => settleIx("release", owner, bide);

export function extendIx(owner: PublicKey, bide: PublicKey, wait: WaitChoice): TransactionInstruction {
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: owner, isSigner: true, isWritable: false },
      { pubkey: bide, isSigner: false, isWritable: true },
    ],
    data: Buffer.from(concat(DISCRIMINATORS.extend, [WAITS[wait].index])),
  });
}

export function decodeBide(address: PublicKey | string, data: Uint8Array): BideAccount | null {
  if (data.length < BIDE_ACCOUNT_SIZE) return null;
  for (let i = 0; i < 8; i++) if (data[i] !== DISCRIMINATORS.Bide[i]) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 8;
  const key = () => {
    const k = new PublicKey(data.subarray(o, o + 32)).toBase58();
    o += 32;
    return k;
  };
  const owner = key();
  const targetMint = key();
  const bideId = view.getBigUint64(o, true);
  const amount = view.getBigUint64(o + 8, true);
  const createdAt = Number(view.getBigInt64(o + 16, true));
  const unlockAt = Number(view.getBigInt64(o + 24, true));
  o += 32;
  return {
    address: typeof address === "string" ? address : address.toBase58(),
    owner,
    targetMint,
    bideId,
    amount,
    createdAt,
    unlockAt,
    status: data[o] === 1 ? "extended" : "active",
    strict: data[o + 1] === 1,
    extendCount: data[o + 2],
  };
}

/** The bide's current on-chain state, or null once it's been settled (closed). */
export async function fetchBide(connection: Connection, bide: PublicKey): Promise<BideAccount | null> {
  const info: AccountInfo<Buffer> | null = await connection.getAccountInfo(bide, "confirmed");
  if (!info || !info.owner.equals(programId())) return null;
  return decodeBide(bide, info.data);
}

/** Every open bide for a wallet. */
export async function fetchBidesForOwner(connection: Connection, owner: PublicKey): Promise<BideAccount[]> {
  const accounts = await connection.getProgramAccounts(programId(), {
    commitment: "confirmed",
    filters: [{ dataSize: BIDE_ACCOUNT_SIZE }, { memcmp: { offset: 8, bytes: owner.toBase58() } }],
  });
  return accounts
    .map((a) => decodeBide(a.pubkey, a.account.data))
    .filter((b): b is BideAccount => b !== null)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Turns a wallet or RPC error into one plain sentence. */
export function explainError(e: unknown): string {
  const text = e instanceof Error ? `${e.message} ${(e as { logs?: string[] }).logs?.join(" ") ?? ""}` : String(e);
  if (/user rejected|rejected the request|declined/i.test(text)) return "You declined it in your wallet, so nothing changed.";
  const custom = text.match(/custom program error: 0x([0-9a-f]+)/i) ?? text.match(/"Custom":\s*(\d+)/);
  if (custom) {
    const code = custom[0].includes("0x") ? parseInt(custom[1], 16) : Number(custom[1]);
    if (code >= 6000 && code < 6000 + PROGRAM_ERRORS.length) return PROGRAM_ERRORS[code - 6000];
    if (code === 1) return "Your wallet doesn't have enough USDC (or SOL for fees) for that.";
  }
  if (/insufficient (funds|lamports)|Attempt to debit an account but found no record of a prior credit/i.test(text))
    return "Your wallet needs a little SOL to pay the network fee.";
  if (/blockhash not found|block height exceeded|expired/i.test(text)) return "The transaction took too long and expired. Nothing changed, so you can try again.";
  return text.length > 220 ? `${text.slice(0, 220)}…` : text || "Something went wrong.";
}
