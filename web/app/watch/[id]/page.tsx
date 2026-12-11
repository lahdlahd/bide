"use client";
// The waiting screen: "since you wanted it" panel and the OHLCV chart.
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Attribution, ErrorNote, MockBanner } from "@/components/Bits";
import type { Comparison } from "@/lib/compare";
import { ago, count, percent, shortAddress, tone, usd, safeImageUrl } from "@/lib/format";
import type { Candle, Snapshot } from "@/lib/types";
import { isMissing } from "@/lib/types";

const Chart = dynamic(() => import("@/components/Chart"), { ssr: false });
const VaultPanel = dynamic(() => import("@/components/VaultPanel"), { ssr: false });

const LIVE_EVERY_MS = 30_000;
const CHART_EVERY_MS = 60_000;

interface Live {
  checkedAt: string;
  comparison: Comparison;
  mock: boolean;
}
interface Ohlcv {
  candles: Candle[];
  snapshot: { time: number; priceUsd: number | null };
  timeframe: { seconds: number };
}

export default function Watch() {
  const { id } = useParams<{ id: string }>();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [chart, setChart] = useState<Ohlcv | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    fetch(`/api/snapshot/${id}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't load this bide.");
        setSnap(j);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const loadLive = useCallback(async () => {
    if (document.hidden) return;
    try {
      const r = await fetch(`/api/live/${id}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't refresh.");
      setLive(j);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  const loadChart = useCallback(async () => {
    if (document.hidden) return;
    try {
      const r = await fetch(`/api/ohlcv/${id}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't load the chart.");
      setChart(j);
      setChartError(null);
    } catch (e) {
      setChartError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    if (!snap) return;
    loadLive();
    loadChart();
    const a = setInterval(loadLive, LIVE_EVERY_MS);
    const b = setInterval(loadChart, CHART_EVERY_MS);
    const c = setInterval(() => tick((n) => n + 1), 15_000);
    const onVisible = () => {
      if (!document.hidden) {
        loadLive();
        loadChart();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(a);
      clearInterval(b);
      clearInterval(c);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [snap, loadLive, loadChart]);

  if (!snap) {
    return <div className="stack">{error ? <ErrorNote message={error} /> : <p className="muted">Loading…</p>}</div>;
  }

  const cmp = live?.comparison;
  const m = snap.market;

  return (
    <div className="stack">
      <MockBanner on={snap.mock || !!live?.mock} />
      <section className="card">
        <div className="token-head">
          {safeImageUrl(m.imageUrl) ? <img src={safeImageUrl(m.imageUrl)!} alt="" width={40} height={40} /> : <span className="dot big" />}
          <div>
            <h1>
              {m.symbol} <span className="muted">{m.name}</span>
            </h1>
            <p className="muted small">
              You wanted it {ago(snap.takenAt)}, at {usd(m.priceUsd)}.
            </p>
          </div>
        </div>
        <p className="summary">{cmp ? cmp.summary : "Checking what changed…"}</p>
        {cmp && cmp.alerts.length > 0 && (
          <ul className="alerts">
            {cmp.alerts.map((a, i) => (
              <li key={i}>{a.text}</li>
            ))}
          </ul>
        )}
        <ErrorNote message={error} />
      </section>

      {snap.vault ? (
        <VaultPanel snap={snap} symbol={m.symbol} comparison={cmp} onChange={setSnap} />
      ) : (
        !snap.mock && <p className="muted small">You&apos;re watching this one without USDC set aside.</p>
      )}

      <section className="card">
        <h2>Price since you wanted it</h2>
        {chart && chart.candles.length > 0 ? (
          <Chart candles={chart.candles} snapshotTime={chart.snapshot.time} snapshotPrice={chart.snapshot.priceUsd} candleSeconds={chart.timeframe.seconds} />
        ) : (
          <div className="chart placeholder">{chartError ? <ErrorNote message={chartError} /> : <p className="muted">Loading the chart…</p>}</div>
        )}
        <p className="muted small">
          Candles from the token&apos;s top pool{m.topPool ? ` (${m.topPool.name})` : ""}. The dashed line is the price when you wanted it.
        </p>
      </section>

      {cmp && (
        <section className="card">
          <h2>Since you wanted it</h2>
          <table className="since">
            <thead>
              <tr>
                <th></th>
                <th>Then</th>
                <th>Now</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              <Row label="Price" then={usd(cmp.price.before)} now={usd(cmp.price.now)} change={cmp.price.percent} />
              <Row label="Liquidity" then={usd(cmp.liquidity.before)} now={usd(cmp.liquidity.now)} change={cmp.liquidity.percent} />
              <Row label="Holders" then={count(cmp.holderCount.before)} now={count(cmp.holderCount.now)} change={cmp.holderCount.percent} />
              <tr>
                <td>Top 10 hold</td>
                <td>{percent(cmp.top10Percent.before, false)}</td>
                <td>{percent(cmp.top10Percent.now, false)}</td>
                <td className={tone(cmp.top10Percent.points === null ? null : -cmp.top10Percent.points)}>
                  {cmp.top10Percent.points === null ? "–" : `${cmp.top10Percent.points > 0 ? "+" : ""}${cmp.top10Percent.points.toFixed(1)} pts`}
                </td>
              </tr>
              <tr>
                <td>Mint authority</td>
                <td>{cmp.authority.mint.before}</td>
                <td>{cmp.authority.mint.now}</td>
                <td className={cmp.authority.mint.changed ? "down" : "muted"}>{cmp.authority.mint.changed ? "Changed" : "Same"}</td>
              </tr>
              <tr>
                <td>Freeze authority</td>
                <td>{cmp.authority.freeze.before}</td>
                <td>{cmp.authority.freeze.now}</td>
                <td className={cmp.authority.freeze.changed ? "down" : "muted"}>{cmp.authority.freeze.changed ? "Changed" : "Same"}</td>
              </tr>
            </tbody>
          </table>

          <h3>Biggest holders</h3>
          {isMissing(cmp.holderMoves) ? (
            <p className="muted small">{cmp.holderMoves.reason}.</p>
          ) : cmp.holderMoves.length === 0 ? (
            <p className="muted small">None of the top 10 holders has sold since you wanted it.</p>
          ) : (
            <ul className="moves">
              {cmp.holderMoves.slice(0, 5).map((h) => (
                <li key={h.address}>
                  #{h.rank} <span className="mono muted">{shortAddress(h.address)}</span> sold {h.leftTopList ? "at least " : ""}
                  {percent(h.soldPercent, false)} of their tokens
                </li>
              ))}
            </ul>
          )}

          <h3>Large sells</h3>
          {isMissing(cmp.largeSells) ? (
            <p className="muted small">{cmp.largeSells.reason}.</p>
          ) : cmp.largeSells.count === 0 ? (
            <p className="muted small">No sells of {usd(cmp.largeSells.thresholdUsd)} or more since you wanted it.</p>
          ) : (
            <p>
              {cmp.largeSells.count} sell{cmp.largeSells.count === 1 ? "" : "s"} of {usd(cmp.largeSells.thresholdUsd)} or more, {usd(cmp.largeSells.totalUsd)} in all. The
              biggest was {usd(cmp.largeSells.biggestUsd)}.
            </p>
          )}
          {live && <p className="muted small">Checked {ago(live.checkedAt)}. Refreshes every 30 seconds while this page is open.</p>}
        </section>
      )}
      <Attribution />
    </div>
  );
}

function Row({ label, then, now, change }: { label: string; then: string; now: string; change: number | null }) {
  return (
    <tr>
      <td>{label}</td>
      <td>{then}</td>
      <td>{now}</td>
      <td className={tone(change)}>{percent(change)}</td>
    </tr>
  );
}
