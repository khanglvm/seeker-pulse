import { describe, expect, it } from "vitest";
import {
  estimateFallbackSwapOutput,
  evaluateSwapGuardrails
} from "../src/swapGuardrails.js";

describe("MWA swap guardrails", () => {
  it("allows normal low-impact swaps on safe pools", () => {
    const verdict = evaluateSwapGuardrails({
      amountSol: 0.5,
      priceImpactPct: 0.4,
      slippageBps: 50,
      risk: { score: 15, tier: "safe", flags: [] }
    });
    expect(verdict.status).toBe("allow");
    expect(verdict.requiresExplicitOverride).toBe(false);
    expect(verdict.reasons).toHaveLength(0);
  });

  it("requires explicit override on high-risk pools or elevated impact", () => {
    const verdict = evaluateSwapGuardrails({
      amountSol: 1.0,
      priceImpactPct: 4.2,
      slippageBps: 100,
      risk: { score: 74, tier: "high_risk", flags: [] }
    });
    expect(verdict.status).toBe("warn");
    expect(verdict.requiresExplicitOverride).toBe(true);
    expect(verdict.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it("blocks swaps when price impact >= 10%, amount exceeds safety cap, or freeze authority is active", () => {
    expect(
      evaluateSwapGuardrails({
        amountSol: 1.0,
        priceImpactPct: 12.5,
        slippageBps: 50
      }).status
    ).toBe("block");

    expect(
      evaluateSwapGuardrails({
        amountSol: 25,
        priceImpactPct: 0.5,
        slippageBps: 50
      }).status
    ).toBe("block");

    expect(
      evaluateSwapGuardrails({
        amountSol: 0.1,
        priceImpactPct: 0.2,
        slippageBps: 50,
        risk: {
          score: 45,
          tier: "caution",
          flags: [
            {
              code: "FREEZE_AUTHORITY_ACTIVE",
              label: "Freeze Active",
              severity: "critical",
              detail: "Freeze authority enabled."
            }
          ]
        }
      }).status
    ).toBe("block");
  });

  it("computes deterministic pool fallback output when Jupiter is unavailable", () => {
    const out = estimateFallbackSwapOutput({
      inAmountLamports: 100_000_000n, // 0.1 SOL
      inputPriceUsd: 150,
      outputPriceUsd: 0.2,
      outputDecimals: 6,
      liquidityUsd: 300_000
    });

    expect(out.swapUsdValue).toBeCloseTo(15, 2);
    expect(out.priceImpactPct).toBeLessThan(0.1);
    expect(out.outAmountUi).toBeGreaterThan(74);
    expect(BigInt(out.outAmountRaw)).toBeGreaterThan(74_000_000n);
  });
});
