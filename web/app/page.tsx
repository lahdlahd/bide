// The landing page: what Bide is in ten seconds, and one click into the app.
import { ArrowDownToLine, ChartCandlestick, Droplets, ExternalLink, Eye, Gauge, PiggyBank, Scale, Search, ShieldCheck, TrendingUp, Users } from "lucide-react";
import Link from "next/link";
import { Brand } from "@/components/AppShell";
import { CopyButton, DemoCard, DemoWallet, LandingNav } from "@/components/Landing";
import { shortAddress } from "@/lib/format";
import { demoWallet, explorerAddress, programId } from "@/lib/solana/config";

const STEPS = [
  { Icon: Search, title: "Pick a token", text: "Paste an address or choose from what's trending." },
  {
    Icon: PiggyBank,
    title: "Set money aside",
    text: "Choose an amount (up to $25) and a wait (30 min to 3 days). Your USDC goes into your own vault on Solana.",
  },
  {
    Icon: Eye,
    title: "Bide watches",
    text: "Price, liquidity, the biggest holders and large sells, compared with the moment you wanted it. You get an alert when something big happens.",
  },
  { Icon: Scale, title: "You decide", text: "Buy, Walk away, or Bide again. Bide later shows you what each decision saved or missed." },
];

const WATCH = [
  { Icon: TrendingUp, title: "Price", text: "Now against the price when you wanted it." },
  { Icon: Droplets, title: "Liquidity", text: "How much money sits in the pool, so you can sell later." },
  { Icon: Users, title: "Top 10 holders", text: "Whether the biggest wallets have started selling." },
  { Icon: ArrowDownToLine, title: "Large sells", text: "Big sells since you wanted it, added up." },
  { Icon: ShieldCheck, title: "Mint & freeze authority", text: "Whether someone can still make more tokens or freeze wallets." },
  { Icon: ChartCandlestick, title: "Price chart since you wanted it", text: "Every candle since the moment you set money aside." },
];

const HONEST = [
  { title: "A speed bump, not a prison.", text: "You can cancel any time, unless you turn on strict mode." },
  { title: "Your money, your vault.", text: "USDC sits in a Solana program account only your wallet can open." },
  { title: "Scored both ways.", text: "We show what walking away saved you and what it cost you." },
  { title: "Unaudited hackathon build.", text: "Deposits are capped at $25." },
];

const FAQ = [
  { q: "What is Bide?", a: "A pause button for buying tokens: you set money aside, Bide watches the token, then you decide." },
  {
    q: "Do I have to wait 24 hours to get my money?",
    a: "No. Your USDC comes back the moment you walk away or cancel. The 24-hour check is only for your record: it shows whether walking away saved you money.",
  },
  {
    q: "Is my money safe? Can Bide take it?",
    a: "Your USDC sits in a vault account that only releases to your wallet. It's an unaudited hackathon build, so deposits are capped at $25.",
  },
  { q: "Can I cancel?", a: "Yes, any time, unless you turned on strict mode." },
  { q: "What does strict mode do?", a: "You can't cancel until the wait ends. The program enforces it, not just the app." },
  { q: "Where does the data come from?", a: "CoinGecko API. The summaries are Bide's own reading of that data, not advice." },
];

/** A YouTube or Loom link as an embeddable address, or null for anything else. */
function embedUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    const yt = /^(www\.)?youtube\.com$/.test(u.hostname) ? (u.pathname.startsWith("/embed/") ? u.pathname.slice(7) : u.searchParams.get("v")) : u.hostname === "youtu.be" ? u.pathname.slice(1) : null;
    if (yt && /^[\w-]{6,20}$/.test(yt)) return `https://www.youtube-nocookie.com/embed/${yt}`;
    const loom = u.hostname === "www.loom.com" || u.hostname === "loom.com" ? u.pathname.match(/^\/(share|embed)\/([0-9a-f]{20,40})/) : null;
    if (loom) return `https://www.loom.com/embed/${loom[2]}`;
  } catch {
    return null;
  }
  return null;
}

