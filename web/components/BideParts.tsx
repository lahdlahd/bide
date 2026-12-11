"use client";
// The pieces of the bide page: the waiting hero, the decision card, what
// happened after a decision, and the "since you wanted it" cards.
import { CircleCheck, ExternalLink, Lock, Minus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Comparison } from "@/lib/compare";
import { decisionPoints } from "@/lib/decide";
import { count, moneyTone, percent, shortAddress, tone, usd } from "@/lib/format";
import { historyRow } from "@/lib/history";
import { canBuyNow, explorerAddress, explorerTx } from "@/lib/solana/config";
import { baseUnitsToUsdc, MAX_EXTENDS, vaultPda } from "@/lib/solana/program";
import { clock, duration, timeOnDate, timerText } from "@/lib/time";
import type { Snapshot } from "@/lib/types";
import { isMissing } from "@/lib/types";
import AlertsToggle from "./AlertsToggle";
import { ErrorNote } from "./Bits";
import type { BideControls } from "./useBide";
import { SandTimer, Spinner, Tip } from "./ui";
import WaitPicker from "./WaitPicker";
import { PublicKey } from "@solana/web3.js";

export const LARGE_SELL_RULE =
  "A large sell is one of $1,000 or more, or 1% of the pool's money when you wanted it, whichever is bigger.";

const APPROVE = "Approve in your wallet…";

function tokens(raw: string, decimals: number | null): string {
  if (decimals === null) return raw;
  const n = Number(raw) / 10 ** decimals;
  return n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : Number(n.toPrecision(4)).toString();
}

/** The waiting hero: big sand timer, amount, when the wait ends, alerts. */
export function WaitingHero({ c, snap, now }: { c: BideControls; snap: Snapshot; now: number }) {
  const b = c.bide!;
  const left = b.unlockAt - now;
  return (
    <section className="card hero-row">
      <SandTimer start={b.createdAt} end={b.unlockAt} now={now} size={120}>
        <span>
          {timerText(left)}
          <small>left</small>
        </span>
      </SandTimer>
      <div className="stack" style={{ gap: 10 }}>
        <p className="big-number" style={{ fontSize: "1.9rem" }}>
          <span className="num">{baseUnitsToUsdc(b.amount)}</span> USDC set aside
        </p>
        <p className="mist">
          Wait ends at <span className="num paper">{clock(b.unlockAt)}</span> (in {duration(left)})
          {b.extendCount > 0 && <span className="muted"> · Bide again ×{b.extendCount}</span>}
        </p>
        <AlertsToggle id={snap.id} owner={c.vault.owner} />
      </div>
    </section>
  );
}

function PointIcon({ t }: { t: "good" | "bad" | "neutral" }) {
  if (t === "good") return <CircleCheck size={16} strokeWidth={1.75} className="up" aria-label="Good sign" />;
  if (t === "bad") return <TriangleAlert size={16} strokeWidth={1.75} className="down" aria-label="Warning" />;
  return <Minus size={16} strokeWidth={1.75} className="muted" aria-hidden />;
}

