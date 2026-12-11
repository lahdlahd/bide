"use client";
// The vault on the waiting screen: countdown, Cancel, and when the wait ends,
// Buy now, Walk away and Bide again.
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PublicKey } from "@solana/web3.js";
import { useCallback, useEffect, useRef, useState } from "react";
import AlertsToggle from "@/components/AlertsToggle";
import { ErrorNote } from "@/components/Bits";
import type { Comparison } from "@/lib/compare";
import { decisionPoints } from "@/lib/decide";
import { shortAddress } from "@/lib/format";
import { historyRow } from "@/lib/history";
import Link from "next/link";
import { buildBuyNow, buildSwapOnly, lookupTables } from "@/lib/solana/buy";
import { canBuyNow, explorerTx, usdcMint } from "@/lib/solana/config";
import type { SwapPlan } from "@/lib/solana/jupiter-types";
import {
  baseUnitsToUsdc,
  cancelIx,
  createAtaIdempotentIx,
  explainError,
  extendIx,
  fetchBide,
  MAX_EXTENDS,
  releaseIx,
  WAITS,
  type BideAccount,
  type WaitChoice,
} from "@/lib/solana/program";
import { sendAndConfirm, sendInstructions } from "@/lib/solana/send";
import type { DecisionKind, Snapshot } from "@/lib/types";

const POLL_MS = 15_000;
const SLIPPAGE_BPS = 100;

