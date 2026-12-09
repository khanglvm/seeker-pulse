import { describe, expect, it } from "vitest";
import {
  classifyRiskTier,
  computeLongTailRisk,
  estimatePriceImpactPct
} from "../src/riskEngine.js";

const NOW_MS = Date.parse("2026-12-10T00:00:00Z");

describe("computeLongTailRisk", () => {
  it("scores deep, mature, balanced pools as Safe with VERIFIED_DEPTH", () => {
    const res = computeLongTailRisk({
      liquidityUsd: 3_250_000,
      fdvUsd: 12_000_000,
      volume24hUsd: 2_600_000,
      buys1h: 420,
      sells1h: 390,
      buys24h: 8100,
      sells24h: 7900,
      poolCreatedAt: "2024-03-10T00:00:00Z",
      nowMs: NOW_MS,
      security: {
        mintAuthority: "no",
        freezeAuthority: "no",
        top10HolderPct: 42
      }
    });

    expect(res.score).toBeLessThanOrEqual(34);
    expect(res.tier).toBe("safe");
    expect(res.flags.map((f) => f.code)).toContain("VERIFIED_DEPTH");
    expect(res.metrics.estimatedImpact1SolPct).toBeLessThan(0.1);
  });

  it("flags micro-liquidity, extreme FDV ratio, fresh pool, and heavy sell pressure as High Risk", () => {
    const res = computeLongTailRisk({
      liquidityUsd: 4_500,
      fdvUsd: 900_000,
      volume24hUsd: 42_000,
      buys1h: 12,
      sells1h: 48,
      buys24h: 30,
      sells24h: 110,
      poolCreatedAt: "2026-12-09T22:00:00Z",
      nowMs: NOW_MS,
      solPriceUsd: 150
    });

    expect(res.tier).toBe("high_risk");
    expect(res.score).toBeGreaterThanOrEqual(80);
    const codes = res.flags.map((f) => f.code);
    expect(codes).toContain("LOW_LIQUIDITY");
    expect(codes).toContain("EXTREME_FDV_RATIO");
    expect(codes).toContain("FRESH_POOL");
    expect(codes).toContain("SELL_PRESSURE");
    expect(codes).toContain("HIGH_PRICE_IMPACT");
  });

  it("penalizes active mint authority, active freeze authority, and concentrated holders", () => {
    const res = computeLongTailRisk({
      liquidityUsd: 120_000,
      fdvUsd: 1_200_000,
      volume24hUsd: 80_000,
      buys1h: 50,
      sells1h: 45,
      buys24h: 600,
      sells24h: 580,
      poolCreatedAt: "2026-11-01T00:00:00Z",
      nowMs: NOW_MS,
      security: {
        mintAuthority: "yes",
        freezeAuthority: "yes",
        top10HolderPct: 86
      }
    });

    const codes = res.flags.map((f) => f.code);
    expect(codes).toContain("MINT_AUTHORITY_ACTIVE");
    expect(codes).toContain("FREEZE_AUTHORITY_ACTIVE");
    expect(codes).toContain("CONCENTRATED_HOLDERS");
    expect(res.factors.contractPoints).toBe(40);
    expect(res.tier).toBe("caution");
  });

  it("handles zero liquidity and null timestamps safely without NaN", () => {
    const res = computeLongTailRisk({
      liquidityUsd: 0,
      fdvUsd: null,
      volume24hUsd: 0,
      buys1h: 0,
      sells1h: 0,
      buys24h: 0,
      sells24h: 0,
      poolCreatedAt: null,
      nowMs: NOW_MS
    });

    expect(Number.isFinite(res.score)).toBe(true);
    expect(res.score).toBeGreaterThanOrEqual(50);
    expect(res.metrics.fdvToLiquidityRatio).toBeNull();
    expect(res.metrics.estimatedImpact1SolPct).toBe(99.9);
  });

  it("classifies risk tiers and estimates price impact accurately", () => {
    expect(classifyRiskTier(0)).toBe("safe");
    expect(classifyRiskTier(34)).toBe("safe");
    expect(classifyRiskTier(35)).toBe("caution");
    expect(classifyRiskTier(64)).toBe("caution");
    expect(classifyRiskTier(65)).toBe("high_risk");
    expect(estimatePriceImpactPct(150, 3000)).toBeCloseTo(9.09, 1);
    expect(estimatePriceImpactPct(0, 10000)).toBe(0);
  });
});
