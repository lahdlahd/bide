"use client";
// My bides, Vault and History, written once so the connected wallet's pages
// and the read-only view of any wallet show exactly the same thing.
import { ExternalLink, Info, Lock, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { OpenBide } from "@/lib/bell";
import { moneyTone, shortAddress, sol, usd } from "@/lib/format";
import { HISTORY_RULE, historySummary, type HistoryRow } from "@/lib/history";
import { explorerAddress, programId } from "@/lib/solana/config";
import { clock, duration, shortDate, timeOnDate, whenShort } from "@/lib/time";
import { ErrorNote, MockBanner } from "./Bits";
import BideCard, { sortBides } from "./BideCard";
import { CardSkeleton, ConnectCard, Empty, TokenLogo, TokenName } from "./ui";
import { useNow, type WalletState } from "./WalletData";

const unix = (iso: string) => Math.floor(Date.parse(iso) / 1000);

function Loading({ state, connectText, children }: { state: WalletState; connectText: string; children: (d: NonNullable<WalletState["data"]>) => React.ReactNode }) {
  if (!state.owner) return <ConnectCard text={connectText} />;
  if (state.error && !state.data) return <ErrorNote message={state.error} onRetry={state.refresh} />;
  if (!state.data) return <CardSkeleton lines={4} />;
  return <>{children(state.data)}</>;
}

// ---------- My bides ----------

type BideFilter = "all" | "decide" | "waiting" | "strict";
const BIDE_FILTERS: { id: BideFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "decide", label: "Decide now" },
  { id: "waiting", label: "Waiting" },
  { id: "strict", label: "Strict" },
];

export function BidesView({ state, readOnly = false }: { state: WalletState; readOnly?: boolean }) {
  const now = useNow(1000);
  const [filter, setFilter] = useState<BideFilter>("all");
  return (
    <Loading state={state} connectText="Connect your wallet to see the bides you have open.">
      {(d) => {
        const sorted = sortBides(d.open, now);
        const shown = sorted.filter((b) =>
          filter === "decide" ? now >= b.unlockAt : filter === "waiting" ? now < b.unlockAt : filter === "strict" ? b.strict : true,
        );
        if (d.open.length === 0)
          return (
            <div className="card">
              <Empty
                text={readOnly ? "This wallet has no open bides." : "No open bides."}
                action={
                  readOnly ? null : (
                    <Link href="/app?new=1" className="btn btn-primary">
                      <Search size={16} strokeWidth={1.75} /> Find a token →
                    </Link>
                  )
                }
              />
            </div>
          );
        return (
          <div className="stack" style={{ gap: 14 }}>
            <div className="filters chips" role="group" aria-label="Show">
              {BIDE_FILTERS.map((f) => (
                <button key={f.id} className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                  {f.label}
                  {f.id === "decide" ? ` (${d.open.filter((b) => now >= b.unlockAt).length})` : ""}
                </button>
              ))}
            </div>
            {shown.length ? (
              <div className="bide-cards">
                {shown.map((b) => (
                  <BideCard key={b.bide} b={b} now={now} />
                ))}
              </div>
            ) : (
              <p className="muted">No bides match this filter.</p>
            )}
          </div>
        );
      }}
    </Loading>
  );
}

// ---------- Vault ----------

const WINDOW_S = 72 * 3600;

function Timeline({ open, now }: { open: OpenBide[]; now: number }) {
  const at = (t: number) => `${Math.min(100, Math.max(0, ((t - now) / WINDOW_S) * 100))}%`;
  const marks = open.filter((b) => b.unlockAt > now && b.unlockAt <= now + WINDOW_S);
  return (
    <div>
      <div className="timeline" aria-label="When each bide unlocks, over the next 72 hours">
        <div className="axis" />
        {marks.map((b) => (
          <div key={b.bide} className={`mark${b.strict ? " strict" : ""}`} style={{ left: at(b.unlockAt) }} title={`${b.symbol}: unlocks ${whenShort(b.unlockAt)}`}>
            <span>{b.symbol}</span>
          </div>
        ))}
        {[0, 24, 48, 72].map((h) => (
          <span key={h} className="tick" style={{ left: `${(h / 72) * 100}%`, transform: h === 72 ? "translateX(-100%)" : h === 0 ? "none" : undefined }}>
            {h === 0 ? "Now" : `+${h}h`}
          </span>
        ))}
      </div>
      {open.length > 0 && marks.length === 0 && <p className="muted small">Every wait has already ended. These bides are ready for a decision.</p>}
    </div>
  );
}

