"use client";
// Home: find a token, see what needs deciding, and what's trending.
import { ArrowRight, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import BideCard, { sortBides } from "@/components/BideCard";
import { Attribution, ErrorNote, MockBanner } from "@/components/Bits";
import { Skeleton, SymTag, TokenLogo } from "@/components/ui";
import { useNow, useWalletData } from "@/components/WalletData";
import { percent, tone, usd } from "@/lib/format";
import type { TrendingToken } from "@/lib/types";

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function HomeInner() {
  const router = useRouter();
  const params = useSearchParams();
  const input = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [tokens, setTokens] = useState<TrendingToken[] | null>(null);
  const [mock, setMock] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const { data } = useWalletData();
  const now = useNow();

  useEffect(() => {
    if (params.get("new")) input.current?.focus();
  }, [params]);

  useEffect(() => {
    setLoadError(null);
    fetch("/api/trending")
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't load trending tokens.");
        setTokens(j.tokens);
        setMock(j.mock);
      })
      .catch((e) => setLoadError(e.message));
  }, [n]);

  function go(e: React.FormEvent) {
    e.preventDefault();
    const a = address.trim();
    if (!ADDRESS.test(a)) return setInputError("That doesn't look like a Solana token address.");
    router.push(`/app/token/${a}`);
  }

  const open = data ? sortBides(data.open, now) : [];
  const due = open.filter((b) => now >= b.unlockAt);

  return (
    <div className="stack">
      <MockBanner on={mock} />
      <section className="stack" style={{ gap: 16 }}>
        <h1>Want a token? Bide first.</h1>
        <form className="search" onSubmit={go} role="search">
          <label className="input-wrap">
            <span className="sr-only">Token address</span>
            <Search size={18} strokeWidth={1.75} />
            <input
              ref={input}
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setInputError(null);
              }}
              placeholder="Paste a token address…"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button type="submit" className="btn btn-primary">
            Look it up
          </button>
        </form>
        <ErrorNote message={inputError} />
      </section>

      {due.map((b) => (
        <Link key={b.bide} href={b.snapshotId ? `/app/bide/${b.snapshotId}#decide` : "/app/bides"} className="card card-link decide-strip">
          <TokenLogo url={b.imageUrl} symbol={b.symbol} size={36} />
          <span className="grow">
            <strong>{b.name || b.symbol}</strong> · <span className="num">{b.amountUsdc}</span> USDC: your wait is over.
          </span>
          <span className="btn btn-primary btn-sm">
            Decide <ArrowRight size={16} strokeWidth={2} />
          </span>
        </Link>
      ))}

      {open.length > due.length && (
        <section className="stack" style={{ gap: 12 }}>
          <div className="row between">
            <h2 className="section-title">Your open bides</h2>
            <Link href="/app/bides" className="small">
              See all →
            </Link>
          </div>
          <div className="bide-cards">
            {open
              .filter((b) => now < b.unlockAt)
              .slice(0, 3)
              .map((b) => (
                <BideCard key={b.bide} b={b} now={now} />
              ))}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="section-title">Trending on Solana</h2>
            <p className="caption">SOL, stablecoins and staked SOL left out.</p>
          </div>
        </div>
        <ErrorNote message={loadError} onRetry={() => setN((x) => x + 1)} />
        {!tokens && !loadError && (
          <div>
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} h={36} style={{ margin: "10px 0" }} />
            ))}
          </div>
        )}
        {tokens && tokens.length === 0 && <p>Nothing is trending right now.</p>}
        {tokens && tokens.length > 0 && (
          <table className="token-table">
            <thead>
              <tr>
                <th>Token</th>
                <th className="r">Price</th>
                <th className="r">24h</th>
                <th className="r hide-sm">Liquidity</th>
                <th aria-hidden />
              </tr>
            </thead>
            <tbody>
              {tokens.slice(0, 10).map((t) => (
                <tr key={t.mint} className="clickable" onClick={() => router.push(`/app/token/${t.mint}`)}>
                  <td>
                    <Link href={`/app/token/${t.mint}`} className="token-cell" onClick={(e) => e.stopPropagation()}>
                      <TokenLogo url={t.imageUrl} symbol={t.symbol} size={32} />
                      <span className="nm">{t.name || t.symbol}</span>
                      <span className="hide-sm">
                        <SymTag symbol={t.symbol} />
                      </span>
                    </Link>
                  </td>
                  <td className="r num paper">{usd(t.priceUsd)}</td>
                  <td className={`r num ${tone(t.change24hPercent)}`}>{percent(t.change24hPercent)}</td>
                  <td className="r num hide-sm">{usd(t.liquidityUsd)}</td>
                  <td className="r" style={{ width: 24 }}>
                    <ChevronRight size={16} strokeWidth={1.75} className="muted" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <p className="small" style={{ textAlign: "center" }}>
        68.7% of Pump.fun tokens made their last trade on the day they launched. <span className="muted">Source: CoinGecko.</span>
      </p>
      <Attribution />
    </div>
  );
}

export default function Home() {
  return (
    <Suspense>
      <HomeInner />
    </Suspense>
  );
}
