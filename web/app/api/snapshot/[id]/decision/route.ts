import { json } from "@/lib/http";
import { tokenMarket } from "@/lib/coingecko";
import { usdcMint } from "@/lib/solana/config";
import { checkTx, readBide } from "@/lib/solana/server";
import { loadSnapshot, saveSnapshot } from "@/lib/store";
import type { Decision, DecisionKind } from "@/lib/types";

const KINDS: DecisionKind[] = ["buy", "walk", "cancel", "extend"];
const sigOk = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(s);

// Records what the user chose, after checking the transaction on chain.
// Day 5's history reads these.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const snap = await loadSnapshot(id);
  if (!snap?.vault) return json({ error: "No vault for that snapshot." }, 404);
  const vault = snap.vault;

  let kind: DecisionKind;
  let signatures: string[];
  try {
    const body = (await req.json()) as { kind?: unknown; signatures?: unknown };
    kind = body.kind as DecisionKind;
    signatures = Array.isArray(body.signatures) ? body.signatures.map(String) : [];
  } catch {
    return json({ error: "Send JSON with kind and signatures." }, 400);
  }
  if (!KINDS.includes(kind) || signatures.length < 1 || signatures.length > 2 || !signatures.every(sigOk))
    return json({ error: "That decision doesn't look right." }, 400);
  if (kind !== "buy" && signatures.length !== 1) return json({ error: "Only Buy now can have two transactions." }, 400);
  if (snap.decisions?.some((d) => d.signatures[0] === signatures[0])) return json(snap);

  const usdc = usdcMint().toBase58();
  const first = await checkTx(signatures[0], vault.owner, null, usdc).catch(() => null);
  if (!first) return json({ error: "Couldn't find that transaction on chain yet. Try again in a moment." }, 404);
  if (!first.ok || !first.accounts.includes(vault.bide)) return json({ error: "That transaction didn't settle this bide." }, 400);

  const stillOpen = await readBide(vault.bide, 1).catch(() => null);
  if (kind === "extend" ? !stillOpen : !!stillOpen) return json({ error: "The vault's state on chain doesn't match that decision." }, 400);

  const decision: Decision = { kind, at: new Date((first.blockTime ?? Date.now() / 1000) * 1000).toISOString(), signatures, priceUsd: null };
  try {
    decision.priceUsd = (await tokenMarket(snap.mint)).priceUsd;
  } catch {
    // The price is a nice-to-have here; history can fill it from OHLCV later.
  }
  if (kind === "buy") {
    const swap = signatures.length === 2 ? await checkTx(signatures[1], vault.owner, snap.mint, usdc).catch(() => null) : await checkTx(signatures[0], vault.owner, snap.mint, usdc).catch(() => null);
    if (!swap?.ok) return json({ error: "The swap transaction didn't go through." }, 400);
    decision.tokensReceived = swap.tokenDelta;
    // In one transaction the USDC comes back and goes straight out, so the net change is zero; use the vault amount.
    decision.usdcSpent = signatures.length === 2 ? (swap.usdcDelta === null ? null : -swap.usdcDelta) : vault.amountUsdc;
  }
  snap.decisions = [...(snap.decisions ?? []), decision];
  await saveSnapshot(snap);
  return json(snap, 201);
}
