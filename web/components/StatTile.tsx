import { Tip } from "./ui";

export function StatTile({ label, tip, children }: { label: string; tip?: string; children: React.ReactNode }) {
  return (
    <div className="stat-tile">
      <span className="lbl">
        {label}
        {tip && <Tip text={tip} label={`About ${label}`} />}
      </span>
      <span className="val">{children}</span>
    </div>
  );
}

export const TIPS = {
  liquidity: "How much money is in the trading pools. Less means it's harder to sell without moving the price.",
  top10: "The share of all tokens held by the 10 biggest wallets.",
  mint: "Whether someone can still create new tokens, which would dilute yours.",
  freeze: "Whether someone can still freeze wallets so their tokens can't move.",
  gt: "GeckoTerminal's own trust score for the token, out of 100.",
  holders: "How many wallets hold the token.",
};

