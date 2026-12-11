"use client";
// The history list for one wallet: the connected one, or ?wallet= in the address.
import { useWallet } from "@solana/wallet-adapter-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorNote, MockBanner } from "@/components/Bits";
import { percent, shortAddress, usd } from "@/lib/format";
import { HISTORY_RULE, type HistoryRow, type HistoryTotals } from "@/lib/history";

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const money = (n: number) => `$${n.toFixed(2)}`;
const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

const LABEL: Record<HistoryRow["kind"], string> = { buy: "Bought", walk: "Walked away", cancel: "Cancelled", open: "Still waiting" };

export default function HistoryView({ wallet }: { wallet: string | null }) {
  const { publicKey } = useWallet();
  const owner = wallet && ADDRESS.test(wallet) ? wallet : (publicKey?.toBase58() ?? null);
  const [data, setData] = useState<{ rows: HistoryRow[]; totals: HistoryTotals } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!owner) return;
    let stop = false;
    setData(null);
    setError(null);
    fetch(`/api/history/${owner}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't load the history.");
        if (!stop) setData(j);
      })
      .catch((e) => !stop && setError(e.message));
    return () => {
      stop = true;
    };
  }, [owner]);

  const t = data?.totals;
  return (
    <>
      <MockBanner on={!!data?.rows.some((r) => r.mock)} />
      <section className="card">
        <h1>History</h1>
        {wallet && !ADDRESS.test(wallet) && <ErrorNote message="That doesn't look like a Solana wallet address." />}
        {owner ? (
          <p className="muted small">
            Bides from <span className="mono">{shortAddress(owner)}</span>
            {wallet && owner === wallet ? " (from the link)" : ""}.
          </p>
        ) : (
          <p>Connect your wallet to see every bide you've made and how each decision turned out.</p>
        )}
        <p className="rule small">{HISTORY_RULE}</p>
        <ErrorNote message={error} />
        {owner && !data && !error && <p className="muted">Loading…</p>}
        {t && (
          <div className="totals">
            <div>
              <h2>Walking away</h2>
              <p>
                <span className="up">Saved {money(t.saved)}</span> · <span className="down">missed {money(t.missed)}</span>
              </p>
            </div>
            <div>
              <h2>Buying</h2>
              <p>
                <span className="up">Up {money(t.gain)}</span> · <span className="down">down {money(t.loss)}</span>
              </p>
            </div>
            <p className="muted small">
              {t.scored} of {t.bides} {t.bides === 1 ? "bide" : "bides"} scored
              {t.waiting ? `, ${t.waiting} waiting for the 24-hour price` : ""}.
            </p>
          </div>
        )}
      </section>

      {data && data.rows.length === 0 && (
        <section className="card">
          <p>No bides yet for this wallet.</p>
          <Link href="/">Find a token to bide on</Link>
        </section>
      )}

      {data && data.rows.length > 0 && (
        <section className="card">
          <ul className="list history">
            {data.rows.map((r) => (
              <li key={r.id}>
                <Link className="history-row" href={`/watch/${r.id}`}>
                  <span className="sym">
                    {r.imageUrl ? <img src={r.imageUrl} alt="" width={24} height={24} /> : <span className="dot" />}
                    <span className="sym-text">
                      <strong>{r.symbol}</strong>
                      <span className="muted small">
                        {r.amountUsdc} USDC · {date(r.wantedAt)}
                        {r.strict ? " · strict" : ""}
                        {r.rounds ? ` · waited ${r.rounds + 1} rounds` : ""}
                      </span>
                    </span>
                  </span>
                  <span className="history-kind">{LABEL[r.kind]}</span>
                  <span className="history-result">
                    <Outcome r={r} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Outcome({ r }: { r: HistoryRow }) {
  const move = r.move24h !== null ? <span className="muted small"> (price {percent(r.move24h)} in 24h)</span> : null;
  if (r.status === "open") return <span className="muted">USDC still locked</span>;
  if (r.status === "waiting" || r.status === "unscored")
    return (
      <span className="muted">
        {r.note}
        {move}
      </span>
    );
  if (r.kind === "walk")
    return (
      <span>
        {r.saved > 0 ? <span className="up">Saved {money(r.saved)}</span> : r.missed > 0 ? <span className="down">Missed {money(r.missed)}</span> : "No change"}
        {move}
      </span>
    );
  const worth = (
    <span className="muted small">
      {" "}
      ({money(r.spentUsdc ?? 0)} in, worth {usd(r.worth24h)} 24h later{r.tokensEstimated ? ", estimated" : ""})
    </span>
  );
  return (
    <span>
      {r.gain > 0 ? <span className="up">Up {money(r.gain)}</span> : r.loss > 0 ? <span className="down">Down {money(r.loss)}</span> : "No change"}
      {worth}
    </span>
  );
}
