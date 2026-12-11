// Small pieces used on every screen.

export function Attribution() {
  return (
    <p className="attribution">
      Data by{" "}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
        CoinGecko API
      </a>
      . Alerts and summaries are Bide&apos;s own reading of that data, not CoinGecko&apos;s.
    </p>
  );
}

export function MockBanner({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <div className="banner" role="status">
      Sample data: no CoinGecko key is set, so every number here is made up.
    </div>
  );
}

export function Unaudited() {
  return <span className="tag">Unaudited hackathon build</span>;
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="error" role="alert">
      {message}
    </p>
  );
}
