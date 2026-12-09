import {
  SOL_MINT,
  estimateFallbackSwapOutput,
  evaluateSwapGuardrails,
  normalizeTokenDetail,
  type RawTokenPayload,
  type RiskBreakdown,
  type SwapQuoteResponse
} from "@seekerpulse/core";
import type { ProxyConfig } from "./config.js";
import type { CoinGeckoUpstreamClient, FetchLike } from "./upstream.js";

interface RawJupiterQuote {
  inputMint?: string;
  outputMint?: string;
  inAmount?: string;
  outAmount?: string;
  slippageBps?: number;
  priceImpactPct?: string | number;
  swapUsdValue?: string | number;
  routePlan?: Array<{ swapInfo?: { label?: string } }>;
}

export async function fetchSwapQuote(params: {
  inputMint: string;
  outputMint: string;
  amount: string;
  slippageBps: number;
  outputDecimalsHint?: number;
  riskHint?: RiskBreakdown;
  config: ProxyConfig;
  upstream: CoinGeckoUpstreamClient;
  fetchImpl?: FetchLike;
}): Promise<SwapQuoteResponse> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const inAmountLamports = BigInt(params.amount);
  const inAmountUi = Number(inAmountLamports) / 1e9;
  const fetchedAt = new Date().toISOString();

  // Attempt live Jupiter v1 quote first
  const jupUrl =
    `${params.config.jupiterQuoteBaseUrl}/quote` +
    `?inputMint=${encodeURIComponent(params.inputMint)}` +
    `&outputMint=${encodeURIComponent(params.outputMint)}` +
    `&amount=${encodeURIComponent(params.amount)}` +
    `&slippageBps=${encodeURIComponent(String(params.slippageBps))}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.config.requestTimeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(jupUrl, {
        method: "GET",
        headers: { accept: "application/json" },
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.ok) {
      const quote = (await response.json()) as RawJupiterQuote;
      if (quote.outAmount) {
        const decimals = params.outputDecimalsHint ?? 6;
        const outAmountUi = Number(quote.outAmount) / 10 ** decimals;
        const rawImpact = Number(quote.priceImpactPct ?? 0);
        // Jupiter returns priceImpactPct as a decimal fraction (0.001 = 0.1%)
        const priceImpactPct = Number.isFinite(rawImpact)
          ? Number((Math.abs(rawImpact) * 100).toFixed(4))
          : 0;
        const routeLabels = (quote.routePlan ?? [])
          .map((step) => step.swapInfo?.label)
          .filter((label): label is string => Boolean(label));
        const routeLabel =
          routeLabels.length > 0 ? Array.from(new Set(routeLabels)).join(" + ") : "Jupiter Router";
        const swapUsdValue =
          quote.swapUsdValue !== undefined && Number.isFinite(Number(quote.swapUsdValue))
            ? Number(Number(quote.swapUsdValue).toFixed(4))
            : null;

        const guardrail = evaluateSwapGuardrails({
          amountSol: inAmountUi,
          priceImpactPct,
          slippageBps: params.slippageBps,
          risk: params.riskHint
        });

        return {
          inputMint: quote.inputMint ?? params.inputMint,
          outputMint: quote.outputMint ?? params.outputMint,
          inAmount: quote.inAmount ?? params.amount,
          outAmount: quote.outAmount,
          inAmountUi: Number(inAmountUi.toFixed(6)),
          outAmountUi: Number(outAmountUi.toFixed(6)),
          slippageBps: quote.slippageBps ?? params.slippageBps,
          priceImpactPct,
          routeLabel,
          source: "jupiter-v1",
          swapUsdValue,
          guardrail,
          fetchedAt
        };
      }
    }
  } catch {
    // Gracefully degrade to live CoinGecko/GeckoTerminal pool price estimate below
  }

  // Fallback: compute live pool price estimate from CoinGecko/GeckoTerminal
  const [inputTokenRes, outputTokenRes] = await Promise.all([
    params.upstream.fetchOnchain<RawTokenPayload>(
      `/networks/solana/tokens/${encodeURIComponent(params.inputMint || SOL_MINT)}?include=top_pools`
    ),
    params.upstream.fetchOnchain<RawTokenPayload>(
      `/networks/solana/tokens/${encodeURIComponent(params.outputMint)}?include=top_pools`
    )
  ]);

  const inputToken = normalizeTokenDetail({
    tokenPayload: inputTokenRes.data,
    meta: inputTokenRes.meta
  });
  const outputToken = normalizeTokenDetail({
    tokenPayload: outputTokenRes.data,
    meta: outputTokenRes.meta
  });

  const estimate = estimateFallbackSwapOutput({
    inAmountLamports,
    inputPriceUsd: inputToken.priceUsd || 150,
    outputPriceUsd: outputToken.priceUsd,
    outputDecimals: outputToken.decimals,
    liquidityUsd: outputToken.totalLiquidityUsd
  });

  const guardrail = evaluateSwapGuardrails({
    amountSol: inAmountUi,
    priceImpactPct: estimate.priceImpactPct,
    slippageBps: params.slippageBps,
    risk: params.riskHint ?? outputToken.risk
  });

  return {
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    inAmount: params.amount,
    outAmount: estimate.outAmountRaw,
    inAmountUi: Number(inAmountUi.toFixed(6)),
    outAmountUi: estimate.outAmountUi,
    slippageBps: params.slippageBps,
    priceImpactPct: estimate.priceImpactPct,
    routeLabel: outputToken.topPool?.dexId
      ? `${outputToken.topPool.dexId} pool estimate`
      : "CoinGecko pool estimate",
    source: "pool-price-estimate",
    swapUsdValue: estimate.swapUsdValue,
    guardrail,
    fetchedAt
  };
}
