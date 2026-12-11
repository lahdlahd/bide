"use client";
// "Bide on it": take the snapshot, then move USDC into the user's own vault.
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorNote } from "@/components/Bits";
import { cluster, usdcMint } from "@/lib/solana/config";
import {
  associatedTokenAddress,
  createBideIx,
  explainError,
  MAX_DEPOSIT_USDC,
  newBideId,
  usdcToBaseUnits,
  WAITS,
  type WaitChoice,
} from "@/lib/solana/program";
import { sendInstructions } from "@/lib/solana/send";
import { linkMemoIx } from "@/lib/solana/verify";

/** Rent for the bide and vault accounts (comes back when the bide closes) plus fees. */
const MIN_SOL = 0.005;

type Step = "idle" | "snapshot" | "wallet" | "link" | "done";

async function linkWithRetry(id: string, bide: string, signature: string) {
  let last = "Couldn't link the vault.";
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`/api/snapshot/${id}/link`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bide, signature }) });
    if (r.ok) return;
    last = ((await r.json().catch(() => ({}))) as { error?: string }).error ?? last;
    if (r.status !== 404 && r.status !== 502) break;
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error(last);
}

export default function LockForm({ mint, symbol, mock, hasPrice }: { mint: string; symbol: string; mock: boolean; hasPrice: boolean }) {
  const router = useRouter();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const [amount, setAmount] = useState("10");
  const [wait, setWait] = useState<WaitChoice>("1h");
  const [strict, setStrict] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; bide: string; signature: string } | null>(null);

  const busy = step !== "idle";

  async function snapshot(): Promise<string> {
    const r = await fetch("/api/snapshot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mint }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Couldn't take the snapshot.");
    return j.id as string;
  }

  async function watchOnly() {
    setError(null);
    setStep("snapshot");
    try {
      router.push(`/watch/${await snapshot()}`);
    } catch (e) {
      setError((e as Error).message);
      setStep("idle");
    }
  }

  async function lock() {
    setError(null);
    const owner = wallet.publicKey;
    if (!owner) return setVisible(true);
    let units: bigint;
    try {
      units = usdcToBaseUnits(amount);
    } catch (e) {
      return setError((e as Error).message);
    }
    if (units <= 0n) return setError("Enter an amount above zero.");
    if (units > BigInt(MAX_DEPOSIT_USDC) * 1_000_000n) return setError(`This build caps a bide at ${MAX_DEPOSIT_USDC} USDC.`);

    try {
      const [usdc, sol] = await Promise.all([
        connection.getTokenAccountBalance(associatedTokenAddress(owner, usdcMint())).then((b) => BigInt(b.value.amount)).catch(() => 0n),
        connection.getBalance(owner),
      ]);
      if (usdc < units) return setError(`This wallet has ${(Number(usdc) / 1e6).toFixed(2)} USDC, which is less than ${amount}.`);
      if (sol < MIN_SOL * LAMPORTS_PER_SOL) return setError(`This wallet needs about ${MIN_SOL} SOL for the vault's rent and fees. The rent comes back when the bide closes.`);
    } catch (e) {
      return setError(`Couldn't read your wallet's balance: ${explainError(e)}`);
    }

    let id = "";
    try {
      setStep("snapshot");
      id = await snapshot();
      setStep("wallet");
      const { ix, bide } = createBideIx({ owner, bideId: newBideId(), amount: units, wait, strict, targetMint: new PublicKey(mint) });
      // The memo names the snapshot, so the server can tell this bide belongs to it.
      const signature = await sendInstructions(wallet, connection, owner, [ix, linkMemoIx(id)]);
      setPending({ id, bide: bide.toBase58(), signature });
      setStep("link");
      await linkWithRetry(id, bide.toBase58(), signature);
      setStep("done");
      router.push(`/watch/${id}`);
    } catch (e) {
      setError(explainError(e));
      setStep("idle");
    }
  }

  async function retryLink() {
    if (!pending) return;
    setError(null);
    setStep("link");
    try {
      await linkWithRetry(pending.id, pending.bide, pending.signature);
      router.push(`/watch/${pending.id}`);
    } catch (e) {
      setError((e as Error).message);
      setStep("idle");
    }
  }

  const label: Record<Step, string> = {
    idle: wallet.publicKey ? `Lock ${amount || "0"} USDC and start the wait` : "Connect a wallet to lock USDC",
    snapshot: "Taking the snapshot…",
    wallet: "Approve it in your wallet…",
    link: "Saving your bide…",
    done: "Done",
  };

  return (
    <section className="card">
      <h2>Bide on it</h2>
      <p>
        Bide records this moment as your snapshot and moves the USDC into a vault that only your wallet can open. While you wait, it shows you
        everything that changes: price, liquidity, the biggest holders and large sells.
      </p>
      <p className="muted small">
        Bide is a speed bump, not a prison: you can still buy {symbol} somewhere else. It just gives you a pause and the facts.
      </p>

      {mock ? (
        <p className="banner">Locking real USDC is off while Bide shows sample data. You can still try the waiting screen.</p>
      ) : (
        <div className="lock-form">
          <label>
            Amount (USDC, up to {MAX_DEPOSIT_USDC})
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={busy} />
          </label>
          <fieldset disabled={busy}>
            <legend>Wait</legend>
            <div className="choices">
              {(Object.keys(WAITS) as WaitChoice[]).map((w) => (
                <button type="button" key={w} className={w === wait ? "choice on" : "choice"} onClick={() => setWait(w)}>
                  {WAITS[w].label}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="check">
            <input type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} disabled={busy} />
            <span>
              Strict mode: I can&apos;t cancel until the wait ends. <span className="muted">The program enforces it, not just the app.</span>
            </span>
          </label>
          {cluster() !== "mainnet" && <p className="muted small">Running on {cluster()}: this uses test USDC, and Buy now is off.</p>}
        </div>
      )}

      <ErrorNote message={error} />
      {pending && error && (
        <p className="small">
          Your USDC is in the vault. Only the link to this snapshot failed.{" "}
          <button className="link" onClick={retryLink}>
            Try linking again
          </button>
        </p>
      )}
      <div className="row wrap">
        {!mock && (
          <button onClick={lock} disabled={busy || !hasPrice}>
            {label[step]}
          </button>
        )}
        <button className={mock ? "" : "secondary"} onClick={watchOnly} disabled={busy || !hasPrice}>
          {mock ? "Take the snapshot and start watching" : "Just watch, no USDC"}
        </button>
      </div>
      {!mock && <p className="muted small">About 0.004 SOL is held as rent while the bide is open, and comes back when it closes.</p>}
    </section>
  );
}
