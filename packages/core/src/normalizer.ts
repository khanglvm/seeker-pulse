import { computeLongTailRisk } from "./riskEngine.js";
import type {
  LongTailPoolItem,
  OhlcvCandle,
  TokenDetailResponse,
  TokenSecurityMeta,
  UpstreamMeta
} from "./types.js";

export interface RawJsonApiResource {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: { id: string; type: string } | Array<{ id: string; type: string }> | null }>;
}

export interface RawPoolsPayload {
  data?: RawJsonApiResource[];
  included?: RawJsonApiResource[];
}

export interface RawTokenPayload {
  data?: RawJsonApiResource;
  included?: RawJsonApiResource[];
}

export interface RawTokenInfoPayload {
  data?: RawJsonApiResource;
}

export interface RawOhlcvPayload {
  data?: {
    attributes?: {
      ohlcv_list?: number[][];
    };
  };
}

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toStringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function stripNetworkPrefix(id: string | undefined): string {
  if (!id) return "";
  const idx = id.indexOf("_");
  return idx >= 0 ? id.slice(idx + 1) : id;
}

function parseAuthority(value: unknown): "yes" | "no" | "unknown" {
  if (value === "yes" || value === true) return "yes";
  if (value === "no" || value === false) return "no";
  return "unknown";
}

function buildSparklineFromChanges(
  priceUsd: number,
  m5: number,
  h1: number,
  h6: number,
  h24: number
): number[] {
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
    return [1, 1, 1, 1, 1, 1];
  }
  const back = (pct: number): number => {
    const factor = 1 + pct / 100;
    if (!Number.isFinite(factor) || factor <= 0.01) return priceUsd;
    return priceUsd / factor;
  };
  const p24 = back(h24);
  const p6 = back(h6);
  const p1 = back(h1);
  const p5 = back(m5);
  const mid12 = (p24 + p6) / 2;
  const mid3 = (p6 + p1) / 2;
  return [p24, mid12, p6, mid3, p1, p5, priceUsd].map((v) =>
    Number(v.toPrecision(6))
  );
}

function splitPairName(name: string): { base: string; quote: string } {
  const parts = name.split("/").map((part) => part.trim());
  return {
    base: parts[0] || "UNKNOWN",
    quote: parts[1] || "SOL"
  };
}

export function normalizeSecurityMeta(rawInfo?: RawTokenInfoPayload | null): TokenSecurityMeta {
  const attrs = rawInfo?.data?.attributes ?? {};
  const holders = (attrs.holders as Record<string, unknown> | undefined) ?? {};
  const dist = (holders.distribution_percentage as Record<string, unknown> | undefined) ?? {};
  const websites = Array.isArray(attrs.websites)
    ? attrs.websites.filter((w): w is string => typeof w === "string" && w.trim() !== "")
    : [];

  return {
    mintAuthority: parseAuthority(attrs.mint_authority),
    freezeAuthority: parseAuthority(attrs.freeze_authority),
    isHoneypot: parseAuthority(attrs.is_honeypot),
    gtScore: toNullableNumber(attrs.gt_score),
    gtVerified: Boolean(attrs.gt_verified),
    holdersCount: toNullableNumber(holders.count),
    top10HolderPct: toNullableNumber(dist.top_10),
    developerHoldingPct: toNullableNumber(attrs.developer_holding_percentage),
    websites,
    twitterHandle: toStringOrNull(attrs.twitter_handle),
    telegramHandle: toStringOrNull(attrs.telegram_handle)
  };
}

export function normalizeOhlcv(raw?: RawOhlcvPayload | null): OhlcvCandle[] {
  const rows = raw?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row): row is number[] => Array.isArray(row) && row.length >= 6)
    .map((row) => ({
      timestamp: toNumber(row[0]),
      open: toNumber(row[1]),
      high: toNumber(row[2]),
      low: toNumber(row[3]),
      close: toNumber(row[4]),
      volume: toNumber(row[5])
    }))
    .filter((c) => c.timestamp > 0 && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp);
}

