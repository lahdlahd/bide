// History with a fixed rule (spec item 11). Every bide, the final decision, and the
// outcome measured 24 hours after that decision:
//   Walk away: saved  = amount x the price fall over those 24h (if it fell)
//              missed = amount x the price rise over those 24h (if it rose)
//   Buy now:   what the tokens from the actual swap were worth 24h later,
//              against the USDC that went in.
//   Cancel:    shown, not scored (the user took the money back before deciding).
// Both totals are always shown together. Pure functions: safe on server and client.
import { safeImageUrl } from "./format";
import { finalDecision } from "./watcher";
import type { DecisionKind, PriceAt, Snapshot } from "./types";

export const HISTORY_RULE =
  "24 hours after each decision, Bide checks the token's price. Walk away: saved is what you would have lost if it fell, missed is what you would have gained if it rose. Buy: what your tokens were worth 24 hours later, against the USDC you paid. Cancelled bides aren't scored. The 24-hour check is only a scorecard: your money settles the moment you decide.";

/**
 * open: no decision yet (the USDC is still in the vault, Bide again included).
 * waiting: decided (walk away or buy), the 24-hour check hasn't happened yet.
 * scored: decided and checked.
 * unscored: decided, but CoinGecko had no price to check against.
 * cancelled: the USDC came back before a decision, so it's never scored.
 */
export type HistoryStatus = "open" | "waiting" | "scored" | "unscored" | "cancelled";

export interface HistoryRow {
  id: string;
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  amountUsdc: number;
  strict: boolean;
  wantedAt: string;
  wantedPriceUsd: number | null;
  kind: Exclude<DecisionKind, "extend"> | "open";
  rounds: number; // how many times they chose Bide again
  decidedAt: string | null;
  /** When the 24-hour check is (or was) due: the decision time plus 24 hours. */
  checkAt: string | null;
  priceAtDecision: number | null;
  after24h: PriceAt | null;
  /** Price change from the decision to 24h later, in percent. */
  move24h: number | null;
  status: HistoryStatus;
  /** Why a closed bide has no score yet, in plain words. */
  note: string | null;
  saved: number; // walk away
  missed: number; // walk away
  spentUsdc: number | null; // buy now
  tokensReceived: number | null; // buy now
  tokensEstimated: boolean; // tokens worked out from the price, not read from the swap
  worth24h: number | null; // buy now
  gain: number; // buy now
  loss: number; // buy now
  mock: boolean;
}

