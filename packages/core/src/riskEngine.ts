import type { RiskBreakdown, RiskFlag, RiskTier, TokenSecurityMeta } from "./types.js";

export interface RiskEngineInput {
  liquidityUsd: number;
  fdvUsd: number | null;
  volume24hUsd: number;
  buys1h: number;
  sells1h: number;
  buys24h: number;
  sells24h: number;
  poolCreatedAt: string | null;
  solPriceUsd?: number;
  nowMs?: number;
  security?: Partial<TokenSecurityMeta>;
}

const DEFAULT_SOL_PRICE_USD = 150;

export function estimatePriceImpactPct(tradeUsd: number, reserveUsd: number): number {
  if (!Number.isFinite(tradeUsd) || tradeUsd <= 0) return 0;
  if (!Number.isFinite(reserveUsd) || reserveUsd <= 0) return 99.9;
  const sideDepth = reserveUsd / 2;
  const impact = (tradeUsd / (sideDepth + tradeUsd)) * 100;
  return Math.min(99.9, Math.max(0, Number(impact.toFixed(2))));
}

export function classifyRiskTier(score: number): RiskTier {
  if (score <= 34) return "safe";
  if (score <= 64) return "caution";
  return "high_risk";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function safeRatio(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  return Number((numerator / denominator).toFixed(2));
}

function buyShare(buys: number, sells: number): number | null {
  const total = buys + sells;
  if (total <= 0) return null;
  return Number((buys / total).toFixed(4));
}

/**
 * Computes a deterministic 0 to 100 Long-Tail Risk Score for a Solana pool or token.
 * Lower scores indicate deeper, more balanced markets; higher scores indicate elevated rug or slippage risk.
 */
export function computeLongTailRisk(input: RiskEngineInput): RiskBreakdown {
  const liquidityUsd = Math.max(0, Number.isFinite(input.liquidityUsd) ? input.liquidityUsd : 0);
  const fdvUsd =
    input.fdvUsd !== null && Number.isFinite(input.fdvUsd) && input.fdvUsd > 0
      ? input.fdvUsd
      : null;
  const volume24hUsd = Math.max(0, Number.isFinite(input.volume24hUsd) ? input.volume24hUsd : 0);
  const buys1h = Math.max(0, Math.floor(input.buys1h || 0));
  const sells1h = Math.max(0, Math.floor(input.sells1h || 0));
  const buys24h = Math.max(0, Math.floor(input.buys24h || 0));
  const sells24h = Math.max(0, Math.floor(input.sells24h || 0));
  const solPriceUsd =
    input.solPriceUsd && Number.isFinite(input.solPriceUsd) && input.solPriceUsd > 0
      ? input.solPriceUsd
      : DEFAULT_SOL_PRICE_USD;
  const nowMs = input.nowMs ?? Date.now();

  let poolAgeHours: number | null = null;
  if (input.poolCreatedAt) {
    const createdMs = Date.parse(input.poolCreatedAt);
    if (Number.isFinite(createdMs)) {
      poolAgeHours = Math.max(0, Number(((nowMs - createdMs) / 3_600_000).toFixed(1)));
    }
  }

  const fdvToLiquidityRatio =
    fdvUsd !== null && liquidityUsd > 0 ? safeRatio(fdvUsd, liquidityUsd) : null;
  const volumeToLiquidityRatio =
    liquidityUsd > 0 ? safeRatio(volume24hUsd, liquidityUsd) : null;
  const buyRatio1h = buyShare(buys1h, sells1h);
  const buyRatio24h = buyShare(buys24h, sells24h);
  const estimatedImpact1SolPct = estimatePriceImpactPct(solPriceUsd, liquidityUsd);

  const flags: RiskFlag[] = [];

  // 1. Liquidity depth (0 to 30 pts)
  let liquidityPoints = 0;
  if (liquidityUsd < 10_000) {
    liquidityPoints = 30;
    flags.push({
      code: "LOW_LIQUIDITY",
      label: "Low Liquidity",
      severity: "critical",
      detail: `Pool reserve is $${Math.round(liquidityUsd).toLocaleString("en-US")}, below the $10,000 depth threshold.`
    });
  } else if (liquidityUsd < 50_000) {
    liquidityPoints = 20;
    flags.push({
      code: "LOW_LIQUIDITY",
      label: "Thin Liquidity",
      severity: "warning",
      detail: `Pool reserve is $${Math.round(liquidityUsd).toLocaleString("en-US")}, leaving medium trades exposed to slippage.`
    });
  } else if (liquidityUsd < 250_000) {
    liquidityPoints = 8;
  }

  // 2. FDV to liquidity ratio (0 to 22 pts)
  let fdvRatioPoints = 0;
  if (fdvToLiquidityRatio !== null) {
    if (fdvToLiquidityRatio >= 100) {
      fdvRatioPoints = 22;
      flags.push({
        code: "EXTREME_FDV_RATIO",
        label: "Extreme FDV/Liq",
        severity: "critical",
        detail: `FDV is ${fdvToLiquidityRatio.toFixed(1)}x pool liquidity, indicating thin backing relative to valuation.`
      });
    } else if (fdvToLiquidityRatio >= 40) {
      fdvRatioPoints = 15;
      flags.push({
        code: "EXTREME_FDV_RATIO",
        label: "Elevated FDV/Liq",
        severity: "warning",
        detail: `FDV is ${fdvToLiquidityRatio.toFixed(1)}x pool liquidity, above the 40x caution mark.`
      });
    } else if (fdvToLiquidityRatio >= 15) {
      fdvRatioPoints = 7;
    }
  }

  // 3. Pool age (0 to 18 pts)
  let agePoints = 0;
  if (poolAgeHours !== null) {
    if (poolAgeHours < 6) {
      agePoints = 18;
      flags.push({
        code: "FRESH_POOL",
        label: "Fresh Pool",
        severity: "critical",
        detail: `Pool launched ${poolAgeHours.toFixed(1)} hours ago with limited trading history.`
      });
    } else if (poolAgeHours < 24) {
      agePoints = 13;
      flags.push({
        code: "FRESH_POOL",
        label: "New Pool",
        severity: "warning",
        detail: `Pool is ${poolAgeHours.toFixed(1)} hours old, under 24 hours since creation.`
      });
    } else if (poolAgeHours < 72) {
      agePoints = 6;
    }
  } else {
    agePoints = 5;
  }

  // 4. Buy vs sell transaction imbalance (0 to 15 pts)
  let imbalancePoints = 0;
  const total1h = buys1h + sells1h;
  const total24h = buys24h + sells24h;
  const sellShare1h = buyRatio1h !== null ? 1 - buyRatio1h : null;
  const sellShare24h = buyRatio24h !== null ? 1 - buyRatio24h : null;

  if (
    (sellShare1h !== null && total1h >= 10 && sellShare1h >= 0.65) ||
    (sellShare24h !== null && total24h >= 25 && sellShare24h >= 0.62)
  ) {
    imbalancePoints = 15;
    const dominantPct = Math.round(
      Math.max(
        sellShare1h !== null && total1h >= 10 ? sellShare1h : 0,
        sellShare24h !== null && total24h >= 25 ? sellShare24h : 0
      ) * 100
    );
    flags.push({
      code: "SELL_PRESSURE",
      label: "Sell Pressure",
      severity: "critical",
      detail: `Sells account for ${dominantPct}% of recent pool transactions.`
    });
  } else if (
    (sellShare1h !== null && total1h >= 10 && sellShare1h >= 0.56) ||
    (sellShare24h !== null && total24h >= 25 && sellShare24h >= 0.55)
  ) {
    imbalancePoints = 9;
    flags.push({
      code: "SELL_PRESSURE",
      label: "Net Selling",
      severity: "warning",
      detail: "Sell transactions outpace buys across recent pool windows."
    });
  } else if (total24h < 10) {
    imbalancePoints = 5;
  }

  // 5. Turnover & price impact (0 to 15 pts)
  let turnoverImpactPoints = 0;
  if (estimatedImpact1SolPct >= 5) {
    turnoverImpactPoints = 15;
    flags.push({
      code: "HIGH_PRICE_IMPACT",
      label: "High Impact",
      severity: "critical",
      detail: `A 1 SOL market buy moves price by an estimated ${estimatedImpact1SolPct.toFixed(2)}%.`
    });
  } else if (estimatedImpact1SolPct >= 2) {
    turnoverImpactPoints = 9;
    flags.push({
      code: "HIGH_PRICE_IMPACT",
      label: "Slippage Risk",
      severity: "warning",
      detail: `A 1 SOL swap carries an estimated ${estimatedImpact1SolPct.toFixed(2)}% pool price impact.`
    });
  } else if (volume24hUsd < 1_000 && liquidityUsd < 250_000) {
    turnoverImpactPoints = 10;
    flags.push({
      code: "STALE_VOLUME",
      label: "Stale Volume",
      severity: "warning",
      detail: "24h pool volume is under $1,000, making exit liquidity uncertain."
    });
  } else if (volumeToLiquidityRatio !== null && volumeToLiquidityRatio >= 35 && liquidityUsd < 150_000) {
    turnoverImpactPoints = 8;
  }

  // 6. Contract & holder concentration signals when available
  let contractPoints = 0;
  if (input.security) {
    if (input.security.mintAuthority === "yes") {
      contractPoints += 15;
      flags.push({
        code: "MINT_AUTHORITY_ACTIVE",
        label: "Mint Active",
        severity: "critical",
        detail: "Token mint authority is still enabled and can expand supply."
      });
    }
    if (input.security.freezeAuthority === "yes") {
      contractPoints += 15;
      flags.push({
        code: "FREEZE_AUTHORITY_ACTIVE",
        label: "Freeze Active",
        severity: "critical",
        detail: "Token freeze authority is enabled and can lock holder accounts."
      });
    }
    if (
      typeof input.security.top10HolderPct === "number" &&
      Number.isFinite(input.security.top10HolderPct) &&
      input.security.top10HolderPct >= 75 &&
      liquidityUsd < 1_000_000
    ) {
      contractPoints += 10;
      flags.push({
        code: "CONCENTRATED_HOLDERS",
        label: "Top 10 Heavy",
        severity: "warning",
        detail: `Top 10 wallets control ${input.security.top10HolderPct.toFixed(1)}% of token supply.`
      });
    }
  }

  // Positive signal for deep established markets
  const isEstablishedDepth =
    liquidityUsd >= 250_000 &&
    (poolAgeHours === null || poolAgeHours >= 168) &&
    input.security?.mintAuthority !== "yes" &&
    input.security?.freezeAuthority !== "yes";

  if (isEstablishedDepth) {
    flags.push({
      code: "VERIFIED_DEPTH",
      label: "Verified Depth",
      severity: "positive",
      detail: `Established liquidity above $250,000 with $${Math.round(liquidityUsd).toLocaleString("en-US")} in reserve.`
    });
  }

  const rawScore =
    liquidityPoints +
    fdvRatioPoints +
    agePoints +
    imbalancePoints +
    turnoverImpactPoints +
    contractPoints;

  const score = clamp(Math.round(rawScore), 0, 100);
  const tier = classifyRiskTier(score);

  return {
    score,
    tier,
    flags,
    metrics: {
      liquidityUsd,
      fdvUsd,
      fdvToLiquidityRatio,
      volume24hUsd,
      volumeToLiquidityRatio,
      poolAgeHours,
      buyRatio1h,
      buyRatio24h,
      buys24h,
      sells24h,
      estimatedImpact1SolPct
    },
    factors: {
      liquidityPoints,
      fdvRatioPoints,
      agePoints,
      imbalancePoints,
      turnoverImpactPoints,
      contractPoints
    }
  };
}