/** "Time to decide": summary, points, and Buy / Walk away / Bide again. */
export function DecisionCard({ c, snap, cmp }: { c: BideControls; snap: Snapshot; cmp: Comparison | undefined }) {
  const b = c.bide!;
  const m = snap.market;
  const amount = baseUnitsToUsdc(b.amount);
  const [again, setAgain] = useState<number | null>(3600);
  const roundsLeft = MAX_EXTENDS - b.extendCount;

  // A tap on the "wait is over" notification lands on #decide.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (window.location.hash === "#decide" && ref.current) ref.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <section className="card decision-card" id="decide" ref={ref}>
      <h2>Time to decide: {m.name}</h2>
      {cmp ? (
        <>
          <p className="summary">{cmp.summary}</p>
          <ul className="points">
            {decisionPoints(cmp, amount, m.symbol).map((p, i) => (
              <li key={i}>
                <PointIcon t={p.tone} />
                <span>{p.text}</span>
              </li>
            ))}
          </ul>
          <p className="muted small">Bide&apos;s own reading of CoinGecko data, not advice.</p>
        </>
      ) : (
        <p className="muted">Checking what changed while you waited…</p>
      )}

      {!c.isOwner ? null : c.plan ? (
        <div className="quote-box">
          <p>
            You&apos;d get about <strong className="num">{tokens(c.plan.outAmount, c.plan.outputDecimals)}</strong> {m.symbol} for{" "}
            {baseUnitsToUsdc(BigInt(c.plan.inAmount))} USDC, and at least {tokens(c.plan.otherAmountThreshold, c.plan.outputDecimals)} after{" "}
            {c.plan.slippageBps / 100}% slippage.
          </p>
          <p className="muted small">
            Price impact {(Number(c.plan.priceImpactPct) * 100).toFixed(2)}%{c.plan.route.length ? ` · Route: ${c.plan.route.join(", ")}` : ""} · Prices
            from Jupiter
          </p>
          <div className="row">
            <button className="btn btn-primary grow" onClick={c.buy} disabled={!!c.busy}>
              {c.busy === "buy" ? (
                <>
                  <Spinner /> {APPROVE}
                </>
              ) : (
                `Buy ${m.symbol} for ${amount} USDC`
              )}
            </button>
            <button className="btn btn-ghost" onClick={c.clearPlan} disabled={!!c.busy}>
              Back
            </button>
          </div>
        </div>
      ) : (
        <div className="decide-buttons">
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-primary grow" onClick={c.quote} disabled={!!c.busy || !canBuyNow()}>
              {c.busy === "quote" ? (
                <>
                  <Spinner /> Getting a price from Jupiter…
                </>
              ) : (
                `Buy ${m.symbol}`
              )}
            </button>
            {!canBuyNow() && <Tip text="Buy goes through Jupiter, which only trades on Solana mainnet." label="Why Buy is off" />}
          </div>
          <button className="btn btn-secondary" onClick={() => c.cancel("walk")} disabled={!!c.busy}>
            {c.busy === "walk" ? (
              <>
                <Spinner /> {APPROVE}
              </>
            ) : (
              "Walk away"
            )}
          </button>
          {roundsLeft > 0 ? (
            <div className="stack" style={{ gap: 8 }}>
              <WaitPicker onChange={setAgain} disabled={!!c.busy} showEnds={false} idPrefix="again" />
              <div className="again-row">
                <button className="btn btn-ghost" onClick={() => again && c.extend(again)} disabled={!!c.busy || !again}>
                  {c.busy === "extend" ? (
                    <>
                      <Spinner /> {APPROVE}
                    </>
                  ) : again ? (
                    `Bide again for ${duration(again)}`
                  ) : (
                    "Bide again"
                  )}
                </button>
                <span className="muted small">
                  {roundsLeft} of {MAX_EXTENDS} rounds left
                </span>
              </div>
            </div>
          ) : (
            <p className="muted small">You&apos;ve used all {MAX_EXTENDS} rounds of Bide again, so it&apos;s Buy or Walk away.</p>
          )}
        </div>
      )}
      <ErrorNote message={c.error} />
    </section>
  );
}