export interface HistoryTotals {
  bides: number;
  scored: number;
  waiting: number;
  open: number;
  cancelled: number;
  saved: number;
  missed: number;
  gain: number;
  loss: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const good = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

export function historyRow(snap: Snapshot, now = Date.now()): HistoryRow | null {
  if (!snap.vault) return null;
  const decisions = snap.decisions ?? [];
  const final = finalDecision(snap);
  const row: HistoryRow = {
    id: snap.id,
    mint: snap.mint,
    symbol: snap.market.symbol,
    name: snap.market.name,
    imageUrl: safeImageUrl(snap.market.imageUrl),
    amountUsdc: snap.vault.amountUsdc,
    strict: snap.vault.strict,
    wantedAt: snap.takenAt,
    wantedPriceUsd: snap.market.priceUsd,
    kind: final ? (final.kind as HistoryRow["kind"]) : "open",
    rounds: decisions.filter((d) => d.kind === "extend").length,
    decidedAt: final?.at ?? null,
    checkAt: final && final.kind !== "cancel" ? new Date(Date.parse(final.at) + 24 * 3600 * 1000).toISOString() : null,
    priceAtDecision: final?.priceUsd ?? null,
    after24h: final?.after24h ?? null,
    move24h: null,
    status: "open",
    note: null,
    saved: 0,
    missed: 0,
    spentUsdc: null,
    tokensReceived: null,
    tokensEstimated: false,
    worth24h: null,
    gain: 0,
    loss: 0,
    mock: snap.mock,
  };
  if (!final) return row;

  if (final.kind === "cancel") {
    row.status = "cancelled";
    row.note = "Cancelled · not scored";
    row.after24h = null;
    return row;
  }

  const p0 = final.priceUsd;
  const p24 = final.after24h?.priceUsd ?? null;
  if (good(p0) && good(p24)) row.move24h = ((p24 - p0) / p0) * 100;

  if (!final.after24h) {
    row.status = "waiting";
    row.note = null; // the page shows "Checked at <checkAt>" in the reader's own time
    if (final.kind === "buy") fillBuy(row, final.usdcSpent, final.tokensReceived, p0, null);
    void now;
    return row;
  }

  if (!good(p24)) {
    row.status = "unscored";
    row.note = "CoinGecko had no price for 24 hours later.";
    if (final.kind === "buy") fillBuy(row, final.usdcSpent, final.tokensReceived, p0, null);
    return row;
  }

  if (final.kind === "walk") {
    if (!good(p0)) {
      row.status = "unscored";
      row.note = "CoinGecko had no price when you decided.";
      return row;
    }
    const change = (p24 - p0) / p0;
    row.saved = round2(row.amountUsdc * Math.max(0, -change));
    row.missed = round2(row.amountUsdc * Math.max(0, change));
    row.status = "scored";
    return row;
  }

  // Buy now
  fillBuy(row, final.usdcSpent, final.tokensReceived, p0, p24);
  if (row.worth24h === null || row.spentUsdc === null) {
    row.status = "unscored";
    row.note = "Couldn't tell what the swap gave you.";
    return row;
  }
  const diff = row.worth24h - row.spentUsdc;
  row.gain = round2(Math.max(0, diff));
  row.loss = round2(Math.max(0, -diff));
  row.status = "scored";
  return row;
}

function fillBuy(row: HistoryRow, spent: number | null | undefined, tokens: number | null | undefined, p0: number | null, p24: number | null) {
  row.spentUsdc = good(spent) ? spent : row.amountUsdc;
  if (good(tokens)) row.tokensReceived = tokens;
  else if (good(p0)) {
    // The swap's token count wasn't readable; use the price when they bought.
    row.tokensReceived = row.spentUsdc / p0;
    row.tokensEstimated = true;
  }
  if (row.tokensReceived !== null && good(p24)) row.worth24h = round2(row.tokensReceived * p24);
}

export function historyTotals(rows: HistoryRow[]): HistoryTotals {
  const scored = rows.filter((r) => r.status === "scored");
  const sum = (k: "saved" | "missed" | "gain" | "loss") => round2(scored.reduce((a, r) => a + r[k], 0));
  return {
    bides: rows.length,
    scored: scored.length,
    waiting: rows.filter((r) => r.status === "waiting").length,
    open: rows.filter((r) => r.status === "open").length,
    cancelled: rows.filter((r) => r.status === "cancelled").length,
    saved: sum("saved"),
    missed: sum("missed"),
    gain: sum("gain"),
    loss: sum("loss"),
  };
}

/** "1 scored · 1 waiting for the 24-hour check · 1 still open · 1 cancelled (not scored)" */
export function historySummary(t: HistoryTotals): string {
  return `${t.scored} scored · ${t.waiting} waiting for the 24-hour check · ${t.open} still open · ${t.cancelled} cancelled (not scored)`;
}

/** Snapshots whose 24-hour check is due but not filled in yet (walk away and buy only). */
export function outcomeDue(snap: Snapshot, now = Date.now()): boolean {
  const final = finalDecision(snap);
  if (!final || final.kind === "cancel" || final.after24h) return false;
  return now >= Date.parse(final.at) + 24 * 3600 * 1000;
}

/** Newest first, and only bides with a vault. */
export function buildHistory(snaps: Snapshot[], now = Date.now()) {
  const rows = snaps
    .map((s) => historyRow(s, now))
    .filter((r): r is HistoryRow => r !== null)
    .sort((a, b) => Date.parse(b.wantedAt) - Date.parse(a.wantedAt));
  return { rows, totals: historyTotals(rows) };
}
