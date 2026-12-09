export type RiskTier = "safe" | "caution" | "high_risk";

export type RiskFlagCode =
  | "LOW_LIQUIDITY"
  | "EXTREME_FDV_RATIO"
  | "SELL_PRESSURE"
  | "FRESH_POOL"
  | "VERIFIED_DEPTH"
  | "HIGH_PRICE_IMPACT"
  | "STALE_VOLUME"
  | "MINT_AUTHORITY_ACTIVE"
  | "FREEZE_AUTHORITY_ACTIVE"
  | "CONCENTRATED_HOLDERS";

export type RiskSeverity = "positive" | "warning" | "critical";

export interface RiskFlag {
  code: RiskFlagCode;
  label: string;
  severity: RiskSeverity;
  detail: string;
}

export interface RiskBreakdown {
  score: number;
  tier: RiskTier;
  flags: RiskFlag[];
  metrics: {
    liquidityUsd: number;
    fdvUsd: number | null;
    fdvToLiquidityRatio: number | null;
    volume24hUsd: number;
    volumeToLiquidityRatio: number | null;
    poolAgeHours: number | null;
    buyRatio1h: number | null;
    buyRatio24h: number | null;
    buys24h: number;
    sells24h: number;
    estimatedImpact1SolPct: number;
  };
  factors: {
    liquidityPoints: number;
    fdvRatioPoints: number;
    agePoints: number;
    imbalancePoints: number;
    turnoverImpactPoints: number;
    contractPoints: number;
  };
}

export interface OhlcvCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TokenSecurityMeta {
  mintAuthority: "yes" | "no" | "unknown";
  freezeAuthority: "yes" | "no" | "unknown";
  isHoneypot: "yes" | "no" | "unknown";
  gtScore: number | null;
  gtVerified: boolean;
  holdersCount: number | null;
  top10HolderPct: number | null;
  developerHoldingPct: number | null;
  websites: string[];
  twitterHandle: string | null;
  telegramHandle: string | null;
}

export interface LongTailPoolItem {
  poolAddress: string;
  poolName: string;
  dexId: string;
  baseTokenMint: string;
  baseSymbol: string;
  baseName: string;
  baseImageUrl: string | null;
  quoteTokenMint: string;
  quoteSymbol: string;
  priceUsd: number;
  priceChange5mPct: number;
  priceChange1hPct: number;
  priceChange6hPct: number;
  priceChange24hPct: number;
  liquidityUsd: number;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  volume1hUsd: number;
  volume24hUsd: number;
  buys1h: number;
  sells1h: number;
  buys24h: number;
  sells24h: number;
  poolCreatedAt: string | null;
  sparkline: number[];
  risk: RiskBreakdown;
}

export interface TokenDetailResponse {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  priceUsd: number;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  totalLiquidityUsd: number;
  volume24hUsd: number;
  topPool: LongTailPoolItem | null;
  pools: LongTailPoolItem[];
  security: TokenSecurityMeta;
  ohlcv: OhlcvCandle[];
  risk: RiskBreakdown;
  meta: UpstreamMeta;
}

export interface UpstreamMeta {
  provider: "coingecko-pro" | "coingecko-demo" | "geckoterminal-public";
  plan: "analyst" | "demo" | "public";
  fallbackUsed: boolean;
  cached: boolean;
  fetchedAt: string;
}

export interface SwapQuoteResponse {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  inAmountUi: number;
  outAmountUi: number;
  slippageBps: number;
  priceImpactPct: number;
  routeLabel: string;
  source: "jupiter-v1" | "pool-price-estimate";
  swapUsdValue: number | null;
  guardrail: SwapGuardrailVerdict;
  fetchedAt: string;
}

export interface SwapGuardrailVerdict {
  status: "allow" | "warn" | "block";
  requiresExplicitOverride: boolean;
  reasons: string[];
}

export type ParsedMintSource =
  | "raw_base58"
  | "solana_pay_spl_token"
  | "solana_uri_direct"
  | "dexscreener_url"
  | "geckoterminal_url"
  | "coingecko_url"
  | "jupiter_url"
  | "pumpfun_url"
  | "birdeye_url"
  | "solscan_url"
  | "seekerpulse_deep_link";

export interface ParsedMintResult {
  valid: boolean;
  mint: string | null;
  kind: "token" | "pool" | "unknown";
  source: ParsedMintSource | null;
  amountSol?: number;
  error?: string;
}