/** What happened after the bide closed, with the 24-hour check. */
export function AfterCard({ c, snap }: { c: BideControls; snap: Snapshot }) {
  const r = historyRow(snap);
  const last = snap.decisions?.filter((d) => d.kind !== "extend").at(-1);
  const sym = snap.market.symbol;
  const checkUnix = r?.checkAt ? Math.floor(Date.parse(r.checkAt) / 1000) : null;
  const sig = c.lastSig ?? last?.signatures.at(-1) ?? null;

  let head = "This bide is closed. The USDC went back to the wallet that started it.";
  let body: React.ReactNode = null;
  if (last?.kind === "walk") {
    head = "You walked away.";
    body = (
      <p>
        Your USDC is back.
        {checkUnix && r?.status === "waiting" ? ` We'll check how this decision turned out at ${timeOnDate(checkUnix)}.` : ""}
      </p>
    );
  } else if (last?.kind === "buy") {
    head = `You bought ${sym}.`;
    body = (
      <p>
        {last.tokensReceived ? (
          <>
            <span className="num paper">{last.tokensReceived.toLocaleString("en-US", { maximumSignificantDigits: 4 })}</span> {sym} arrived in your wallet.
          </>
        ) : (
          `The ${sym} is in your wallet.`
        )}
        {checkUnix && r?.status === "waiting" ? ` We'll check how this turned out at ${timeOnDate(checkUnix)}.` : ""}
      </p>
    );
  } else if (last?.kind === "cancel") {
    head = "You cancelled before the wait ended.";
    body = <p>Your USDC is back. Cancelled bides aren&apos;t scored.</p>;
  }

  let score: React.ReactNode = null;
  if (r?.status === "scored" && r.kind === "walk") {
    const v = r.saved > 0 ? r.saved : -r.missed;
    score = <p className={moneyTone(v)}>{r.saved > 0 ? `24 hours later: saved ${usd(r.saved)}.` : r.missed > 0 ? `24 hours later: missed ${usd(r.missed)}.` : "24 hours later, the price hadn't moved."}</p>;
  } else if (r?.status === "scored" && r.kind === "buy") {
    const v = r.gain > 0 ? r.gain : -r.loss;
    score = <p className={moneyTone(v)}>{r.gain > 0 ? `24 hours later: up ${usd(r.gain)}.` : r.loss > 0 ? `24 hours later: down ${usd(r.loss)}.` : "24 hours later, the tokens were worth what you paid."}</p>;
  } else if (r?.status === "unscored" && r.note) {
    score = <p className="muted">{r.note}</p>;
  }

  return (
    <section className="card stack" style={{ gap: 10 }}>
      <h2>{head}</h2>
      {body}
      {score}
      {c.released && c.isOwner && (
        <button className="btn btn-primary" onClick={c.retrySwap} disabled={!!c.busy}>
          {c.busy === "swap" ? (
            <>
              <Spinner /> {APPROVE}
            </>
          ) : (
            `Try the swap to ${sym} again`
          )}
        </button>
      )}
      <ErrorNote message={c.error} />
      <div className="row small">
        <Link href={`/app/history#${snap.id}`}>See your history</Link>
        {sig && (
          <a href={explorerTx(sig)} target="_blank" rel="noreferrer" className="muted">
            View the transaction <ExternalLink size={12} strokeWidth={1.75} />
          </a>
        )}
      </div>
    </section>
  );
}

/** Cancel (or the Strict lock), and the vault link. Only the owner sees Cancel. */
export function WaitActions({ c }: { c: BideControls }) {
  const b = c.bide!;
  const vault = vaultPda(new PublicKey(c.vault.bide)).toBase58();
  return (
    <div className="row between small">
      {c.isOwner ? (
        b.strict ? (
          <span className="mist row" style={{ gap: 6 }}>
            <Lock size={16} strokeWidth={1.75} className="violet" /> Strict mode: cancel unlocks at {clock(b.unlockAt)}
          </span>
        ) : (
          <button className="btn btn-secondary" onClick={() => c.cancel("cancel")} disabled={!!c.busy}>
            {c.busy === "cancel" ? (
              <>
                <Spinner /> {APPROVE}
              </>
            ) : (
              "Cancel and get the USDC back"
            )}
          </button>
        )
      ) : (
        <span />
      )}
      <a href={explorerAddress(vault)} target="_blank" rel="noreferrer" className="muted">
        View vault on explorer <ExternalLink size={12} strokeWidth={1.75} />
      </a>
    </div>
  );
}

