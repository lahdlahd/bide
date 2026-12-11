// Tokens that never show in Bide's "trending now" list: SOL, stablecoins and
// liquid staking tokens. People don't "chase" these, so they only add noise.

const EXCLUDED_MINTS = new Set<string>([
  "So11111111111111111111111111111111111111112", // wrapped SOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // jitoSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", // bSOL
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", // jupSOL
  "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj", // stSOL
]);

// Symbols as a second net, for LSTs and stables the list above doesn't know yet.
const STABLE_SYMBOLS = new Set(["USDC", "USDT", "PYUSD", "USDS", "USDG", "USD1", "DAI", "USDE", "FDUSD", "EURC", "USDH", "UXD"]);
const SOL_SYMBOLS = new Set(["SOL", "WSOL"]);
const LST_SYMBOLS = new Set(["MSOL", "JITOSOL", "BSOL", "JUPSOL", "STSOL", "INF", "BNSOL", "HSOL", "DSOL", "VSOL", "LAINESOL", "PICOSOL", "BONKSOL", "COMPASSSOL", "HUBSOL"]);

export function isExcluded(address: string | undefined, symbol: string | undefined): boolean {
  if (address && EXCLUDED_MINTS.has(address)) return true;
  const s = (symbol || "").toUpperCase().trim();
  if (SOL_SYMBOLS.has(s) || STABLE_SYMBOLS.has(s) || LST_SYMBOLS.has(s)) return true;
  // Liquid staking tokens are almost always "<something>SOL" with a lower-case prefix, e.g. mSOL, jitoSOL.
  if (/^[a-z][a-zA-Z]*SOL$/.test(symbol || "")) return true;
  return false;
}
