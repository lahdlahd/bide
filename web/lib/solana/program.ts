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

/** The program takes any wait from 30 minutes to 72 hours, in seconds. */
export const MIN_WAIT_SECONDS = 30 * 60;
export const MAX_WAIT_SECONDS = 72 * 3600;
export const WAIT_PRESETS = [
  { seconds: 30 * 60, label: "30 min" },
  { seconds: 3600, label: "1 hour" },
  { seconds: 6 * 3600, label: "6 hours" },
  { seconds: 24 * 3600, label: "24 hours" },
] as const;
export const DEFAULT_WAIT_SECONDS = 3600;

export function validWait(seconds: number): boolean {
  return Number.isInteger(seconds) && seconds >= MIN_WAIT_SECONDS && seconds <= MAX_WAIT_SECONDS;
}

/** "1 hour", "90 minutes", "2 days 6 hours". */
export function waitLabel(seconds: number): string {
  const preset = WAIT_PRESETS.find((w) => w.seconds === seconds);
  if (preset) return preset.label === "30 min" ? "30 minutes" : preset.label;
  if (seconds % 3600 === 0) {
    const h = seconds / 3600;
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  const m = Math.round(seconds / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
}

/** Program errors 6000 to 6009, in the program's order, in plain words. */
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
  "Choose a wait between 30 minutes and 72 hours.",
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

const u32le = (v: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v, true);
  return b;
};

function checkWait(seconds: number): number {
  if (!validWait(seconds)) throw new Error("Choose a wait between 30 minutes and 72 hours.");
  return seconds;
}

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
  /** Wait in seconds, 30 minutes to 72 hours. */
  wait: number;
  strict: boolean;
  targetMint: PublicKey;
}): { ix: TransactionInstruction; bide: PublicKey } {
  const mint = usdcMint();
  const bide = bidePda(args.owner, args.bideId);
  const data = concat(
    DISCRIMINATORS.create_bide,
    u64le(args.bideId),
    u64le(args.amount),
    u32le(checkWait(args.wait)),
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

export function extendIx(owner: PublicKey, bide: PublicKey, wait: number): TransactionInstruction {
  return new TransactionInstruction({
    programId: programId(),
    keys: [
      { pubkey: owner, isSigner: true, isWritable: false },
      { pubkey: bide, isSigner: false, isWritable: true },
    ],
    data: Buffer.from(concat(DISCRIMINATORS.extend, u32le(checkWait(wait)))),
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
