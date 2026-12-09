import type { RiskBreakdown, SwapGuardrailVerdict } from "./types.js";

export interface SwapGuardrailInput {
  amountSol: number;
  priceImpactPct: number;
  slippageBps: number;
  risk?: Pick<RiskBreakdown, "score" | "tier" | "flags">;
  maxAllowedSol?: number;
}

export const DEFAULT_MAX_SWAP_SOL = 10;

/**
 * Evaluates pre-signature guardrails before opening a Solana Mobile Wallet Adapter
 * sign-and-send transaction session.
 */
export function evaluateSwapGuardrails(input: SwapGuardrailInput): SwapGuardrailVerdict {
  const reasons: string[] = [];
  let status: "allow" | "warn" | "block" = "allow";
  const maxSol = input.maxAllowedSol ?? DEFAULT_MAX_SWAP_SOL;

  if (!Number.isFinite(input.amountSol) || input.amountSol <= 0) {
    return {
      status: "block",
      requiresExplicitOverride: false,
      reasons: ["Swap amount must be greater than zero."]
    };
  }

  if (input.amountSol > maxSol) {
    status = "block";
    reasons.push(`Swap size ${input.amountSol} SOL exceeds the ${maxSol} SOL mobile safety cap.`);
  }

  if (input.slippageBps > 500) {
    status = status === "block" ? "block" : "warn";
    reasons.push(`Slippage tolerance ${(input.slippageBps / 100).toFixed(2)}% exceeds 5%.`);
  }

  if (input.priceImpactPct >= 10) {
    status = "block";
    reasons.push(`Estimated price impact is ${input.priceImpactPct.toFixed(2)}%, above the 10% hard cap.`);
  } else if (input.priceImpactPct >= 3) {
    status = status === "block" ? "block" : "warn";
    reasons.push(`Estimated price impact is ${input.priceImpactPct.toFixed(2)}%.`);
  }

  if (input.risk) {
    const hasMintActive = input.risk.flags.some((f) => f.code === "MINT_AUTHORITY_ACTIVE");
    const hasFreezeActive = input.risk.flags.some((f) => f.code === "FREEZE_AUTHORITY_ACTIVE");

    if (hasFreezeActive) {
      status = "block";
      reasons.push("Token freeze authority is active and can lock purchased tokens.");
    }
    if (hasMintActive) {
      status = status === "block" ? "block" : "warn";
      reasons.push("Token mint authority is active.");
    }
    if (input.risk.score >= 65) {
      status = status === "block" ? "block" : "warn";
      reasons.push(`High risk score (${input.risk.score}/100) detected for this pool.`);
    }
  }

  return {
    status,
    requiresExplicitOverride: status === "warn",
    reasons
  };
}

export function estimateFallbackSwapOutput(params: {
  inAmountLamports: bigint;
  inputPriceUsd: number;
  outputPriceUsd: number;
  outputDecimals: number;
  liquidityUsd: number;
}): { outAmountRaw: string; outAmountUi: number; priceImpactPct: number; swapUsdValue: number } {
  const inSol = Number(params.inAmountLamports) / 1e9;
  const swapUsdValue = inSol * params.inputPriceUsd;
  const sideDepth = params.liquidityUsd > 0 ? params.liquidityUsd / 2 : 0;
  const priceImpactPct =
    sideDepth > 0
      ? Math.min(99.9, Number(((swapUsdValue / (sideDepth + swapUsdValue)) * 100).toFixed(2)))
      : 15;
  const effectiveUsd = swapUsdValue * (1 - priceImpactPct / 100);
  const outAmountUi =
    params.outputPriceUsd > 0 ? effectiveUsd / params.outputPriceUsd : 0;
  const scale = 10 ** Math.min(9, Math.max(0, params.outputDecimals));
  const outAmountRaw = BigInt(Math.max(0, Math.floor(outAmountUi * scale))).toString();

  return {
    outAmountRaw,
    outAmountUi: Number(outAmountUi.toFixed(6)),
    priceImpactPct,
    swapUsdValue: Number(swapUsdValue.toFixed(4))
  };
}
