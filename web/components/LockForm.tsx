"use client";
// "Bide on it": take the snapshot, then move USDC into the user's own vault.
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { Lock, Vault } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorNote } from "@/components/Bits";
import { usdcMint } from "@/lib/solana/config";
import { associatedTokenAddress, createBideIx, explainError, MAX_DEPOSIT_USDC, newBideId, usdcToBaseUnits } from "@/lib/solana/program";
import { sendInstructions } from "@/lib/solana/send";
import { linkMemoIx } from "@/lib/solana/verify";
import { Spinner, Tip } from "./ui";
import WaitPicker from "./WaitPicker";
import { useWalletData } from "./WalletData";

/** Rent for the bide and vault accounts (comes back when the bide closes) plus fees. */
const MIN_SOL = 0.005;
const AMOUNTS = [2, 5, 10, 25];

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

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function LockForm({ mint, mock, hasPrice }: { mint: string; mock: boolean; hasPrice: boolean }) {
  const router = useRouter();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const { refresh } = useWalletData();
  const [chip, setChip] = useState<number | "custom">(2);
  const [custom, setCustom] = useState("");
  const [wait, setWait] = useState<number | null>(3600);
  const [strict, setStrict] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; bide: string; signature: string } | null>(null);
  const [dropping, setDropping] = useState(false);

  const busy = step !== "idle";
  const amount = chip === "custom" ? custom.trim() : String(chip);
  const amountNum = Number(amount);
  const amountError =
    chip === "custom" && amount !== "" && (!Number.isFinite(amountNum) || amountNum <= 0)
      ? "Enter an amount above zero."
      : chip === "custom" && amountNum > MAX_DEPOSIT_USDC
        ? `This build caps a bide at ${MAX_DEPOSIT_USDC} USDC.`
        : null;
  const amountOk = amount !== "" && !amountError && amountNum > 0;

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
      router.push(`/app/bide/${await snapshot()}`);
    } catch (e) {
      setError((e as Error).message);
      setStep("idle");
    }
  }

  async function finish(id: string) {
    setStep("done");
    refresh();
    if (!reducedMotion()) {
      setDropping(true); // a coin drops into the vault, then the timer starts
      await new Promise((r) => setTimeout(r, 450));
    }
    router.push(`/app/bide/${id}`);
  }

  async function lock() {
    setError(null);
    const owner = wallet.publicKey;
    if (!owner) return setVisible(true);
    if (wait === null) return;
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

    try {
      setStep("snapshot");
      const id = await snapshot();
      setStep("wallet");
      const { ix, bide } = createBideIx({ owner, bideId: newBideId(), amount: units, wait, strict, targetMint: new PublicKey(mint) });
      // The memo names the snapshot, so the server can tell this bide belongs to it.
      const signature = await sendInstructions(wallet, connection, owner, [ix, linkMemoIx(id)]);
      setPending({ id, bide: bide.toBase58(), signature });
      setStep("link");
      await linkWithRetry(id, bide.toBase58(), signature);
      await finish(id);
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
      await finish(pending.id);
    } catch (e) {
      setError((e as Error).message);
      setStep("idle");
    }
  }

  const label: Record<Step, string> = {
    idle: wallet.publicKey ? `Lock ${amountOk ? amount : "0"} USDC and start the wait` : "Connect wallet to lock USDC",
    snapshot: "Taking the snapshot…",
    wallet: "Approve in your wallet…",
    link: "Saving your bide…",
    done: "Locked",
  };

  if (!hasPrice) {
    return (
      <section className="card lock-panel">
        <h2 className="section-title">Bide on it</h2>
        <p>We can&apos;t watch this token: there&apos;s no market data for it yet.</p>
      </section>
    );
  }

  return (
    <section className="card lock-panel" aria-label="Bide on it">
      <h2 className="section-title">Bide on it</h2>

      {mock ? (
        <p className="banner warn">Locking real USDC is off while Bide shows sample data. You can still try the waiting screen.</p>
      ) : (
        <>
          <div style={{ display: "grid", gap: 10 }}>
            <span className="field-label">Amount (USDC)</span>
            <div className="chips" role="group" aria-label="Amount">
              {AMOUNTS.map((a) => (
                <button type="button" key={a} className="chip" aria-pressed={chip === a} onClick={() => setChip(a)} disabled={busy}>
                  ${a}
                </button>
              ))}
              <button type="button" className="chip" aria-pressed={chip === "custom"} onClick={() => setChip("custom")} disabled={busy}>
                Custom
              </button>
            </div>
            {chip === "custom" && (
              <input inputMode="decimal" placeholder={`Up to ${MAX_DEPOSIT_USDC}`} value={custom} onChange={(e) => setCustom(e.target.value)} disabled={busy} aria-label="Amount in USDC" style={{ maxWidth: 180 }} />
            )}
            {amountError && <p className="inline-error">{amountError}</p>}
          </div>

          <div style={{ display: "grid", gap: 10 }}>
            <span className="field-label">Wait</span>
            <WaitPicker onChange={setWait} disabled={busy} idPrefix="lock-wait" />
          </div>

          <label className="check">
            <input type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} disabled={busy} />
            <span className="row" style={{ gap: 6 }}>
              <Lock size={15} strokeWidth={1.75} className="violet" /> <span className="paper">Strict mode</span>
              <Tip text="You can't cancel until the wait ends. The program enforces it, not just the app." label="What strict mode does" />
            </span>
          </label>
        </>
      )}

      <ErrorNote message={error} onRetry={pending ? undefined : step === "idle" && error ? lock : undefined} />
      {pending && error && (
        <p className="small">
          Your USDC is in the vault. Only the link to this snapshot failed.{" "}
          <button className="link-btn" onClick={retryLink}>
            Try linking again
          </button>
        </p>
      )}

      <div className="sticky-action" style={{ display: "grid", gap: 8 }}>
        {!mock && (
          <button className="btn btn-primary btn-block" onClick={lock} disabled={busy || (!!wallet.publicKey && (!amountOk || wait === null))}>
            {busy && step !== "done" && <Spinner />}
            {label[step]}
          </button>
        )}
        <button className={mock ? "btn btn-primary btn-block" : "btn btn-ghost"} onClick={watchOnly} disabled={busy}>
          {mock ? "Take the snapshot and start watching" : "Just watch, no USDC"}
        </button>
      </div>
      {!mock && (
        <p className="caption">
          Cancel any time (unless strict). About 0.004 SOL is held as rent while the bide is open and comes back when it closes.{" "}
          <Tip text="Bide records this moment as your snapshot and moves the USDC into a vault only your wallet can open. While you wait, it shows what changes: price, liquidity, the biggest holders and large sells. It's a speed bump, not a prison: you can still buy the token elsewhere." label="How it works" />
        </p>
      )}

      {dropping && (
        <div className="coin-drop" aria-hidden>
          <span className="vault-ico">
            <span className="coin" />
            <Vault size={56} strokeWidth={1.5} />
          </span>
        </div>
      )}
    </section>
  );
}
