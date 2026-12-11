"use client";
// One place that knows the connected wallet's open bides, history and bell
// items, so the sidebar count, the bell and the pages all agree.
import { useWallet } from "@solana/wallet-adapter-react";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { BellItem, OpenBide } from "@/lib/bell";
import type { HistoryRow, HistoryTotals } from "@/lib/history";

export interface WalletViewData {
  owner: string;
  open: OpenBide[];
  history: { rows: HistoryRow[]; totals: HistoryTotals };
  bell: BellItem[];
  checkedAt: string;
}

export interface WalletState {
  owner: string | null;
  data: WalletViewData | null;
  error: string | null;
  loading: boolean;
  refresh: () => void;
}

const REFRESH_MS = 60_000;

/** Loads any wallet's view: the connected one, or a read-only address. */
export function useWalletView(owner: string | null): WalletState {
  const [data, setData] = useState<WalletViewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [n, setN] = useState(0);
  const refresh = useCallback(() => setN((x) => x + 1), []);

  useEffect(() => {
    if (!owner) {
      setData(null);
      setError(null);
      return;
    }
    let stop = false;
    const load = async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/wallet/${owner}`);
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || "Couldn't load this wallet.");
        if (!stop) {
          setData(j);
          setError(null);
        }
      } catch (e) {
        if (!stop) setError((e as Error).message);
      } finally {
        if (!stop) setLoading(false);
      }
    };
    load();
    const t = setInterval(() => !document.hidden && load(), REFRESH_MS);
    const onVisible = () => !document.hidden && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [owner, n]);

  // Drop the last wallet's data as soon as the wallet changes.
  useEffect(() => setData((d) => (d && d.owner !== owner ? null : d)), [owner]);

  return { owner, data: data && data.owner === owner ? data : null, error, loading: loading || (!!owner && !data && !error), refresh };
}

const Ctx = createContext<WalletState>({ owner: null, data: null, error: null, loading: false, refresh: () => {} });

export function WalletDataProvider({ children }: { children: React.ReactNode }) {
  const { publicKey } = useWallet();
  const state = useWalletView(publicKey?.toBase58() ?? null);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export const useWalletData = () => useContext(Ctx);

/** A clock that ticks every second, for timers and countdowns. */
export function useNow(everyMs = 1000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