export function VaultView({ state, readOnly = false }: { state: WalletState; readOnly?: boolean }) {
  const now = useNow(15_000);
  return (
    <Loading state={state} connectText="Connect your wallet to see the USDC you have set aside.">
      {(d) => {
        const total = d.open.reduce((s, b) => s + b.amountUsdc, 0);
        const rent = d.open.reduce((s, b) => s + b.rentLamports, 0);
        const sorted = [...d.open].sort((a, b) => a.unlockAt - b.unlockAt);
        return (
          <div className="stack">
            {d.open.length > 0 && (
            <section className="card">
              <p className="muted small">Locked right now</p>
              <p className="big-number">
                <span className="num">{usd(total)}</span> <span className="mist" style={{ fontSize: "1.1rem" }}>USDC</span>
              </p>
              <p className="mist">
                in {d.open.length} {d.open.length === 1 ? "bide" : "bides"}
                {rent > 0 && (
                  <>
                    {" "}
                    · <span className="num">{sol(rent)}</span> held as rent, returned when each bide closes
                  </>
                )}
              </p>
            </section>
            )}

            {d.open.length === 0 ? (
              <div className="card">
                <Empty text={readOnly ? "Nothing locked in this wallet." : "Nothing locked. Your USDC is in your wallet."} />
              </div>
            ) : (
              <>
                <section className="card">
                  <h2 className="section-title" style={{ marginBottom: 12 }}>
                    Your bides
                  </h2>
                  <table className="vault-table">
                    <thead>
                      <tr>
                        <th>Bide</th>
                        <th>Amount</th>
                        <th>Unlocks</th>
                        <th>Mode</th>
                        <th>Vault account</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map((b) => (
                        <tr key={b.bide}>
                          <td>
                            {b.snapshotId ? (
                              <Link href={`/app/bide/${b.snapshotId}`} className="token-title" style={{ color: "inherit", gap: 10 }}>
                                <TokenLogo url={b.imageUrl} symbol={b.symbol} size={28} />
                                <TokenName name={b.name} symbol={b.symbol} />
                              </Link>
                            ) : (
                              <span className="token-title" style={{ gap: 10 }}>
                                <TokenLogo url={b.imageUrl} symbol={b.symbol} size={28} />
                                <TokenName name={b.name} symbol={b.symbol} />
                              </span>
                            )}
                          </td>
                          <td data-label="Amount" className="num">
                            {b.amountUsdc} USDC
                          </td>
                          <td data-label="Unlocks">
                            {now >= b.unlockAt ? (
                              <span className="tag tag-decide">Decide now</span>
                            ) : (
                              <>
                                <span className="num">{whenShort(b.unlockAt)}</span> <span className="muted small">(in {duration(b.unlockAt - now)})</span>
                              </>
                            )}
                          </td>
                          <td data-label="Mode">
                            {b.strict ? (
                              <span className="tag tag-strict">
                                <Lock size={12} strokeWidth={1.75} /> Strict
                              </span>
                            ) : (
                              <span className="mist">Flexible</span>
                            )}
                          </td>
                          <td data-label="Vault account">
                            <a href={explorerAddress(b.vault)} target="_blank" rel="noreferrer" className="mono small">
                              {shortAddress(b.vault)} <ExternalLink size={12} strokeWidth={1.75} />
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
                <section className="card">
                  <h2 className="section-title">Next 72 hours</h2>
                  <Timeline open={d.open} now={now} />
                </section>
              </>
            )}

            <section className="card stack" style={{ gap: 10 }}>
              <h2 className="section-title">How your vault works</h2>
              <ul className="small mist" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
                <li>Each bide is its own account on Solana, owned by Bide&apos;s program, holding your USDC until the wait ends.</li>
                <li>Only your wallet can take the USDC out: back to you (Cancel or Walk away), or into a Jupiter swap (Buy).</li>
                <li>Flexible bides can be cancelled any time. Strict bides can&apos;t be cancelled until the wait ends.</li>
                <li>Deposits are capped at 25 USDC, and a wait can be 30 minutes to 72 hours. Bide again adds up to 3 more rounds.</li>
                <li>A little SOL is held as rent while the accounts exist, and comes back to you when the bide closes.</li>
              </ul>
              <p className="small">
                <a href={explorerAddress(programId().toBase58())} target="_blank" rel="noreferrer">
                  Bide&apos;s program on the Solana explorer <ExternalLink size={12} strokeWidth={1.75} />
                </a>
              </p>
              <p className="muted small">Unaudited hackathon build. Deposits are capped at $25.</p>
            </section>
          </div>
        );
      }}
    </Loading>
  );
}

// ---------- History ----------

type HistFilter = "all" | "walk" | "buy" | "cancel";
const HIST_FILTERS: { id: HistFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "walk", label: "Walked away" },
  { id: "buy", label: "Bought" },
  { id: "cancel", label: "Cancelled" },
];
const KIND: Record<HistoryRow["kind"], string> = { walk: "Walked away", buy: "Bought", cancel: "Cancelled", open: "Still open" };

/** The result column, in the plan's words. */
export function resultText(r: HistoryRow, openBide: OpenBide | undefined, now: number): { text: string; cls: string; sub: string | null } {
  if (r.status === "cancelled") return { text: "Cancelled · not scored", cls: "muted", sub: null };
  if (r.status === "open") {
    if (openBide && now >= openBide.unlockAt) return { text: "Decide now", cls: "sand", sub: null };
    if (openBide) return { text: `Waiting · ends ${clock(openBide.unlockAt)}`, cls: "mist", sub: shortDate(openBide.unlockAt) };
    return { text: "Still open", cls: "mist", sub: null };
  }
  const check = r.checkAt ? unix(r.checkAt) : null;
  if (r.status === "waiting") return { text: "Waiting for the 24-hour check", cls: "mist", sub: check ? `Checks at ${timeOnDate(check)}` : null };
  if (r.status === "unscored") return { text: "Not scored", cls: "muted", sub: r.note };
  const sub = check ? `Checked at ${timeOnDate(check)}` : null;
  if (r.kind === "walk") {
    if (r.saved > 0) return { text: `Saved ${usd(r.saved)}`, cls: "up", sub };
    if (r.missed > 0) return { text: `Missed ${usd(r.missed)}`, cls: "down", sub };
    return { text: usd(0), cls: "flat", sub };
  }
  if (r.gain > 0) return { text: `Up ${usd(r.gain)}`, cls: "up", sub };
  if (r.loss > 0) return { text: `Down ${usd(r.loss)}`, cls: "down", sub };
  return { text: usd(0), cls: "flat", sub };
}

function ScoringSheet({ onClose }: { onClose: () => void }) {
  return (
    <div className="sheet-bg" onClick={onClose} role="presentation">
      <div className="card sheet" role="dialog" aria-modal="true" aria-label="How scoring works" onClick={(e) => e.stopPropagation()}>
        <h2>How scoring works</h2>
        <p className="mist">{HISTORY_RULE}</p>
        <button className="btn btn-secondary" onClick={onClose} autoFocus>
          Got it
        </button>
      </div>
    </div>
  );
}

export function HistoryList({ state, readOnly = false }: { state: WalletState; readOnly?: boolean }) {
  const now = useNow(30_000);
  const [filter, setFilter] = useState<HistFilter>("all");
  const [sheet, setSheet] = useState(false);
  return (
    <Loading state={state} connectText="Connect your wallet to see every bide you've made and how each decision turned out.">
      {(d) => {
        const t = d.history.totals;
        const byId = new Map(d.open.filter((b) => b.snapshotId).map((b) => [b.snapshotId!, b]));
        const rows = d.history.rows.filter((r) => filter === "all" || r.kind === filter);
        return (
          <div className="stack">
            <MockBanner on={d.history.rows.some((r) => r.mock)} />
            <div className="tiles">
              <div className="tile">
                <span className="muted small">Saved by walking away</span>
                <span className={`val ${moneyTone(t.saved)}`}>{usd(t.saved)}</span>
              </div>
              <div className="tile">
                <span className="muted small">Missed by walking away</span>
                <span className={`val ${t.missed > 0 ? "down" : "flat"}`}>{usd(t.missed)}</span>
              </div>
              <div className="tile">
                <span className="muted small">Bought: up · down</span>
                <span className="val">
                  <span className={moneyTone(t.gain)}>{usd(t.gain)}</span> <span className="muted">·</span>{" "}
                  <span className={t.loss > 0 ? "down" : "flat"}>{usd(t.loss)}</span>
                </span>
              </div>
            </div>
            <div className="row between">
              <p className="mist small">{historySummary(t)}</p>
              <button className="btn btn-ghost small" onClick={() => setSheet(true)}>
                <Info size={16} strokeWidth={1.75} /> How scoring works
              </button>
            </div>
            {d.history.rows.length === 0 ? (
              <div className="card">
                <Empty
                  text={readOnly ? "This wallet hasn't made a bide yet." : "No bides yet. Your decisions and how they turned out will show here."}
                  action={
                    readOnly ? null : (
                      <Link href="/app?new=1" className="btn btn-primary">
                        Find a token →
                      </Link>
                    )
                  }
                />
              </div>
            ) : (
              <section className="card">
                <div className="filters chips" role="group" aria-label="Show" style={{ marginBottom: 10 }}>
                  {HIST_FILTERS.map((f) => (
                    <button key={f.id} className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                      {f.label}
                    </button>
                  ))}
                </div>
                {rows.length === 0 ? (
                  <p className="muted">No bides match this filter.</p>
                ) : (
                  <ul className="history-list">
                    {rows.map((r) => {
                      const res = resultText(r, byId.get(r.id), now);
                      return (
                        <li key={r.id} id={r.id}>
                          <Link href={`/app/bide/${r.id}`} className="history-row">
                            <span className="token-title" style={{ gap: 10 }}>
                              <TokenLogo url={r.imageUrl} symbol={r.symbol} size={32} />
                              <span style={{ display: "grid", minWidth: 0 }}>
                                <TokenName name={r.name} symbol={r.symbol} />
                                <span className="muted small">
                                  {shortDate(unix(r.wantedAt))} · <span className="num">{r.amountUsdc}</span> USDC
                                  {r.rounds > 0 ? ` · Bide again ×${r.rounds}` : ""}
                                </span>
                              </span>
                            </span>
                            <span className="small">{KIND[r.kind]}</span>
                            <span className="res">
                              <span className={`num ${res.cls}`} style={{ fontWeight: 600 }}>
                                {res.text}
                              </span>
                              {res.sub && <span className="muted small" style={{ display: "block" }}>{res.sub}</span>}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}
            {sheet && <ScoringSheet onClose={() => setSheet(false)} />}
          </div>
        );
      }}
    </Loading>
  );
}