function safeLink(raw: string | undefined): string | null {
  try {
    return raw && new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

export default function Landing() {
  const demo = demoWallet();
  const video = embedUrl(process.env.NEXT_PUBLIC_DEMO_VIDEO_URL);
  const github = safeLink(process.env.NEXT_PUBLIC_GITHUB_URL);
  const x = safeLink(process.env.NEXT_PUBLIC_X_URL);
  const program = programId().toBase58();

  return (
    <div className="landing">
      <LandingNav />

      <section className="lsection lhero">
        <div>
          <h1>Want a token? Bide first.</h1>
          <p className="sub mist">Set the money aside. Bide watches the token while you wait. When time&apos;s up, you decide with the facts in front of you.</p>
          <div className="row">
            <Link href="/app" className="btn btn-primary">
              Open the app
            </Link>
            <a href="#demo" className="btn btn-secondary">
              Watch the demo
            </a>
          </div>
        </div>
        <DemoCard />
      </section>

      <section className="lsection big-stat">
        <span className="n">68.7%</span>
        <p className="claim">of 18.67 million Pump.fun tokens made their last trade on the day they launched.</p>
        <p className="muted small">Source: CoinGecko study, Jan 2024 to Jun 2026.</p>
        <p className="mist">Most hype fades fast. A short wait shows you which.</p>
      </section>

      <section className="lsection" id="how">
        <p className="eyebrow">How it works</p>
        <h2>Four steps, about a minute of your time</h2>
        <div className="steps">
          {STEPS.map(({ Icon, title, text }, i) => (
            <div key={title} className="card step">
              <span className="ico">
                <Icon size={20} strokeWidth={1.75} />
              </span>
              <span className="n">0{i + 1}</span>
              <h3>{title}</h3>
              <p className="small mist">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="lsection">
        <p className="eyebrow">What Bide watches</p>
        <h2>The facts that matter, side by side with when you wanted it</h2>
        <div className="watch-grid">
          {WATCH.map(({ Icon, title, text }) => (
            <div key={title} className="card watch-tile">
              <Icon size={20} strokeWidth={1.75} />
              <h3 style={{ fontSize: "1rem" }}>{title}</h3>
              <p className="small mist">{text}</p>
            </div>
          ))}
        </div>
        <p className="muted small" style={{ marginTop: 16 }}>
          Live data from CoinGecko API.
        </p>
      </section>

      <section className="lsection split">
        <div className="card decision-card">
          <h3>Time to decide: Moonfrog</h3>
          <p className="summary">Price down 42% since you wanted it. Liquidity halved, and the #2 holder sold.</p>
          <div className="decide-buttons">
            <span className="btn btn-primary">Buy $MFROG</span>
            <span className="btn btn-secondary">Walk away</span>
            <span className="btn btn-ghost">Bide again for 1 hour</span>
          </div>
          <p className="muted small">Example. Bide&apos;s own reading of CoinGecko data, not advice.</p>
        </div>
        <div>
          <p className="eyebrow">The decision</p>
          <h2>When the wait ends, you choose</h2>
          <div className="oneliners" style={{ marginTop: 24 }}>
            <div>
              <strong className="sand">Buy</strong>
              <span className="mist">Still want it? Buy in one tap through Jupiter.</span>
            </div>
            <div>
              <strong className="paper">Walk away</strong>
              <span className="mist">Changed your mind? Your USDC comes straight back.</span>
            </div>
            <div>
              <strong className="mist">Bide again</strong>
              <span className="mist">Not sure yet? Start another wait (up to 3 times).</span>
            </div>
          </div>
        </div>
      </section>

      <section className="lsection">
        <p className="eyebrow">Honest by design</p>
        <h2>Built to protect you, including from us</h2>
        <div className="honest">
          {HONEST.map((h) => (
            <div key={h.title} className="card">
              <h3 style={{ fontSize: "1.05rem" }}>{h.title}</h3>
              <p className="small mist" style={{ marginTop: 6 }}>
                {h.text}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="lsection" id="demo">
        <p className="eyebrow">Demo</p>
        <h2>See it working</h2>
        <div className="split" style={{ marginTop: 28, alignItems: "start" }}>
          <div className="video-box">
            {video ? (
              <iframe src={video} title="Bide demo video" allow="fullscreen; picture-in-picture" loading="lazy" />
            ) : (
              <p className="muted">The demo video goes here once it&apos;s recorded.</p>
            )}
          </div>
          <div className="stack" style={{ gap: 14 }}>
            <DemoWallet address={demo} />
            <div className="row small">
              <span className="muted">Bide program:</span>
              <a href={explorerAddress(program)} target="_blank" rel="noreferrer" className="mono">
                {shortAddress(program)} <ExternalLink size={12} strokeWidth={1.75} />
              </a>
              <CopyButton text={program} label="Copy program address" />
            </div>
          </div>
        </div>
      </section>

      <section className="lsection" id="faq">
        <p className="eyebrow">FAQ</p>
        <h2>Questions people ask</h2>
        <div className="faq">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p className="mist">{f.a}</p>
            </details>
          ))}
        </div>
        <div className="row" style={{ marginTop: 36 }}>
          <Link href="/app" className="btn btn-primary">
            <Gauge size={16} strokeWidth={1.75} /> Open the app
          </Link>
        </div>
      </section>

      <footer className="lfoot">
        <div className="lfoot-in">
          <Brand href="/" />
          <p className="mist">
            Data by{" "}
            <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              CoinGecko API
            </a>
            . Alerts and summaries are Bide&apos;s own reading of CoinGecko data, not advice.
          </p>
          <p className="muted">Unaudited hackathon build.</p>
          <div className="lfoot-links">
            {github && (
              <a href={github} target="_blank" rel="noreferrer">
                GitHub
              </a>
            )}
            {x && (
              <a href={x} target="_blank" rel="noreferrer">
                X
              </a>
            )}
            <span className="muted">Built for Long Tail (CoinGecko API × Superteam)</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
