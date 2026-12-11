"use client";
// Everything the bide page does with the vault on chain: read it, cancel, walk
// away, Bide again, and Buy now (release + Jupiter swap in one transaction, or
// two signatures when the route is too big).
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PublicKey } from "@solana/web3.js";
import { useCallback, useEffect, useState } from "react";
import { buildBuyNow, buildSwapOnly, lookupTables } from "@/lib/solana/buy";
import { usdcMint } from "@/lib/solana/config";
import type { SwapPlan } from "@/lib/solana/jupiter-types";
import { baseUnitsToUsdc, cancelIx, createAtaIdempotentIx, explainError, extendIx, fetchBide, releaseIx, type BideAccount } from "@/lib/solana/program";
import { sendAndConfirm, sendInstructions } from "@/lib/solana/send";
import { waitLabel } from "@/lib/solana/program";
import type { DecisionKind, Snapshot } from "@/lib/types";
import { useToast } from "./ui";
import { useWalletData } from "./WalletData";

const POLL_MS = 15_000;
const SLIPPAGE_BPS = 100;

export type Busy = null | "cancel" | "walk" | "extend" | "quote" | "buy" | "release" | "swap";

export function useBide(snap: Snapshot, onChange: (s: Snapshot) => void) {
  const vault = snap.vault!;
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const toast = useToast();
  const { refresh: refreshWallet } = useWalletData();
  const [bide, setBide] = useState<BideAccount | null | undefined>(undefined); // undefined while loading, null once closed
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<SwapPlan | null>(null);
  const [released, setReleased] = useState<string | null>(null); // release signature, if the swap still has to happen
  const [lastSig, setLastSig] = useState<string | null>(null);

  const bideKey = new PublicKey(vault.bide);
  const owner = wallet.publicKey;
  const isOwner = !!owner && owner.toBase58() === vault.owner;

  const refresh = useCallback(async () => {
    try {
      setBide(await fetchBide(connection, bideKey));
    } catch {
      // keep the last state; the next poll tries again
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, vault.bide]);

  useEffect(() => {
    refresh();
    const a = setInterval(() => !document.hidden && refresh(), POLL_MS);
    return () => clearInterval(a);
  }, [refresh]);

  async function record(kind: DecisionKind, signatures: string[]) {
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`/api/snapshot/${snap.id}/decision`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, signatures }),
      });
      if (r.ok) return onChange(await r.json());
      if (r.status !== 404) break;
      await new Promise((res) => setTimeout(res, 1500));
    }
    // The chain is the record that matters; history just won't show this one.
  }

  async function run(kind: Busy, fn: () => Promise<void>) {
    setError(null);
    if (!owner) return setVisible(true);
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(null);
      refresh();
      refreshWallet();
    }
  }

  const cancel = (kind: "cancel" | "walk") =>
    run(kind, async () => {
      const amount = bide ? baseUnitsToUsdc(bide.amount) : vault.amountUsdc;
      const sig = await sendInstructions(wallet, connection, owner!, [createAtaIdempotentIx(owner!, owner!, usdcMint()), cancelIx(owner!, bideKey)]);
      setBide(null);
      setLastSig(sig);
      toast(`${amount} USDC is back in your wallet`);
      await record(kind, [sig]);
    });

  const extend = (seconds: number) =>
    run("extend", async () => {
      const sig = await sendInstructions(wallet, connection, owner!, [extendIx(owner!, bideKey, seconds)]);
      toast(`Bide again: a new ${waitLabel(seconds)} wait has started`);
      await record("extend", [sig]);
    });

  async function fetchPlan(query: string): Promise<SwapPlan> {
    const r = await fetch(`/api/jupiter/plan?${query}&slippageBps=${SLIPPAGE_BPS}`);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Couldn't get a swap route.");
    return j as SwapPlan;
  }

  const quote = () => run("quote", async () => setPlan(await fetchPlan(`bide=${vault.bide}`)));

  async function swapAfterRelease(relSig: string, given?: SwapPlan, givenTables?: Awaited<ReturnType<typeof lookupTables>>) {
    const p = given ?? (await fetchPlan(`outputMint=${snap.mint}&amount=${Math.round(vault.amountUsdc * 1e6)}&taker=${vault.owner}`));
    const tables = givenTables ?? (await lookupTables(connection, p));
    const latest = await connection.getLatestBlockhash("confirmed");
    const tx = buildSwapOnly(owner!, p, tables, latest.blockhash);
    if (!tx) throw new Error("Jupiter's route is too big for a transaction right now. Your USDC is back in your wallet.");
    try {
      const sig = await sendAndConfirm(wallet, connection, tx, latest);
      setReleased(null);
      setPlan(null);
      setLastSig(sig);
      await record("buy", [relSig, sig]);
    } catch (e) {
      throw new Error(`Your USDC is back in your wallet, but the swap didn't go through: ${explainError(e)}`);
    }
  }

  const buy = () =>
    run("buy", async () => {
      if (!plan) return;
      const fresh = await fetchPlan(`bide=${vault.bide}`); // the quote above may be a minute old
      const tables = await lookupTables(connection, fresh);
      const latest = await connection.getLatestBlockhash("confirmed");
      const tx = buildBuyNow(owner!, bideKey, fresh, tables, latest.blockhash);
      if (tx) {
        const sig = await sendAndConfirm(wallet, connection, tx, latest);
        setBide(null);
        setPlan(null);
        setLastSig(sig);
        await record("buy", [sig]);
        return;
      }
      // Too big for one transaction: release first, then swap.
      toast("Your wallet will ask twice: first to release the USDC, then to swap it");
      const relSig = await sendInstructions(wallet, connection, owner!, [createAtaIdempotentIx(owner!, owner!, usdcMint()), releaseIx(owner!, bideKey)]);
      setBide(null);
      setReleased(relSig);
      await swapAfterRelease(relSig, fresh, tables);
    });

  const retrySwap = () => run("swap", () => swapAfterRelease(released!));

  return {
    vault,
    bide,
    busy,
    error,
    plan,
    released,
    lastSig,
    owner,
    isOwner,
    connect: () => setVisible(true),
    cancel,
    extend,
    quote,
    buy,
    retrySwap,
    clearPlan: () => setPlan(null),
  };
}

export type BideControls = ReturnType<typeof useBide>;
