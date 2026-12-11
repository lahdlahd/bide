"use client";
// One open bide as a card: logo, name, amount, the sand ring with time left (or
// "Decide now"), Strict, and the price change since the user wanted it.
import { Lock } from "lucide-react";
import Link from "next/link";
import type { OpenBide } from "@/lib/bell";
import { percent, tone } from "@/lib/format";
import { clock, duration } from "@/lib/time";
import { SandTimer, TokenLogo, TokenName } from "./ui";

export function priceChange(b: OpenBide): number | null {
  return b.priceThen && b.priceNow !== null ? ((b.priceNow - b.priceThen) / b.priceThen) * 100 : null;
}

export default function BideCard({ b, now }: { b: OpenBide; now: number }) {
  const over = now >= b.unlockAt;
  const change = priceChange(b);
  const body = (
    <>
      <div className="top">
        <TokenLogo url={b.imageUrl} symbol={b.symbol} size={36} />
        <div className="grow">
          <TokenName name={b.name} symbol={b.symbol} />
          <p className="small">
            <span className="num paper">{b.amountUsdc}</span> USDC set aside
          </p>
        </div>
        {over ? null : <SandTimer start={b.createdAt} end={b.unlockAt} now={now} size={28} />}
      </div>
      <div className="meta">
        {over ? (
          <span className="tag tag-decide">Decide now</span>
        ) : (
          <span className="small">
            <span className="num paper">{duration(b.unlockAt - now)}</span> left <span className="muted">(ends {clock(b.unlockAt)})</span>
          </span>
        )}
        <span className="row" style={{ gap: 6 }}>
          {b.strict && (
            <span className="tag tag-strict">
              <Lock size={12} strokeWidth={2} /> Strict
            </span>
          )}
          {change !== null && (
            <span className={`small num ${tone(change)}`} title="Price change since you wanted it">
              {percent(change)}
            </span>
          )}
        </span>
      </div>
    </>
  );
  if (!b.snapshotId) return <div className="card bide-card">{body}</div>;
  return (
    <Link href={`/app/bide/${b.snapshotId}`} className="card card-link bide-card" aria-label={`${b.name || b.symbol}: ${over ? "decide now" : `${duration(b.unlockAt - now)} left`}`}>
      {body}
    </Link>
  );
}

/** Waits that are over first, then soonest to end. */
export function sortBides(list: OpenBide[], now: number): OpenBide[] {
  return [...list].sort((a, b) => {
    const ao = now >= a.unlockAt ? 0 : 1;
    const bo = now >= b.unlockAt ? 0 : 1;
    return ao - bo || a.unlockAt - b.unlockAt;
  });
}
