"use client";
// Candles for the token's top pool, with volume bars underneath. On a bide, a
// dashed line marks the price when the user wanted the token.
import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle } from "@/lib/types";

interface Props {
  candles: Candle[];
  snapshotPrice?: number | null;
  small?: boolean;
  label?: string;
}

const UP = "#4cc38a";
const DOWN = "#f0716b";
const SAND = "#f2b84b";

function precisionFor(price: number): { precision: number; minMove: number } {
  if (!price || !Number.isFinite(price)) return { precision: 4, minMove: 0.0001 };
  const decimals = Math.min(12, Math.max(2, Math.ceil(-Math.log10(price)) + 3));
  return { precision: decimals, minMove: Number((10 ** -decimals).toFixed(decimals)) };
}

const local = (t: number) => new Date(t * 1000);

export default function Chart({ candles, snapshotPrice = null, small = false, label }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeries = useRef<ISeriesApi<"Histogram"> | null>(null);
  const line = useRef<IPriceLine | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#a5adb8", fontFamily: "JetBrains Mono Variable, ui-monospace, monospace", fontSize: 11 },
      grid: { vertLines: { color: "rgba(255,255,255,0.04)" }, horzLines: { color: "rgba(255,255,255,0.04)" } },
      rightPriceScale: { borderVisible: false },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (t: number) => local(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
      },
      localization: { timeFormatter: (t: number) => local(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) },
      crosshair: { mode: 0 },
    });
    candleSeries.current = c.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
      borderVisible: false,
    });
    volumeSeries.current = c.addSeries(HistogramSeries, { priceScaleId: "", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    volumeSeries.current.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    candleSeries.current.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.25 } });
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
      line.current = null;
      fitted.current = false;
    };
  }, []);

  useEffect(() => {
    const cs = candleSeries.current;
    const vs = volumeSeries.current;
    if (!cs || !vs) return;
    const ref = snapshotPrice ?? candles.at(-1)?.close ?? 1;
    cs.applyOptions({ priceFormat: { type: "price", ...precisionFor(ref) } });
    cs.setData(candles.map((k) => ({ time: k.time as UTCTimestamp, open: k.open, high: k.high, low: k.low, close: k.close })));
    vs.setData(
      candles.map((k) => ({
        time: k.time as UTCTimestamp,
        value: k.volume,
        color: k.close >= k.open ? "rgba(76,195,138,0.35)" : "rgba(240,113,107,0.35)",
      })),
    );

    // Snapshot price line, redrawn each time so it never duplicates.
    if (line.current) cs.removePriceLine(line.current);
    line.current =
      snapshotPrice === null
        ? null
        : cs.createPriceLine({
            price: snapshotPrice,
            color: SAND,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: "When you wanted it",
          });

    if (!fitted.current && candles.length) {
      chart.current?.timeScale().fitContent();
      fitted.current = true;
    }
  }, [candles, snapshotPrice]);

  return <div ref={el} className={small ? "chart small" : "chart"} role="img" aria-label={label ?? "Price candles with volume underneath"} />;
}