/** Then / Now / Change for the token's main numbers. */
export function SinceTable({ cmp }: { cmp: Comparison }) {
  const pts = cmp.top10Percent.points;
  return (
    <table className="since">
      <thead>
        <tr>
          <th></th>
          <th>Then</th>
          <th>Now</th>
          <th className="r">Change</th>
        </tr>
      </thead>
      <tbody>
        <Row label="Price" then={usd(cmp.price.before)} now={usd(cmp.price.now)} change={cmp.price.percent} />
        <Row label="Liquidity" then={usd(cmp.liquidity.before)} now={usd(cmp.liquidity.now)} change={cmp.liquidity.percent} />
        <Row label="Holders" then={count(cmp.holderCount.before)} now={count(cmp.holderCount.now)} change={cmp.holderCount.percent} />
        <tr>
          <td>Top 10 hold</td>
          <td className="then">{percent(cmp.top10Percent.before, false)}</td>
          <td>{percent(cmp.top10Percent.now, false)}</td>
          <td className={`r ${tone(pts === null ? null : -pts)}`}>{pts === null ? "–" : `${pts > 0 ? "+" : ""}${pts.toFixed(1)} pts`}</td>
        </tr>
        <Auth label="Can mint more?" a={cmp.authority.mint} />
        <Auth label="Can freeze wallets?" a={cmp.authority.freeze} />
      </tbody>
    </table>
  );
}

const yesNo = (a: string) => (a === "yes" ? "Yes" : a === "no" ? "No" : "Unknown");

function Auth({ label, a }: { label: string; a: { before: string; now: string; changed: boolean } }) {
  return (
    <tr>
      <td>{label}</td>
      <td className="then">{yesNo(a.before)}</td>
      <td>{yesNo(a.now)}</td>
      <td className={`r ${a.changed ? "down" : "muted"}`}>{a.changed ? "Changed" : "Same"}</td>
    </tr>
  );
}

function Row({ label, then, now, change }: { label: string; then: string; now: string; change: number | null }) {
  return (
    <tr>
      <td>{label}</td>
      <td className="then">{then}</td>
      <td>{now}</td>
      <td className={`r ${tone(change)}`}>{percent(change)}</td>
    </tr>
  );
}

export function HoldersCard({ cmp }: { cmp: Comparison }) {
  const moves = cmp.holderMoves;
  return (
    <section className="card">
      <div className="card-head">
        <h3>Top 10 holders</h3>
        <Tip text="The 10 wallets that held the most of this token when you wanted it. Bide checks whether any of them sold." />
      </div>
      {isMissing(moves) ? (
        <p className="muted small">{moves.reason}.</p>
      ) : moves.length === 0 ? (
        <p className="small mist">None of the top 10 holders has sold since you wanted it.</p>
      ) : (
        <ul className="points small">
          {moves.slice(0, 5).map((h) => (
            <li key={h.address}>
              <TriangleAlert size={14} strokeWidth={1.75} className="down" aria-hidden />
              <span>
                #{h.rank} <span className="mono muted">{shortAddress(h.address)}</span> sold {h.leftTopList ? "at least " : ""}
                {percent(h.soldPercent, false)} of their tokens
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function LargeSellsCard({ cmp }: { cmp: Comparison }) {
  const s = cmp.largeSells;
  return (
    <section className="card">
      <div className="card-head">
        <h3>Large sells</h3>
        <Tip text={LARGE_SELL_RULE} />
      </div>
      {isMissing(s) ? (
        <p className="muted small">{s.reason}.</p>
      ) : s.count === 0 ? (
        <p className="small mist">No sells of {usd(s.thresholdUsd)} or more since you wanted it.</p>
      ) : (
        <p className="small">
          <span className="down">
            {s.count} sell{s.count === 1 ? "" : "s"}
          </span>{" "}
          of {usd(s.thresholdUsd)} or more, {usd(s.totalUsd)} in all. The biggest was {usd(s.biggestUsd)}.
        </p>
      )}
      <p className="muted small" style={{ marginTop: 8 }}>
        {LARGE_SELL_RULE}
      </p>
    </section>
  );
}