export function countdown(seconds: number): string {
  if (seconds <= 0) return "now";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s.toString().padStart(2, "0")}s`;
  return `${s}s`;
}

const clock = (unix: number) => new Date(unix * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function tokens(raw: string, decimals: number | null): string {
  if (decimals === null) return raw;
  const n = Number(raw) / 10 ** decimals;
  return n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : n.toPrecision(4);
}

type Busy = null | "cancel" | "walk" | "extend" | "quote" | "buy" | "release" | "swap";

export default function VaultPanel({
  snap,
  symbol,
  comparison,
  onChange,
}: {
  snap: Snapshot;
  symbol: string;
  comparison?: Comparison;
  onChange: (s: Snapshot) => void;
}) {
  const vault = snap.vault!;
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const [bide, setBide] = useState<BideAccount | null | undefined>(undefined); // undefined while loading, null once closed
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [plan, setPlan] = useState<SwapPlan | null>(null);
  const [extendWait, setExtendWait] = useState<WaitChoice>("1h");
  const [released, setReleased] = useState<string | null>(null); // release signature, if the swap still has to happen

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
    const b = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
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
    setNote(null);
    if (!owner) return setVisible(true);
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(null);
      refresh();
    }
  }

  const cancel = (kind: "cancel" | "walk") =>
    run(kind, async () => {
      const sig = await sendInstructions(wallet, connection, owner!, [createAtaIdempotentIx(owner!, owner!, usdcMint()), cancelIx(owner!, bideKey)]);
      setBide(null);
      setNote(`${baseUnitsToUsdc(bide!.amount)} USDC is back in your wallet.`);
      await record(kind, [sig]);
    });

  const extend = () =>
    run("extend", async () => {
      const sig = await sendInstructions(wallet, connection, owner!, [extendIx(owner!, bideKey, extendWait)]);
      setNote(`Bide again: a new ${WAITS[extendWait].label} wait has started.`);
      await record("extend", [sig]);
    });

  async function fetchPlan(query: string): Promise<SwapPlan> {
    const r = await fetch(`/api/jupiter/plan?${query}&slippageBps=${SLIPPAGE_BPS}`);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Couldn't get a swap route.");
    return j as SwapPlan;
  }

  const quote = () =>
    run("quote", async () => {
      setPlan(await fetchPlan(`bide=${vault.bide}`));
    });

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
        setNote(`Bought. The ${symbol} is in your wallet.`);
        await record("buy", [sig]);
        return;
      }
      // Too big for one transaction: release first, then swap.
      setNote("This route is too big for one transaction, so your wallet will ask twice: first to release the USDC, then to swap it.");
      const relSig = await sendInstructions(wallet, connection, owner!, [createAtaIdempotentIx(owner!, owner!, usdcMint()), releaseIx(owner!, bideKey)]);
      setBide(null);
      setReleased(relSig);
      await swapAfterRelease(relSig, fresh, tables);
    });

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
      setNote(`Bought. The ${symbol} is in your wallet.`);
      await record("buy", [relSig, sig]);
    } catch (e) {
      throw new Error(`Your USDC is back in your wallet, but the swap didn't go through: ${explainError(e)}`);
    }
  }

  const retrySwap = () => run("swap", () => swapAfterRelease(released!));

  const last = snap.decisions?.at(-1);
  const waitOver = !!bide && now >= bide.unlockAt;

  // A tap on the "wait is over" notification lands on #decide.
  const decideRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (waitOver && !scrolled.current && window.location.hash === "#decide" && decideRef.current) {
      scrolled.current = true;
      decideRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [waitOver]);

  return (
    <section className="card vault">
      <div className="vault-head">
        <h2>Your vault</h2>
        <a className="muted small" href={explorerTx(vault.signature)} target="_blank" rel="noreferrer">
          View on explorer
        </a>
      </div>

      {bide === undefined && <p className="muted">Reading the vault on Solana…</p>}

      {bide && (
        <>
          <p className="vault-amount">
            {baseUnitsToUsdc(bide.amount)} USDC set aside for {symbol}
            {bide.strict && <span className="tag">Strict</span>}
            {bide.extendCount > 0 && <span className="tag">Bide again ×{bide.extendCount}</span>}
          </p>
          {!waitOver ? (
            <p className="countdown">
              The wait ends in <strong>{countdown(bide.unlockAt - now)}</strong> <span className="muted">(at {clock(bide.unlockAt)})</span>
            </p>
          ) : (
            <p className="countdown">
              <strong>The wait is over.</strong> Look at what changed below, then decide.
            </p>
          )}
        </>
      )}

      {bide === null && (
        <p>
          {last?.kind === "buy"
            ? `You bought ${symbol}${last.tokensReceived ? `: ${last.tokensReceived.toLocaleString(undefined, { maximumSignificantDigits: 4 })} ${symbol}` : ""}.`
            : last?.kind === "walk"
              ? "You walked away. The USDC went back to your wallet."
              : last?.kind === "cancel"
                ? "You cancelled. The USDC went back to your wallet."
                : "This bide is closed. The USDC went back to the wallet that started it."}
        </p>
      )}
      {bide === null && <AfterResult snap={snap} />}

      {!!bide && owner && !isOwner && <p className="muted small">This bide belongs to {shortAddress(vault.owner)}. Connect that wallet to act on it.</p>}

      {!!bide && !owner && (
        <button className="secondary" onClick={() => setVisible(true)}>
          Connect your wallet
        </button>
      )}

      {!!bide && isOwner && !waitOver && (
        <div className="row wrap">
          <button className="secondary" onClick={() => cancel("cancel")} disabled={!!busy || bide.strict}>
            {busy === "cancel" ? "Approve it in your wallet…" : "Cancel and get the USDC back"}
          </button>
          {bide.strict && <p className="muted small">Strict mode is on, so cancel unlocks at {clock(bide.unlockAt)}.</p>}
        </div>
      )}

      {!!bide && waitOver && (
        <div className="decide-summary" id="decide" ref={decideRef}>
          <h3>Time to decide</h3>
          {comparison ? (
            <>
              <p className="summary">{comparison.summary}</p>
              <ul className="points">
                {decisionPoints(comparison, baseUnitsToUsdc(bide.amount), symbol).map((p, i) => (
                  <li key={i} className={p.tone}>
                    {p.text}
                  </li>
                ))}
              </ul>
              <p className="muted small">Bide&apos;s own reading of CoinGecko data, not advice. The details are further down.</p>
            </>
          ) : (
            <p className="muted">Checking what changed while you waited…</p>
          )}
        </div>
      )}

      {!!bide && isOwner && waitOver && !plan && (
        <div className="decide">
          {canBuyNow() ? (
            <button onClick={quote} disabled={!!busy}>
              {busy === "quote" ? "Getting a price from Jupiter…" : `Buy now`}
            </button>
          ) : (
            <button disabled title="Buy now only works on mainnet">
              Buy now (mainnet only)
            </button>
          )}
          <button className="secondary" onClick={() => cancel("walk")} disabled={!!busy}>
            {busy === "walk" ? "Approve it in your wallet…" : "Walk away"}
          </button>
          {bide.extendCount < MAX_EXTENDS ? (
            <div className="row">
              <select value={extendWait} onChange={(e) => setExtendWait(e.target.value as WaitChoice)} disabled={!!busy} aria-label="New wait">
                {(Object.keys(WAITS) as WaitChoice[]).map((w) => (
                  <option key={w} value={w}>
                    {WAITS[w].label}
                  </option>
                ))}
              </select>
              <button className="secondary" onClick={extend} disabled={!!busy}>
                {busy === "extend" ? "Approve it in your wallet…" : "Bide again"}
              </button>
            </div>
          ) : (
            <p className="muted small">You&apos;ve used all {MAX_EXTENDS} Bide agains, so it&apos;s Buy now or Walk away.</p>
          )}
        </div>
      )}

      {!!bide && isOwner && waitOver && plan && (
        <div className="quote">
          <p>
            You&apos;d get about <strong>{tokens(plan.outAmount, plan.outputDecimals)} {symbol}</strong> for {baseUnitsToUsdc(BigInt(plan.inAmount))} USDC,
            and at least {tokens(plan.otherAmountThreshold, plan.outputDecimals)} after {plan.slippageBps / 100}% slippage.
          </p>
          <p className="muted small">
            Price impact {(Number(plan.priceImpactPct) * 100).toFixed(2)}%{plan.route.length ? ` · Route: ${plan.route.join(", ")}` : ""} · Prices from
            Jupiter
          </p>
          <div className="row wrap">
            <button onClick={buy} disabled={!!busy}>
              {busy === "buy" ? "Approve it in your wallet…" : "Buy in one transaction"}
            </button>
            <button className="secondary" onClick={() => setPlan(null)} disabled={!!busy}>
              Back
            </button>
          </div>
        </div>
      )}

      {released && isOwner && (
        <button onClick={retrySwap} disabled={!!busy}>
          {busy === "swap" ? "Approve it in your wallet…" : `Try the swap to ${symbol} again`}
        </button>
      )}

      {!!bide && <AlertsToggle id={snap.id} owner={vault.owner} />}

      {note && <p className="note">{note}</p>}
      <ErrorNote message={error} />
    </section>
  );
}

/** The history rule's result for a closed bide, once the 24-hour price is in. */
function AfterResult({ snap }: { snap: Snapshot }) {
  const r = historyRow(snap);
  if (!r || r.kind === "open" || r.kind === "cancel") return null;
  const m = (n: number) => `$${n.toFixed(2)}`;
  let text: React.ReactNode = r.note;
  if (r.status === "scored" && r.kind === "walk")
    text =
      r.saved > 0 ? (
        <span className="up">24 hours later, walking away had saved {m(r.saved)}.</span>
      ) : r.missed > 0 ? (
        <span className="down">24 hours later, walking away had missed {m(r.missed)}.</span>
      ) : (
        "24 hours later, the price hadn't moved."
      );
  if (r.status === "scored" && r.kind === "buy")
    text =
      r.gain > 0 ? (
        <span className="up">24 hours later, the tokens were up {m(r.gain)}.</span>
      ) : r.loss > 0 ? (
        <span className="down">24 hours later, the tokens were down {m(r.loss)}.</span>
      ) : (
        "24 hours later, the tokens were worth what you paid."
      );
  return (
    <p className="small">
      {text} <Link href="/history">See your history</Link>
    </p>
  );
}
