"use client";
// Bide's small building blocks: token logo, tags, tooltips, skeletons, empty
// states, the sand timer, Then → Now, toasts and the connect card.
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { ArrowRight, Hourglass, Info, Wallet } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { safeImageUrl } from "@/lib/format";

export function TokenLogo({ url, symbol, size = 32 }: { url: string | null | undefined; symbol?: string; size?: number }) {
  const safe = safeImageUrl(url);
  const [broken, setBroken] = useState(false);
  if (safe && !broken) {
    return <img className="logo" src={safe} alt="" width={size} height={size} style={{ width: size, height: size }} onError={() => setBroken(true)} />;
  }
  return (
    <span className="logo-fallback" style={{ width: size, height: size, fontSize: Math.max(10, size / 2.6) }} aria-hidden>
      {(symbol || "?").slice(0, 2).toUpperCase()}
    </span>
  );
}

/** "$JIMOTHY" as a small tag next to the name. */
export function SymTag({ symbol }: { symbol: string }) {
  if (!symbol) return null;
  return <span className="tag tag-sym">${symbol.replace(/^\$/, "")}</span>;
}

/** Name once, with $SYMBOL as a tag. Falls back to the symbol when there's no name. */
export function TokenName({ name, symbol, as: Tag = "span" }: { name: string; symbol: string; as?: "span" | "h1" | "h2" | "h3" }) {
  return (
    <span className="name-line">
      <Tag className={Tag === "span" ? "paper" : undefined}>{name || symbol || "Unknown token"}</Tag>
      {name && <SymTag symbol={symbol} />}
    </span>
  );
}

export function Tip({ text, label = "More about this" }: { text: string; label?: string }) {
  return (
    <span className="tip">
      <button type="button" aria-label={label}>
        <Info size={14} strokeWidth={1.75} />
      </button>
      <span className="tip-body" role="tooltip">
        {text}
      </span>
    </span>
  );
}

export function Skeleton({ h = 14, w = "100%", style }: { h?: number; w?: number | string; style?: React.CSSProperties }) {
  return <div className="skel" style={{ height: h, width: w, ...style }} aria-hidden />;
}

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="card" aria-busy="true" aria-label="Loading">
      <Skeleton h={22} w="40%" />
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} h={14} w={`${90 - i * 12}%`} style={{ marginTop: 14 }} />
      ))}
    </div>
  );
}

export function Empty({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <Hourglass className="empty-art" size={40} strokeWidth={1.5} />
      <p>{text}</p>
      {action}
    </div>
  );
}

/** The hourglass ring: drains clockwise as the wait passes. */
export function SandTimer({ start, end, now, size = 28, children }: { start: number; end: number; now: number; size?: number; children?: React.ReactNode }) {
  const stroke = size >= 80 ? 8 : 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const total = Math.max(1, end - start);
  const left = Math.min(1, Math.max(0, (end - now) / total));
  return (
    <span className={`timer${size >= 80 ? " timer-big" : ""}`} style={{ width: size, height: size }} role="img" aria-label={left > 0 ? "Time left in the wait" : "The wait is over"}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className="track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle
          className="sand"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - left)}
        />
      </svg>
      {children && <span className="center">{children}</span>}
    </span>
  );
}

/** Then → Now, the pairing used everywhere a value is compared with the snapshot. */
export function ThenNow({ then, now, nowClass }: { then: string; now: string; nowClass?: string }) {
  return (
    <span className="then-now">
      <span className="then">{then}</span>
      <ArrowRight size={12} strokeWidth={1.75} className="muted" aria-label="to" />
      <span className={nowClass ?? "paper"}>{now}</span>
    </span>
  );
}

/** Briefly highlights a value when it changes on refresh. */
export function Flash({ value, className, children }: { value: string; className?: string; children?: React.ReactNode }) {
  const prev = useRef(value);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (prev.current !== value) {
      prev.current = value;
      setOn(true);
      const t = setTimeout(() => setOn(false), 600);
      return () => clearTimeout(t);
    }
  }, [value]);
  return <span className={`${className ?? ""}${on ? " flash" : ""}`}>{children ?? value}</span>;
}

export function ConnectCard({ text }: { text: string }) {
  const { setVisible } = useWalletModal();
  return (
    <div className="card">
      <div className="empty">
        <Wallet className="empty-art" size={36} strokeWidth={1.5} />
        <p>{text}</p>
        <button className="btn btn-primary" onClick={() => setVisible(true)}>
          Connect wallet
        </button>
      </div>
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden />;
}

// ---------- Toasts ----------
type Toast = { id: number; text: string };
const ToastContext = createContext<(text: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
