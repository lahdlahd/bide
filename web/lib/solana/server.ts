// Server-side chain reads: checking that a bide really exists before it's
// linked to a snapshot, and reading what a Buy now transaction actually got.
import "server-only";
import { Connection, PublicKey, type TokenBalance } from "@solana/web3.js";
import { rpcUrl } from "./config";
import { fetchBide, type BideAccount } from "./program";

let conn: Connection | null = null;
export function serverConnection(): Connection {
  conn ??= new Connection(process.env.SOLANA_RPC_URL || rpcUrl(), "confirmed");
  return conn;
}

/** Reads a bide, retrying briefly because a just-confirmed account can lag on some RPCs. */
export async function readBide(address: string, tries = 4): Promise<BideAccount | null> {
  const key = new PublicKey(address);
  for (let i = 0; i < tries; i++) {
    const b = await fetchBide(serverConnection(), key);
    if (b) return b;
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

export interface TxCheck {
  ok: boolean;
  blockTime: number | null;
  accounts: string[];
  /** Change in `owner`'s balance of `mint` (UI units), when asked for. */
  tokenDelta: number | null;
  usdcDelta: number | null;
}

export async function checkTx(signature: string, owner: string, mint: string | null, usdc: string): Promise<TxCheck | null> {
  const tx = await serverConnection().getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  if (!tx) return null;
  const accounts = tx.transaction.message.staticAccountKeys.map((k) => k.toBase58());
  const delta = (m: string | null) => {
    if (!m) return null;
    const pick = (list: TokenBalance[] | null | undefined) =>
      (list ?? []).filter((b) => b.owner === owner && b.mint === m).reduce((n, b) => n + (b.uiTokenAmount.uiAmount ?? 0), 0);
    return pick(tx.meta?.postTokenBalances) - pick(tx.meta?.preTokenBalances);
  };
  return {
    ok: !!tx.meta && tx.meta.err === null,
    blockTime: tx.blockTime ?? null,
    accounts,
    tokenDelta: delta(mint),
    usdcDelta: delta(usdc),
  };
}
