"use client";
// The bide page: waiting (timer, what changed), then the decision, then what
// happened. Anyone with the link can look; only the owner's wallet can act.
import { ArrowLeft } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Attribution, ErrorNote, MockBanner } from "@/components/Bits";
import { AfterCard, DecisionCard, HoldersCard, LargeSellsCard, SinceTable, WaitActions, WaitingHero } from "@/components/BideParts";
import { useBide } from "@/components/useBide";
import { CardSkeleton, Skeleton, TokenLogo, TokenName } from "@/components/ui";
import { useNow } from "@/components/WalletData";
import type { Comparison } from "@/lib/compare";
import { shortAddress, usd } from "@/lib/format";
import { timeOnDate } from "@/lib/time";
import type { Candle, Snapshot } from "@/lib/types";

const Chart = dynamic(() => import("@/components/Chart"), { ssr: false, loading: () => <Skeleton h={340} /> });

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
}

export default function BidePage() {
  const { id } = useParams<{ id: string }>();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [chart, setChart] = useState<Ohlcv | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    setError(null);
    fetch(`/api/snapshot/${id}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't load this bide.");
        setSnap(j);
      })
      .catch((e) => setError(e.message));
  }, [id, n]);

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
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap?.id, loadLive, loadChart]);

  if (!snap) {
    return (
      <div className="stack">
        <Crumb name={null} />
        {error ? <ErrorNote message={error} onRetry={() => setN((x) => x + 1)} /> : <CardSkeleton lines={4} />}
      </div>
    );
  }

  const m = snap.market;
  const cmp = live?.comparison;
  const chartCard = (
    <section className="card">
      <div className="card-head">
        <h2 className="section-title">Price since you wanted it</h2>
        <span className="muted small">{m.topPool ? m.topPool.name : "Top pool"}</span>
      </div>
      {chart && chart.candles.length > 0 ? (
        <Chart candles={chart.candles} snapshotPrice={chart.snapshot.priceUsd} />
      ) : chartError ? (
        <ErrorNote message={chartError} onRetry={loadChart} />
      ) : (
        <Skeleton h={340} />
      )}
    </section>
  );

  return (
    <div className="stack">
      <MockBanner on={snap.mock || !!live?.mock} />
      <Crumb name={m.name} />
      <div className="row between">
        <div className="token-title">
          <TokenLogo url={m.imageUrl} symbol={m.symbol} size={48} />
          <div>
            <TokenName name={m.name} symbol={m.symbol} as="h1" />
            <p className="muted small">
              You wanted it at {usd(m.priceUsd)}, {timeOnDate(Math.floor(Date.parse(snap.takenAt) / 1000))}.
            </p>
          </div>
        </div>
        {snap.vault?.strict && <span className="tag tag-strict">Strict</span>}
      </div>

      {snap.vault ? (
        <VaultSection snap={snap} onChange={setSnap} cmp={cmp} live={live} chartCard={chartCard} error={error} onRetry={loadLive} />
      ) : (
        <>
          <section className="card stack" style={{ gap: 8 }}>
            <p className="summary">{cmp ? cmp.summary : "Checking what changed…"}</p>
            <p className="muted small">You&apos;re watching this one without USDC set aside.</p>
            <ErrorNote message={error} onRetry={loadLive} />
          </section>
          {chartCard}
          <Details cmp={cmp} live={live} />
        </>
      )}
      <Attribution />
    </div>
  );
}

function Crumb({ name }: { name: string | null }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      <Link href="/app/bides">
        <ArrowLeft size={16} strokeWidth={1.75} /> My bides
      </Link>
      {name && (
        <>
          <span>/</span>
          <span className="paper">{name}</span>
        </>
      )}
    </nav>
  );
}

function VaultSection({
  snap,
  onChange,
  cmp,
  live,
  chartCard,
  error,
  onRetry,
}: {
  snap: Snapshot;
  onChange: (s: Snapshot) => void;
  cmp: Comparison | undefined;
  live: Live | null;
  chartCard: React.ReactNode;
  error: string | null;
  onRetry: () => void;
}) {
  const c = useBide(snap, onChange);
  const now = useNow(1000);
  const waiting = !!c.bide && now < c.bide.unlockAt;
  const deciding = !!c.bide && now >= c.bide.unlockAt;

  const readOnly =
    c.bide && !c.isOwner ? (
      <div className="banner">
        <span>
          This bide belongs to <span className="mono">{shortAddress(c.vault.owner)}</span>. Read only.
        </span>
        {!c.owner && (
          <button className="btn btn-ghost" onClick={c.connect}>
            Connect wallet
          </button>
        )}
      </div>
    ) : null;

  return (
    <>
      {readOnly}
      {c.bide === undefined && <CardSkeleton lines={3} />}

      {waiting && (
        <>
          <WaitingHero c={c} snap={snap} now={now} />
          <section className="card stack" style={{ gap: 8 }}>
            <p className="summary">{cmp ? cmp.summary : "Checking what changed…"}</p>
            <ErrorNote message={error} onRetry={onRetry} />
          </section>
          {chartCard}
        </>
      )}

      {deciding && (
        <div className="decision-grid">
          <DecisionCard c={c} snap={snap} cmp={cmp} />
          {chartCard}
        </div>
      )}

      {c.bide === null && (
        <>
          <AfterCard c={c} snap={snap} />
          {chartCard}
        </>
      )}

      <Details cmp={cmp} live={live} />
      {c.bide && <WaitActions c={c} />}
      {waiting && <ErrorNote message={c.error} />}
    </>
  );
}

function Details({ cmp, live }: { cmp: Comparison | undefined; live: Live | null }) {
  const now = useNow(1000);
  if (!cmp) return null;
  const s = live ? Math.max(0, now - Math.floor(Date.parse(live.checkedAt) / 1000)) : null;
  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2 className="section-title">What changed</h2>
          {s !== null && (
            <span className="muted small">
              Checked {s < 60 ? `${s}s` : `${Math.floor(s / 60)} min`} ago · refreshes every 30s
            </span>
          )}
        </div>
        <SinceTable cmp={cmp} />
      </section>
      <div className="two-col">
        <HoldersCard cmp={cmp} />
        <LargeSellsCard cmp={cmp} />
      </div>
    </>
  );
}
