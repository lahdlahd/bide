// Jupiter swap plans, fetched on the server so the API key never reaches the
// browser. Bide builds the transaction itself so its own `release`
// instruction can go first and the swap right after, in one transaction.
import "server-only";
import { MAINNET_USDC_MINT } from "./solana/config";
import type { JupInstruction, SwapPlan } from "./solana/jupiter-types";

export class JupiterError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const base = () => (process.env.JUPITER_API_BASE || "https://api.jup.ag").replace(/\/$/, "");

function headers(): HeadersInit {
  const key = process.env.JUPITER_API_KEY;
  if (!key) throw new JupiterError(503, "Buy now needs a Jupiter API key. Add JUPITER_API_KEY to .env.local (free from Jupiter's developer portal).");
  return { "x-api-key": key, accept: "application/json" };
}

/** Leaves room in the transaction for Bide's release instruction and its accounts. */
const MAX_ACCOUNTS = 52;

async function call(url: string, init?: RequestInit): Promise<unknown> {
  const r = await fetch(url, { ...init, headers: { ...headers(), ...(init?.headers ?? {}) }, cache: "no-store", signal: AbortSignal.timeout(15000) });
  const body = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) {
    if (r.status === 400 && /no route/i.test(body.error ?? "")) throw new JupiterError(400, "Jupiter found no route to buy this token with USDC right now.");
    if (r.status === 401 || r.status === 403) throw new JupiterError(502, "Jupiter refused the API key. Check JUPITER_API_KEY.");
    if (r.status === 429) throw new JupiterError(429, "Jupiter's rate limit was reached. Try again in a moment.");
    throw new JupiterError(r.status === 404 ? 404 : 502, `Jupiter didn't answer properly (${r.status}).`);
  }
  return body;
}

const labels = (routePlan: unknown) =>
  Array.isArray(routePlan)
    ? [...new Set(routePlan.map((s: { swapInfo?: { label?: string } }) => s.swapInfo?.label).filter((l): l is string => !!l))]
    : [];

/** USDC -> token for `amount` USDC base units, for the wallet `taker`. */
export async function swapPlan(outputMint: string, amount: bigint, taker: string, slippageBps: number): Promise<SwapPlan> {
  const params = new URLSearchParams({
    inputMint: MAINNET_USDC_MINT,
    outputMint,
    amount: amount.toString(),
    taker,
    slippageBps: String(slippageBps),
    maxAccounts: String(MAX_ACCOUNTS),
  });
  try {
    // Swap API v2: one call returns the quote and the instructions.
    const b = (await call(`${base()}/swap/v2/build?${params}`)) as Record<string, unknown>;
    return {
      inAmount: String(b.inAmount),
      outAmount: String(b.outAmount),
      otherAmountThreshold: String(b.otherAmountThreshold),
      priceImpactPct: String(b.priceImpactPct ?? "0"),
      slippageBps: Number(b.slippageBps ?? slippageBps),
      route: labels(b.routePlan),
      computeBudgetInstructions: (b.computeBudgetInstructions as JupInstruction[]) ?? [],
      setupInstructions: (b.setupInstructions as JupInstruction[]) ?? [],
      swapInstruction: b.swapInstruction as JupInstruction,
      cleanupInstruction: (b.cleanupInstruction as JupInstruction | null) ?? null,
      otherInstructions: [...((b.otherInstructions as JupInstruction[]) ?? []), ...(b.tipInstruction ? [b.tipInstruction as JupInstruction] : [])],
      lookupTables: (b.addressesByLookupTableAddress as Record<string, string[]> | null) ?? null,
      lookupTableAddresses: Object.keys((b.addressesByLookupTableAddress as object | null) ?? {}),
      outputDecimals: null,
    };
  } catch (e) {
    if (!(e instanceof JupiterError) || e.status !== 404) throw e;
  }
  // Older Swap API v1 (quote, then swap-instructions), in case v2 isn't on this key.
  const q = new URLSearchParams({ inputMint: MAINNET_USDC_MINT, outputMint, amount: amount.toString(), slippageBps: String(slippageBps), maxAccounts: String(MAX_ACCOUNTS), instructionVersion: "V2" });
  const quote = (await call(`${base()}/swap/v1/quote?${q}`)) as Record<string, unknown>;
  const ins = (await call(`${base()}/swap/v1/swap-instructions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: taker, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }),
  })) as Record<string, unknown>;
  return {
    inAmount: String(quote.inAmount),
    outAmount: String(quote.outAmount),
    otherAmountThreshold: String(quote.otherAmountThreshold),
    priceImpactPct: String(quote.priceImpactPct ?? "0"),
    slippageBps: Number(quote.slippageBps ?? slippageBps),
    route: labels(quote.routePlan),
    computeBudgetInstructions: (ins.computeBudgetInstructions as JupInstruction[]) ?? [],
    setupInstructions: (ins.setupInstructions as JupInstruction[]) ?? [],
    swapInstruction: ins.swapInstruction as JupInstruction,
    cleanupInstruction: (ins.cleanupInstruction as JupInstruction | null) ?? null,
    otherInstructions: (ins.otherInstructions as JupInstruction[]) ?? [],
    lookupTables: null,
    lookupTableAddresses: (ins.addressLookupTableAddresses as string[]) ?? [],
    outputDecimals: null,
  };
}
