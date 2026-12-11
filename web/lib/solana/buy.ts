// Builds "Buy now": Bide's release first, then Jupiter's swap, in one
// versioned transaction that uses Jupiter's address lookup tables. If that is
// too big for Solana's 1232-byte limit, the caller falls back to two
// transactions: release, then the swap on its own.
import { Buffer } from "buffer";
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type Connection,
} from "@solana/web3.js";
import type { JupInstruction, SwapPlan } from "./jupiter-types";
import { createAtaIdempotentIx, releaseIx } from "./program";
import { usdcMint } from "./config";

const COMPUTE_BUDGET = ComputeBudgetProgram.programId.toBase58();
/** Extra compute for Bide's release (transfer plus closing two accounts). */
const RELEASE_COMPUTE = 60_000;
const DEFAULT_COMPUTE = 400_000;
const MAX_COMPUTE = 1_400_000;

export function toInstruction(i: JupInstruction): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(i.programId),
    keys: i.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(i.data, "base64"),
  });
}

/** Jupiter's compute unit limit, if it sent one (SetComputeUnitLimit is tag 2, then a u32). */
export function jupiterComputeLimit(plan: SwapPlan): number | null {
  for (const i of plan.computeBudgetInstructions) {
    const d = Buffer.from(i.data, "base64");
    if (i.programId === COMPUTE_BUDGET && d[0] === 2 && d.length >= 5) return d.readUInt32LE(1);
  }
  return null;
}

function computeBudget(plan: SwapPlan, extra: number): TransactionInstruction[] {
  const others = plan.computeBudgetInstructions.filter((i) => !(i.programId === COMPUTE_BUDGET && Buffer.from(i.data, "base64")[0] === 2));
  const limit = Math.min(MAX_COMPUTE, (jupiterComputeLimit(plan) ?? DEFAULT_COMPUTE) + extra);
  return [ComputeBudgetProgram.setComputeUnitLimit({ units: limit }), ...others.map(toInstruction)];
}

function swapInstructions(plan: SwapPlan): TransactionInstruction[] {
  return [
    ...plan.setupInstructions.map(toInstruction),
    toInstruction(plan.swapInstruction),
    ...(plan.cleanupInstruction ? [toInstruction(plan.cleanupInstruction)] : []),
    ...plan.otherInstructions.map(toInstruction),
  ];
}

export async function lookupTables(connection: Connection, plan: SwapPlan): Promise<AddressLookupTableAccount[]> {
  if (plan.lookupTables) {
    // v2 sends each table's addresses, so there's nothing to fetch.
    return Object.entries(plan.lookupTables).map(
      ([key, addresses]) =>
        new AddressLookupTableAccount({
          key: new PublicKey(key),
          state: {
            deactivationSlot: BigInt("18446744073709551615"),
            lastExtendedSlot: 0,
            lastExtendedSlotStartIndex: 0,
            authority: undefined,
            addresses: addresses.map((a) => new PublicKey(a)),
          },
        }),
    );
  }
  const tables = await Promise.all(plan.lookupTableAddresses.map((a) => connection.getAddressLookupTable(new PublicKey(a))));
  return tables.map((t) => t.value).filter((t): t is AddressLookupTableAccount => t !== null);
}

/** The transaction's size, or null if it doesn't fit in one Solana transaction. */
export function serializedSize(tx: VersionedTransaction): number | null {
  try {
    const n = tx.serialize().length;
    return n <= 1232 ? n : null;
  } catch {
    return null;
  }
}

function compile(payer: PublicKey, blockhash: string, ixs: TransactionInstruction[], tables: AddressLookupTableAccount[]): VersionedTransaction | null {
  try {
    const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(tables);
    const tx = new VersionedTransaction(msg);
    return serializedSize(tx) === null ? null : tx;
  } catch {
    return null; // too many accounts or too large
  }
}

/** One transaction: release, then the swap. Null if it can't fit. */
export function buildBuyNow(owner: PublicKey, bide: PublicKey, plan: SwapPlan, tables: AddressLookupTableAccount[], blockhash: string): VersionedTransaction | null {
  const ixs = [
    ...computeBudget(plan, RELEASE_COMPUTE),
    createAtaIdempotentIx(owner, owner, usdcMint()),
    releaseIx(owner, bide),
    ...swapInstructions(plan),
  ];
  return compile(owner, blockhash, ixs, tables);
}

/** Second half of the two-step fallback: the swap alone, after release has landed. */
export function buildSwapOnly(owner: PublicKey, plan: SwapPlan, tables: AddressLookupTableAccount[], blockhash: string): VersionedTransaction | null {
  return compile(owner, blockhash, [...computeBudget(plan, 0), ...swapInstructions(plan)], tables);
}
