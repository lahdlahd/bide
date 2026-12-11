"use client";
// Token page: what the token looks like right now, and "Bide on it".
import { ArrowLeft, Check, TriangleAlert } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Attribution, ErrorNote, MockBanner } from "@/components/Bits";
import LockForm from "@/components/LockForm";
import { StatTile, TIPS } from "@/components/StatTile";
import { CardSkeleton, Skeleton, TokenLogo, TokenName } from "@/components/ui";
import { count, percent, shortAddress, tone, usd } from "@/lib/format";
import type { Authority, Candle, TokenMarket, TokenSafety } from "@/lib/types";

const Chart = dynamic(() => import("@/components/Chart"), { ssr: false, loading: () => <Skeleton h={240} /> });

function canDo(a: Authority) {
  if (a === "yes") return { text: "Yes", cls: "down", Icon: TriangleAlert };
  if (a === "no") return { text: "No", cls: "up", Icon: Check };
  return { text: "Unknown", cls: "muted", Icon: null };
}

export default function TokenPage() {
  const { mint } = useParams<{ mint: string }>();
  const [data, setData] = useState<{ market: TokenMarket; safety: TokenSafety; mock: boolean } | null>(null);
  const [chart, setChart] = useState<{ candles: Candle[]; change24hPercent: number | null } | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    setError(null);
    fetch(`/api/token/${mint}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't load this token.");
        setData(j);
      })
      .catch((e) => setError(e.message));
    fetch(`/api/token/${mint}/candles`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't load the chart.");
        setChart(j);
      })
      .catch((e) => setChartError(e.message));
  }, [mint, n]);

  if (!data) {
    return (
      <div className="stack">
        <Link href="/app" className="crumbs">
          <ArrowLeft size={16} strokeWidth={1.75} /> Home
        </Link>
        {error ? (
          <div className="card">
            <ErrorNote message={error} onRetry={() => setN((x) => x + 1)} />
          </div>
        ) : (
          <div className="token-layout">
            <div className="stack">
              <CardSkeleton lines={2} />
              <Skeleton h={260} />
              <CardSkeleton lines={3} />
            </div>
            <CardSkeleton lines={6} />
          </div>
        )}
      </div>
    );
  }

  const { market: m, safety: s } = data;
  const mintA = canDo(s.mintAuthority);
  const freezeA = canDo(s.freezeAuthority);
  const change = chart?.change24hPercent ?? null;

  return (
    <div className="stack">
      <MockBanner on={data.mock} />
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/app">
          <ArrowLeft size={16} strokeWidth={1.75} /> Home
        </Link>
        <span>/</span>
        <span className="paper">{m.name || m.symbol}</span>
      </nav>

      <div className="token-layout">
        <div className="stack">
          <section className="card stack" style={{ gap: 18 }}>
            <div className="row between" style={{ alignItems: "flex-start" }}>
              <div className="token-title">
                <TokenLogo url={m.imageUrl} symbol={m.symbol} size={48} />
                <div>
                  <TokenName name={m.name} symbol={m.symbol} as="h1" />
                  <p className="caption mono">{shortAddress(m.mint)}</p>
                </div>
              </div>
              {m.topPool && (
                <p className="caption">
                  Top pool: {m.topPool.name}
                  {m.topPool.dex ? ` · ${m.topPool.dex}` : ""}
                </p>
              )}
            </div>
            <p className="row" style={{ gap: 12, alignItems: "baseline" }}>
              <span className="num paper" style={{ fontSize: "1.75rem", fontWeight: 500 }}>
                {usd(m.priceUsd)}
              </span>
              {change !== null && (
                <span className={`num ${tone(change)}`}>
                  {percent(change)} <span className="caption">24h</span>
                </span>
              )}
            </p>
            {chart && chart.candles.length > 0 ? (
              <Chart candles={chart.candles} small label="Price over the last 24 hours, with volume underneath" />
            ) : chartError ? (
              <p className="caption">{chartError}</p>
            ) : (
              <Skeleton h={240} />
            )}
          </section>

          <section className="card">
            <div className="stats">
              <StatTile label="Liquidity" tip={TIPS.liquidity}>
                {usd(m.liquidityUsd)}
              </StatTile>
              <StatTile label="Volume 24h">{usd(m.volume24hUsd)}</StatTile>
              <StatTile label="Holders" tip={TIPS.holders}>
                {count(s.holderCount)}
              </StatTile>
              <StatTile label="Top 10 hold" tip={TIPS.top10}>
                {percent(s.top10Percent, false)}
              </StatTile>
              <StatTile label="Can mint more?" tip={TIPS.mint}>
                <span className={`${mintA.cls} row`} style={{ gap: 4 }}>
                  {mintA.text} {mintA.Icon && <mintA.Icon size={14} strokeWidth={2} />}
                </span>
              </StatTile>
              <StatTile label="Can freeze wallets?" tip={TIPS.freeze}>
                <span className={`${freezeA.cls} row`} style={{ gap: 4 }}>
                  {freezeA.text} {freezeA.Icon && <freezeA.Icon size={14} strokeWidth={2} />}
                </span>
              </StatTile>
              <StatTile label="GT Score" tip={TIPS.gt}>
                {s.gtScore === null ? "–" : Math.round(s.gtScore)}
              </StatTile>
            </div>
          </section>
        </div>

        <div className="side">
          <LockForm mint={m.mint} mock={data.mock} hasPrice={m.priceUsd !== null} />
        </div>
      </div>
      <Attribution />
    </div>
  );
}
