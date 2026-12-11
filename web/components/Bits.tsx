// Small pieces used on every screen.
import { TriangleAlert } from "lucide-react";

export function Attribution() {
  return (
    <p className="caption" style={{ textAlign: "center", marginTop: 8 }}>
      Data by{" "}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
        CoinGecko API
      </a>
      . Alerts and summaries are Bide&apos;s own reading of that data, not advice.
    </p>
  );
}

export function MockBanner({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <div className="banner warn" role="status">
      Sample data: no CoinGecko key is set, so every number here is made up.
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <p className="error-text row" role="alert" style={{ gap: 8 }}>
      <TriangleAlert size={16} strokeWidth={1.75} />
      <span>{message}</span>
      {onRetry && (
        <button className="link-btn" onClick={onRetry}>
          Try again
        </button>
      )}
    </p>
  );
}