export function normalizePoolResource(
  pool: RawJsonApiResource,
  includedById: Map<string, RawJsonApiResource>,
  options?: { nowMs?: number; solPriceUsd?: number; security?: Partial<TokenSecurityMeta> }
): LongTailPoolItem {
  const attrs = pool.attributes ?? {};
  const rels = pool.relationships ?? {};

  const baseRel = !Array.isArray(rels.base_token?.data) ? rels.base_token?.data : undefined;
  const quoteRel = !Array.isArray(rels.quote_token?.data) ? rels.quote_token?.data : undefined;
  const dexRel = !Array.isArray(rels.dex?.data) ? rels.dex?.data : undefined;

  const baseIncluded = baseRel?.id ? includedById.get(baseRel.id) : undefined;
  const quoteIncluded = quoteRel?.id ? includedById.get(quoteRel.id) : undefined;

  const poolName = toStringOrNull(attrs.name) ?? "UNKNOWN / SOL";
  const parsedPair = splitPairName(poolName);

  const baseAttrs = baseIncluded?.attributes ?? {};
  const quoteAttrs = quoteIncluded?.attributes ?? {};

  const baseTokenMint =
    toStringOrNull(baseAttrs.address) ?? stripNetworkPrefix(baseRel?.id);
  const quoteTokenMint =
    toStringOrNull(quoteAttrs.address) ?? stripNetworkPrefix(quoteRel?.id);

  const priceUsd = toNumber(attrs.base_token_price_usd, 0);
  const quotePriceUsd = toNumber(attrs.quote_token_price_usd, 0);
  const solPriceUsd =
    options?.solPriceUsd ??
    (parsedPair.quote.toUpperCase() === "SOL" && quotePriceUsd > 10 ? quotePriceUsd : undefined);

  const changes = (attrs.price_change_percentage as Record<string, unknown> | undefined) ?? {};
  const priceChange5mPct = toNumber(changes.m5, 0);
  const priceChange1hPct = toNumber(changes.h1, 0);
  const priceChange6hPct = toNumber(changes.h6, 0);
  const priceChange24hPct = toNumber(changes.h24, 0);

  const volumes = (attrs.volume_usd as Record<string, unknown> | undefined) ?? {};
  const volume1hUsd = toNumber(volumes.h1, 0);
  const volume24hUsd = toNumber(volumes.h24, 0);

  const txns = (attrs.transactions as Record<string, Record<string, unknown>> | undefined) ?? {};
  const buys1h = toNumber(txns.h1?.buys, 0);
  const sells1h = toNumber(txns.h1?.sells, 0);
  const buys24h = toNumber(txns.h24?.buys, 0);
  const sells24h = toNumber(txns.h24?.sells, 0);

  const liquidityUsd = toNumber(attrs.reserve_in_usd, 0);
  const fdvUsd = toNullableNumber(attrs.fdv_usd);
  const marketCapUsd = toNullableNumber(attrs.market_cap_usd);
  const poolCreatedAt = toStringOrNull(attrs.pool_created_at);

  const risk = computeLongTailRisk({
    liquidityUsd,
    fdvUsd,
    volume24hUsd,
    buys1h,
    sells1h,
    buys24h,
    sells24h,
    poolCreatedAt,
    solPriceUsd,
    nowMs: options?.nowMs,
    security: options?.security
  });

  const baseSymbol = toStringOrNull(baseAttrs.symbol) ?? parsedPair.base;
  const baseName = toStringOrNull(baseAttrs.name) ?? baseSymbol;
  const quoteSymbol = toStringOrNull(quoteAttrs.symbol) ?? parsedPair.quote;

  return {
    poolAddress: toStringOrNull(attrs.address) ?? stripNetworkPrefix(pool.id),
    poolName,
    dexId: dexRel?.id ?? "solana-dex",
    baseTokenMint,
    baseSymbol,
    baseName,
    baseImageUrl: toStringOrNull(baseAttrs.image_url),
    quoteTokenMint,
    quoteSymbol,
    priceUsd,
    priceChange5mPct,
    priceChange1hPct,
    priceChange6hPct,
    priceChange24hPct,
    liquidityUsd,
    fdvUsd,
    marketCapUsd,
    volume1hUsd,
    volume24hUsd,
    buys1h,
    sells1h,
    buys24h,
    sells24h,
    poolCreatedAt,
    sparkline: buildSparklineFromChanges(
      priceUsd,
      priceChange5mPct,
      priceChange1hPct,
      priceChange6hPct,
      priceChange24hPct
    ),
    risk
  };
}

