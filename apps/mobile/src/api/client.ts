import {
  SOL_MINT,
  estimateFallbackSwapOutput,
  evaluateSwapGuardrails,
  normalizePoolsResponse,
  normalizeTokenDetail,
  type LongTailPoolItem,
  type RawOhlcvPayload,
  type RawPoolsPayload,
  type RawTokenInfoPayload,
  type RawTokenPayload,
  type RiskTier,
  type SwapQuoteResponse,
  type TokenDetailResponse
} from "@seekerpulse/core";

export interface ProxyHealthResponse {
  status: string;
  service: string;
  provider: string;
  plan: string;
  keyConfigured: boolean;
  zeroKeyInApk: boolean;
}

export interface TrendingResponse {
  mode: "trending" | "new";
  count: number;
  pools: LongTailPoolItem[];
  source: "proxy" | "public-fallback";
}

const DEFAULT_PROXY_URL =
  process.env.EXPO_PUBLIC_PROXY_URL?.replace(/\/+$/, "") || "http://10.0.2.2:8787";
const GECKO_PUBLIC_BASE = "https://api.geckoterminal.com/api/v2";
const JUPITER_PUBLIC_BASE = "https://lite-api.jup.ag/swap/v1";

async function fetchWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export class SeekerPulseApiClient {
  private proxyBaseUrl: string;

  constructor(proxyBaseUrl = DEFAULT_PROXY_URL) {
    this.proxyBaseUrl = proxyBaseUrl.replace(/\/+$/, "");
  }

  public getProxyUrl(): string {
    return this.proxyBaseUrl;
  }

  public setProxyUrl(nextUrl: string): void {
    this.proxyBaseUrl = nextUrl.trim().replace(/\/+$/, "");
  }

  public async checkHealth(): Promise<ProxyHealthResponse | null> {
    if (!this.proxyBaseUrl) return null;
    try {
      return await fetchWithTimeout<ProxyHealthResponse>(`${this.proxyBaseUrl}/health`, 4000);
    } catch {
      return null;
    }
  }

  public async getTrendingPools(params?: {
    mode?: "trending" | "new";
    filter?: "all" | RiskTier;
    query?: string;
    limit?: number;
  }): Promise<TrendingResponse> {
    const mode = params?.mode ?? "trending";
    const filter = params?.filter ?? "all";
    const query = params?.query?.trim() ?? "";
    const limit = params?.limit ?? 20;

    if (this.proxyBaseUrl) {
      try {
        const qs = new URLSearchParams({
          mode,
          filter,
          limit: String(limit)
        });
        if (query) qs.set("q", query);
        const data = await fetchWithTimeout<{
          mode: "trending" | "new";
          count: number;
          pools: LongTailPoolItem[];
        }>(`${this.proxyBaseUrl}/api/longtail/trending?${qs.toString()}`, 5000);
        return { ...data, source: "proxy" };
      } catch {
        // Fall back to direct public GeckoTerminal endpoint if local proxy is offline
      }
    }

    const endpoint = mode === "new" ? "new_pools" : "trending_pools";
    const raw = await fetchWithTimeout<RawPoolsPayload>(
      `${GECKO_PUBLIC_BASE}/networks/solana/${endpoint}?include=base_token,quote_token&page=1`
    );
    let pools = normalizePoolsResponse(raw);
    if (filter !== "all") {
      pools = pools.filter((p) => p.risk.tier === filter);
    }
    if (query) {
      const q = query.toLowerCase();
      pools = pools.filter(
        (p) =>
          p.baseSymbol.toLowerCase().includes(q) ||
          p.baseName.toLowerCase().includes(q) ||
          p.baseTokenMint.toLowerCase().includes(q)
      );
    }
    const sliced = pools.slice(0, limit);
    return { mode, count: sliced.length, pools: sliced, source: "public-fallback" };
  }

  public async getTokenDetail(mint: string): Promise<TokenDetailResponse> {
    if (this.proxyBaseUrl) {
      try {
        return await fetchWithTimeout<TokenDetailResponse>(
          `${this.proxyBaseUrl}/api/token/${encodeURIComponent(mint)}`,
          6000
        );
      } catch {
        // Fall back to public GeckoTerminal endpoint
      }
    }

    const tokenPayload = await fetchWithTimeout<RawTokenPayload>(
      `${GECKO_PUBLIC_BASE}/networks/solana/tokens/${encodeURIComponent(mint)}?include=top_pools`
    );
    const topPoolAddress = tokenPayload.included?.find((i) => i.type === "pool")?.attributes
      ?.address;

    const [infoPayload, ohlcvPayload] = await Promise.all([
      fetchWithTimeout<RawTokenInfoPayload>(
        `${GECKO_PUBLIC_BASE}/networks/solana/tokens/${encodeURIComponent(mint)}/info`
      ).catch(() => null),
      typeof topPoolAddress === "string"
        ? fetchWithTimeout<RawOhlcvPayload>(
            `${GECKO_PUBLIC_BASE}/networks/solana/pools/${encodeURIComponent(topPoolAddress)}/ohlcv/hour?aggregate=1&limit=24`
          ).catch(() => null)
        : Promise.resolve(null)
    ]);

    return normalizeTokenDetail({
      tokenPayload,
      infoPayload,
      ohlcvPayload,
      meta: {
        provider: "geckoterminal-public",
        plan: "public",
        fallbackUsed: true,
        cached: false,
        fetchedAt: new Date().toISOString()
      }
    });
  }

  public async getSwapQuote(params: {
    outputMint: string;
    amountSol: number;
    outputDecimals: number;
    outputPriceUsd: number;
    liquidityUsd: number;
    slippageBps?: number;
  }): Promise<SwapQuoteResponse> {
    const lamports = BigInt(Math.max(1, Math.round(params.amountSol * 1e9))).toString();
    const slippageBps = params.slippageBps ?? 50;

    if (this.proxyBaseUrl) {
      try {
        const qs = new URLSearchParams({
          inputMint: SOL_MINT,
          outputMint: params.outputMint,
          amount: lamports,
          slippageBps: String(slippageBps),
          outputDecimals: String(params.outputDecimals)
        });
        return await fetchWithTimeout<SwapQuoteResponse>(
          `${this.proxyBaseUrl}/api/swap/quote?${qs.toString()}`,
          5000
        );
      } catch {
        // Fall back to direct public Jupiter quote or local constant-product estimate
      }
    }

    try {
      const qs = new URLSearchParams({
        inputMint: SOL_MINT,
        outputMint: params.outputMint,
        amount: lamports,
        slippageBps: String(slippageBps)
      });
      const raw = await fetchWithTimeout<{
        outAmount?: string;
        priceImpactPct?: string;
        swapUsdValue?: string;
        routePlan?: Array<{ swapInfo?: { label?: string } }>;
      }>(`${JUPITER_PUBLIC_BASE}/quote?${qs.toString()}`, 5000);

      if (raw.outAmount) {
        const outAmountUi = Number(raw.outAmount) / 10 ** params.outputDecimals;
        const priceImpactPct = Number((Math.abs(Number(raw.priceImpactPct ?? 0)) * 100).toFixed(4));
        const routeLabel =
          raw.routePlan?.map((r) => r.swapInfo?.label).filter(Boolean).join(" + ") ||
          "Jupiter Router";
        return {
          inputMint: SOL_MINT,
          outputMint: params.outputMint,
          inAmount: lamports,
          outAmount: raw.outAmount,
          inAmountUi: params.amountSol,
          outAmountUi: Number(outAmountUi.toFixed(6)),
          slippageBps,
          priceImpactPct,
          routeLabel,
          source: "jupiter-v1",
          swapUsdValue: raw.swapUsdValue ? Number(raw.swapUsdValue) : null,
          guardrail: evaluateSwapGuardrails({
            amountSol: params.amountSol,
            priceImpactPct,
            slippageBps
          }),
          fetchedAt: new Date().toISOString()
        };
      }
    } catch {
      // Fall through to local estimate
    }

    const est = estimateFallbackSwapOutput({
      inAmountLamports: BigInt(lamports),
      inputPriceUsd: 150,
      outputPriceUsd: params.outputPriceUsd,
      outputDecimals: params.outputDecimals,
      liquidityUsd: params.liquidityUsd
    });

    return {
      inputMint: SOL_MINT,
      outputMint: params.outputMint,
      inAmount: lamports,
      outAmount: est.outAmountRaw,
      inAmountUi: params.amountSol,
      outAmountUi: est.outAmountUi,
      slippageBps,
      priceImpactPct: est.priceImpactPct,
      routeLabel: "Pool reserve estimate",
      source: "pool-price-estimate",
      swapUsdValue: est.swapUsdValue,
      guardrail: evaluateSwapGuardrails({
        amountSol: params.amountSol,
        priceImpactPct: est.priceImpactPct,
        slippageBps
      }),
      fetchedAt: new Date().toISOString()
    };
  }
}
