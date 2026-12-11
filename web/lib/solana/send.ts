// Sending a transaction through the connected wallet and waiting for it.
import { Transaction, VersionedTransaction, type Connection, type PublicKey, type TransactionInstruction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";

export async function sendAndConfirm(
  wallet: WalletContextState,
  connection: Connection,
  tx: Transaction | VersionedTransaction,
  latest: { blockhash: string; lastValidBlockHeight: number },
): Promise<string> {
  if (!wallet.publicKey) throw new Error("Connect your wallet first.");
  const signature = await wallet.sendTransaction(tx, connection, { preflightCommitment: "confirmed", maxRetries: 3 });
  const res = await connection.confirmTransaction({ signature, ...latest }, "confirmed");
  if (res.value.err) throw new Error(`The transaction failed on chain: ${JSON.stringify(res.value.err)}`);
  return signature;
}

/** A plain (legacy) transaction for Bide's own instructions. */
export async function sendInstructions(wallet: WalletContextState, connection: Connection, payer: PublicKey, ixs: TransactionInstruction[]): Promise<string> {
  const latest = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: payer, ...latest }).add(...ixs);
  return sendAndConfirm(wallet, connection, tx, latest);
}
