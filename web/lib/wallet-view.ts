// Everything Bide shows about one wallet: its open bides (read from the chain,
// with the token's name and picture from the snapshot), its history with the
// 24-hour scores, and what the watcher noticed, for the in-app bell. All of it is
// public (bides live on chain), so this needs no sign-in and also powers the
// read-only wallet view.
import "server-only";
import { tokenMarket } from "./coingecko";
import { buildHistory, outcomeDue, type HistoryRow, type HistoryTotals } from "./history";
import { BIDE_ACCOUNT_SIZE, fetchBidesForOwner, vaultPda } from "./solana/program";
import { serverConnection } from "./solana/server";
import { findSnapshotIdForBide, loadSnapshot, loadWatchState, saveSnapshot, snapshotIdsForOwner } from "./store";
import type { Snapshot } from "./types";
import { alertKey, finalDecision, outcomeTarget } from "./watcher";
import { compare } from "./compare";
import { currentState } from "./snapshot";
import { realPriceAt } from "./watch-run";
import { PublicKey } from "@solana/web3.js";
import { bellItems, type BellItem, type OpenBide } from "./bell";

export type { BellItem, OpenBide } from "./bell";

export interface WalletView {
  owner: string;
  open: OpenBide[];
  history: { rows: HistoryRow[]; totals: HistoryTotals };
  bell: BellItem[];
  checkedAt: string;
}

const MAX_SNAPSHOTS = 100;
/** Rent held by each bide's token vault (an SPL token account), returned when it closes. */
const VAULT_RENT_LAMPORTS = 2_039_280;
/** If the watcher hasn't looked at a bide for this long, the bell checks it itself. */
const STALE_WATCH_S = 10 * 60;
const MAX_LIVE_CHECKS = 5;
const MAX_FILL = 6; // 24-hour checks filled per request, so a page load stays quick

/**
 * Scoring doesn't depend on the background job alone: any decided bide whose
 * 24-hour check is due gets it now, from CoinGecko's pool candles, and is saved.
 */
export async function fillDueOutcomes(snaps: Snapshot[], now = Date.now()): Promise<number> {
  const due = snaps.filter((s) => outcomeDue(s, now)).slice(0, MAX_FILL);
  const nowS = Math.floor(now / 1000);
  const results = await Promise.all(
    due.map(async (snap) => {
      try {
        const final = finalDecision(snap)!;
        const price = await realPriceAt(snap, outcomeTarget(final), nowS);
        // With no price yet, CoinGecko may still catch up; leave it for a later load or the watcher.
        if (price.priceUsd === null && nowS - outcomeTarget(final) < 6 * 3600) return false;
        const fresh = (await loadSnapshot(snap.id)) ?? snap;
        const d = finalDecision(fresh);
        if (!d || d.at !== final.at || d.after24h) return false;
        d.after24h = price;
        await saveSnapshot(fresh);
        Object.assign(snap, fresh);
        return true;
      } catch {
        return false; // CoinGecko or the store had a hiccup; the next load or the watcher tries again
      }
    }),
  );
  return results.filter(Boolean).length;
}

async function openBides(owner: string): Promise<OpenBide[]> {
  const connection = serverConnection();
  const [all, bideRent] = await Promise.all([
    fetchBidesForOwner(connection, new PublicKey(owner)),
    connection.getMinimumBalanceForRentExemption(BIDE_ACCOUNT_SIZE).catch(() => 0),
  ]);
  const bides = all.slice(0, 25);
  return Promise.all(
    bides.map(async (b) => {
      const snapshotId = await findSnapshotIdForBide(b.address).catch(() => null);
      const snap = snapshotId ? await loadSnapshot(snapshotId).catch(() => null) : null;
      let priceNow: number | null = null;
      let name = snap?.market.name ?? "";
      let symbol = snap?.market.symbol ?? "";
      let imageUrl = snap?.market.imageUrl ?? null;
      try {
        const m = await tokenMarket(b.targetMint);
        priceNow = m.priceUsd;
        name ||= m.name;
        symbol ||= m.symbol;
        imageUrl ??= m.imageUrl;
      } catch {
        // shown as "–"
      }
      return {
        bide: b.address,
        vault: vaultPda(new PublicKey(b.address)).toBase58(),
        snapshotId: snap ? snap.id : null,
        mint: b.targetMint,
        symbol,
        name,
        imageUrl,
        amountUsdc: Number(b.amount) / 1e6,
        strict: b.strict,
        createdAt: b.createdAt,
        unlockAt: b.unlockAt,
        extendCount: b.extendCount,
        rentLamports: bideRent + VAULT_RENT_LAMPORTS,
        priceThen: snap?.market.priceUsd ?? null,
        priceNow,
      };
    }),
  );
}

export async function walletView(owner: string): Promise<WalletView> {
  const now = Date.now();
  const ids = (await snapshotIdsForOwner(owner)).slice(0, MAX_SNAPSHOTS);
  const [snaps, open] = await Promise.all([
    Promise.all(ids.map((id) => loadSnapshot(id).catch(() => null))).then((list) =>
      list.filter((s): s is Snapshot => !!s && s.vault?.owner === owner),
    ),
    openBides(owner),
  ]);
  await fillDueOutcomes(snaps, now);
  const history = buildHistory(snaps, now);
  // The bell's big-change items come from the watcher's log. If the watcher hasn't
  // looked at a bide lately (the background job is down), check it here instead.
  const logs = new Map<string, { key: string; text: string; at: number }[]>();
  let liveChecks = 0;
  const nowS = Math.floor(now / 1000);
  await Promise.all(
    open
      .filter((b) => b.snapshotId)
      .map(async (b) => {
        const id = b.snapshotId!;
        const state = await loadWatchState(id).catch(() => null);
        const log = (state?.log ?? []).map((l) => ({ ...l, key: l.key.replace(/^alert:/, "") }));
        const stale = !state?.lastDeepCheck || nowS - state.lastDeepCheck > STALE_WATCH_S;
        const snap = stale && liveChecks < MAX_LIVE_CHECKS ? await loadSnapshot(id).catch(() => null) : null;
        if (snap) {
          liveChecks++;
          try {
            const c = compare(snap, await currentState(snap));
            for (const a of c.alerts) {
              const key = alertKey(a);
              if (!log.some((l) => l.key === key)) log.push({ key, text: `${b.symbol || "Your token"}: ${a.text}`, at: nowS });
            }
          } catch {
            // CoinGecko didn't answer; the watcher or the next load tries again
          }
        }
        logs.set(id, log);
      }),
  );
  return {
    owner,
    open,
    history,
    bell: bellItems(open, history.rows, logs, Math.floor(now / 1000)),
    checkedAt: new Date(now).toISOString(),
  };
}