export function normalizePoolsResponse(
  payload: RawPoolsPayload,
  options?: { nowMs?: number }
): LongTailPoolItem[] {
  const includedById = new Map<string, RawJsonApiResource>();
  for (const item of payload.included ?? []) {
    includedById.set(item.id, item);
  }
  const pools = payload.data ?? [];
  return pools
    .map((pool) => normalizePoolResource(pool, includedById, options))
    .filter((item) => item.poolAddress !== "" && item.baseTokenMint !== "");
}

export function normalizeTokenDetail(params: {
  tokenPayload: RawTokenPayload;
  infoPayload?: RawTokenInfoPayload | null;
  ohlcvPayload?: RawOhlcvPayload | null;
  meta: UpstreamMeta;
  nowMs?: number;
}): TokenDetailResponse {
  const tokenRes = params.tokenPayload.data;
  if (!tokenRes) {
    throw new Error("Token payload missing data object.");
  }

  const attrs = tokenRes.attributes ?? {};
  const mint = toStringOrNull(attrs.address) ?? stripNetworkPrefix(tokenRes.id);
  const symbol = toStringOrNull(attrs.symbol) ?? "UNKNOWN";
  const name = toStringOrNull(attrs.name) ?? symbol;
  const decimals = Math.max(0, Math.round(toNumber(attrs.decimals, 6)));
  const imageUrl = toStringOrNull(attrs.image_url);
  const coingeckoCoinId = toStringOrNull(attrs.coingecko_coin_id);
  const priceUsd = toNumber(attrs.price_usd, 0);
  const fdvUsd = toNullableNumber(attrs.fdv_usd);
  const marketCapUsd = toNullableNumber(attrs.market_cap_usd);
  const totalLiquidityUsd = toNumber(attrs.total_reserve_in_usd, 0);
  const volumes = (attrs.volume_usd as Record<string, unknown> | undefined) ?? {};
  const volume24hUsd = toNumber(volumes.h24, 0);

  const security = normalizeSecurityMeta(params.infoPayload);
  const ohlcv = normalizeOhlcv(params.ohlcvPayload);

  const includedById = new Map<string, RawJsonApiResource>();
  includedById.set(tokenRes.id, tokenRes);
  for (const inc of params.tokenPayload.included ?? []) {
    includedById.set(inc.id, inc);
  }

  const rawPools = (params.tokenPayload.included ?? []).filter((inc) => inc.type === "pool");
  const pools = rawPools
    .map((pool) =>
      normalizePoolResource(pool, includedById, {
        nowMs: params.nowMs,
        security
      })
    )
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);

  const topPool = pools[0] ?? null;

  const risk = topPool
    ? computeLongTailRisk({
        liquidityUsd: Math.max(topPool.liquidityUsd, totalLiquidityUsd),
        fdvUsd: fdvUsd ?? topPool.fdvUsd,
        volume24hUsd: Math.max(volume24hUsd, topPool.volume24hUsd),
        buys1h: topPool.buys1h,
        sells1h: topPool.sells1h,
        buys24h: topPool.buys24h,
        sells24h: topPool.sells24h,
        poolCreatedAt: topPool.poolCreatedAt,
        nowMs: params.nowMs,
        security
      })
    : computeLongTailRisk({
        liquidityUsd: totalLiquidityUsd,
        fdvUsd,
        volume24hUsd,
        buys1h: 0,
        sells1h: 0,
        buys24h: 0,
        sells24h: 0,
        poolCreatedAt: null,
        nowMs: params.nowMs,
        security
      });

  return {
    mint,
    symbol,
    name,
    decimals,
    imageUrl,
    coingeckoCoinId,
    priceUsd: priceUsd || topPool?.priceUsd || 0,
    fdvUsd,
    marketCapUsd,
    totalLiquidityUsd: totalLiquidityUsd || topPool?.liquidityUsd || 0,
    volume24hUsd: volume24hUsd || topPool?.volume24hUsd || 0,
    topPool,
    pools,
    security,
    ohlcv,
    risk,
    meta: params.meta
  };
}
