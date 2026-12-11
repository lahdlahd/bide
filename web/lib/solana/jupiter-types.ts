// The swap plan Bide's server sends the browser, built from Jupiter's
// /swap/v2/build response (or the older /swap/v1/swap-instructions).
export interface JupInstruction {
  programId: string;
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string; // base64
}

export interface SwapPlan {
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string; // the least you'll get after slippage
  priceImpactPct: string;
  slippageBps: number;
  route: string[]; // DEX labels
  computeBudgetInstructions: JupInstruction[];
  setupInstructions: JupInstruction[];
  swapInstruction: JupInstruction;
  cleanupInstruction: JupInstruction | null;
  otherInstructions: JupInstruction[];
  /** Lookup tables with their addresses (v2), or just the table addresses (v1, fetched on chain). */
  lookupTables: Record<string, string[]> | null;
  lookupTableAddresses: string[];
  outputDecimals: number | null;
}
