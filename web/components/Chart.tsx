"use client";
// Candles for the token's top pool since the user wanted it, with a line at the
// snapshot price ("when you wanted it") and volume bars underneath.
import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle } from "@/lib/types";

interface Props {
  candles: Candle[];
  snapshotTime: number; // unix seconds
  snapshotPrice: number | null;
  candleSeconds: number;
}

const UP = "#3fb68b";
const DOWN = "#e5534b";

function precisionFor(price: number): { precision: number; minMove: number } {
  if (!price || !Number.isFinite(price)) return { precision: 4, minMove: 0.0001 };
  const decimals = Math.min(12, Math.max(2, Math.ceil(-Math.log10(price)) + 3));
  return { precision: decimals, minMove: Number((10 ** -decimals).toFixed(decimals)) };
}

const local = (t: number) => new Date(t * 1000);

export default function Chart({ candles, snapshotTime, snapshotPrice, candleSeconds }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeries = useRef<ISeriesApi<"Histogram"> | null>(null);
  const markers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const line = useRef<IPriceLine | null>(null);
  const fitted = useRef(false);

  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#9aa4b2", fontFamily: "inherit" },
      grid: { vertLines: { color: "rgba(255,255,255,0.04)" }, horzLines: { color: "rgba(255,255,255,0.04)" } },
      rightPriceScale: { borderVisible: false },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (t: number) => local(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      },
      localization: { timeFormatter: (t: number) => local(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) },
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
    markers.current = createSeriesMarkers(candleSeries.current, []);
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
        color: k.close >= k.open ? "rgba(63,182,139,0.35)" : "rgba(229,83,75,0.35)",
      })),
    );

    // Snapshot price line, redrawn each time so it never duplicates.
    if (line.current) cs.removePriceLine(line.current);
    line.current =
      snapshotPrice === null
        ? null
        : cs.createPriceLine({
            price: snapshotPrice,
            color: "#f2c94c",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: "when you wanted it",
          });

    // Arrow on the candle that holds the snapshot moment.
    const markTime = Math.floor(snapshotTime / candleSeconds) * candleSeconds;
    const hasBar = candles.some((k) => k.time === markTime);
    markers.current?.setMarkers(
      hasBar ? [{ time: markTime as UTCTimestamp, position: "aboveBar", color: "#f2c94c", shape: "arrowDown", text: "you wanted it" }] : [],
    );

    if (!fitted.current && candles.length) {
      chart.current?.timeScale().fitContent();
      fitted.current = true;
    }
  }, [candles, snapshotPrice, snapshotTime, candleSeconds]);

  return <div ref={el} className="chart" role="img" aria-label="Price candles since you wanted this token, with volume underneath" />;
}
