// Checks that a transaction really is what the browser says it is, before the
// server records it: who signed it, and which Bide instruction ran on which bide.
// Pure functions, so the rules are unit-tested without a chain.
import { Buffer } from "buffer";
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { DISCRIMINATORS, WAITS } from "./program";
import type { DecisionKind } from "../types";

/** SPL Memo v2, on every Solana cluster and in solana-test-validator. */
export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export type BideIxKind = "create_bide" | "cancel" | "release" | "extend";

export interface TxIx {
  program: string;
  accounts: string[];
  data: Uint8Array;
}

/** What the server read from the chain about one transaction. */
export interface TxFacts {
  ok: boolean;
  blockTime: number | null;
  signers: string[];
  instructions: TxIx[];
}

/** The memo that ties a new bide to the snapshot taken just before it. */
export const linkMemo = (snapshotId: string) => `bide:${snapshotId}`;

/** Goes in the same transaction as create_bide, signed by the owner. */
export function linkMemoIx(snapshotId: string): TransactionInstruction {
  return new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(linkMemo(snapshotId), "utf8") });
}

export function bideIxKind(data: Uint8Array): BideIxKind | null {
  if (data.length < 8) return null;
  for (const kind of ["create_bide", "cancel", "release", "extend"] as const) {
    const d = DISCRIMINATORS[kind];
    if (d.every((b, i) => data[i] === b)) return kind;
  }
  return null;
}

/** Bide instructions in the transaction that act on `bide` for `owner` (owner is always the first account). */
function bideIxs(tx: TxFacts, programId: string, owner: string, bide: string): { kind: BideIxKind; ix: TxIx }[] {
  const out: { kind: BideIxKind; ix: TxIx }[] = [];
  for (const ix of tx.instructions) {
    if (ix.program !== programId) continue;
    const kind = bideIxKind(ix.data);
    if (!kind || ix.accounts[0] !== owner) continue;
    const bideAt = kind === "extend" ? 1 : 3;
    if (ix.accounts[bideAt] === bide) out.push({ kind, ix });
  }
  return out;
}

/**
 * Link check: the owner signed a successful transaction that created this
 * bide and carried the memo naming this snapshot. Returns an error message,
 * or null when it's fine.
 */
export function checkCreate(tx: TxFacts, programId: string, owner: string, bide: string, snapshotId: string): string | null {
  if (!tx.ok) return "That transaction failed on chain.";
  if (!tx.signers.includes(owner)) return "That transaction wasn't signed by the bide's owner.";
  if (!bideIxs(tx, programId, owner, bide).some((x) => x.kind === "create_bide")) return "That transaction didn't create this bide.";
  const memo = linkMemo(snapshotId);
  const hasMemo = tx.instructions.some((ix) => ix.program === MEMO_PROGRAM_ID.toBase58() && Buffer.from(ix.data).toString("utf8") === memo);
  if (!hasMemo) return "That bide was made for a different snapshot.";
  return null;
}

const WAIT_SECONDS = Object.values(WAITS).sort((a, b) => a.index - b.index).map((w) => w.seconds);

export type SettleResult =
  | { ok: true; kind: DecisionKind; unlockAt?: number }
  | { ok: false; error: string };

/**
 * Decision check: the owner signed a successful transaction that ran cancel,
 * release or extend on this bide. The server works out the decision from the
 * instruction; the browser's word only has to agree with it.
 *  - cancel before the wait ends is "cancel", after it is "walk"
 *  - release is "buy" (the swap is checked separately)
 *  - extend is "extend", and its new unlock time is worked out from the chain
 */
export function checkSettle(tx: TxFacts, programId: string, owner: string, bide: string, claimed: DecisionKind, unlockAt: number): SettleResult {
  if (!tx.ok) return { ok: false, error: "That transaction failed on chain." };
  if (!tx.signers.includes(owner)) return { ok: false, error: "That transaction wasn't signed by the bide's owner." };
  const found = bideIxs(tx, programId, owner, bide).filter((x) => x.kind !== "create_bide");
  if (found.length !== 1) return { ok: false, error: "That transaction didn't settle this bide." };
  const { kind, ix } = found[0];
  const at = tx.blockTime ?? Math.floor(Date.now() / 1000);

  if (kind === "cancel") {
    if (claimed !== "cancel" && claimed !== "walk") return { ok: false, error: "That transaction was a cancel, not that decision." };
    return { ok: true, kind: at >= unlockAt ? "walk" : "cancel" };
  }
  if (kind === "release") {
    if (claimed !== "buy") return { ok: false, error: "That transaction was a Buy now, not that decision." };
    return { ok: true, kind: "buy" };
  }
  if (claimed !== "extend") return { ok: false, error: "That transaction was a Bide again, not that decision." };
  const seconds = WAIT_SECONDS[ix.data[8]];
  if (seconds === undefined) return { ok: false, error: "That Bide again had an unknown wait." };
  return { ok: true, kind: "extend", unlockAt: at + seconds };
}
