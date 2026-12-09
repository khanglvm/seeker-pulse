import type { UpstreamMeta } from "@seekerpulse/core";
import type { ProxyConfig } from "./config.js";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface CacheEntry<T> {
  value: T;
  meta: UpstreamMeta;
  expiresAt: number;
}

export interface UpstreamResult<T> {
  data: T;
  meta: UpstreamMeta;
}

const COINGECKO_PRO_ONCHAIN_BASE = "https://pro-api.coingecko.com/api/v3/onchain";
const COINGECKO_DEMO_ONCHAIN_BASE = "https://api.coingecko.com/api/v3/onchain";
const GECKOTERMINAL_PUBLIC_BASE = "https://api.geckoterminal.com/api/v2";

export class CoinGeckoUpstreamClient {
  private readonly config: ProxyConfig;
  private readonly fetchImpl: FetchLike;
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly inflight = new Map<string, Promise<UpstreamResult<unknown>>>();
  private publicQueueTail: Promise<void> = Promise.resolve();
  private lastPublicReqAt = 0;

  constructor(config: ProxyConfig, fetchImpl: FetchLike = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  private async pacePublicRequest(): Promise<void> {
    if (this.fetchImpl !== fetch) return;
    const minSpacingMs = 380;
    const prev = this.publicQueueTail;
    let release!: () => void;
    this.publicQueueTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      const waitMs = Math.max(0, this.lastPublicReqAt + minSpacingMs - Date.now());
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      this.lastPublicReqAt = Date.now();
    } finally {
      release();
    }
  }

  public getActiveProviderInfo(): {
    provider: UpstreamMeta["provider"];
    plan: UpstreamMeta["plan"];
    keyConfigured: boolean;
  } {
    if (this.config.coinGeckoApiKey && this.config.coinGeckoPlan === "analyst") {
      return { provider: "coingecko-pro", plan: "analyst", keyConfigured: true };
    }
    if (this.config.coinGeckoApiKey && this.config.coinGeckoPlan === "demo") {
      return { provider: "coingecko-demo", plan: "demo", keyConfigured: true };
    }
    return { provider: "geckoterminal-public", plan: "public", keyConfigured: false };
  }

  public clearCache(): void {
    this.cache.clear();
  }

  /**
   * Fetches an on-chain Solana endpoint. Uses CoinGecko Pro/Demo Onchain API when
   * COINGECKO_API_KEY is configured and automatically falls back to live public
   * GeckoTerminal v2 endpoints when no key is set or when the keyed upstream fails.
   */
  public async fetchOnchain<T>(
    relativePath: string,
    options?: { maxAttempts?: number }
  ): Promise<UpstreamResult<T>> {
    const cleanPath = relativePath.startsWith("/") ? relativePath : `/${relativePath}`;
    const now = Date.now();
    const cached = this.cache.get(cleanPath) as CacheEntry<T> | undefined;
    if (cached && cached.expiresAt > now) {
      return {
        data: cached.value,
        meta: { ...cached.meta, cached: true }
      };
    }

    const pending = this.inflight.get(cleanPath) as Promise<UpstreamResult<T>> | undefined;
    if (pending) {
      return pending;
    }

    const task = this.executeFetch<T>(cleanPath, options?.maxAttempts ?? 2).catch((err) => {
      if (cached) {
        return {
          data: cached.value,
          meta: { ...cached.meta, cached: true, fallbackUsed: true }
        };
      }
      throw err;
    });
    this.inflight.set(cleanPath, task as Promise<UpstreamResult<unknown>>);
    try {
      return await task;
    } finally {
      this.inflight.delete(cleanPath);
    }
  }

  private async executeFetch<T>(
    cleanPath: string,
    maxAttempts: number
  ): Promise<UpstreamResult<T>> {
    const active = this.getActiveProviderInfo();
    const fetchedAt = new Date().toISOString();

    if (active.keyConfigured) {
      const baseUrl =
        active.provider === "coingecko-pro"
          ? COINGECKO_PRO_ONCHAIN_BASE
          : COINGECKO_DEMO_ONCHAIN_BASE;
      const headerKey =
        active.provider === "coingecko-pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key";
      try {
        const data = await this.fetchJson<T>(
          `${baseUrl}${cleanPath}`,
          {
            [headerKey]: this.config.coinGeckoApiKey,
            accept: "application/json"
          },
          maxAttempts
        );
        const meta: UpstreamMeta = {
          provider: active.provider,
          plan: active.plan,
          fallbackUsed: false,
          cached: false,
          fetchedAt
        };
        this.writeCache(cleanPath, data, meta);
        return { data, meta };
      } catch (primaryErr) {
        // Fall back to public GeckoTerminal so the app remains operational
        try {
          const data = await this.fetchJson<T>(
            `${GECKOTERMINAL_PUBLIC_BASE}${cleanPath}`,
            {
              accept: "application/json;version=20230302"
            },
            maxAttempts
          );
          const meta: UpstreamMeta = {
            provider: "geckoterminal-public",
            plan: active.plan,
            fallbackUsed: true,
            cached: false,
            fetchedAt
          };
          this.writeCache(cleanPath, data, meta);
          return { data, meta };
        } catch {
          throw primaryErr;
        }
      }
    }

    const data = await this.fetchJson<T>(
      `${GECKOTERMINAL_PUBLIC_BASE}${cleanPath}`,
      {
        accept: "application/json;version=20230302"
      },
      maxAttempts
    );
    const meta: UpstreamMeta = {
      provider: "geckoterminal-public",
      plan: "public",
      fallbackUsed: false,
      cached: false,
      fetchedAt
    };
    this.writeCache(cleanPath, data, meta);
    return { data, meta };
  }

  private writeCache<T>(key: string, value: T, meta: UpstreamMeta): void {
    if (this.config.cacheTtlMs <= 0) return;
    this.cache.set(key, {
      value,
      meta,
      expiresAt: Date.now() + this.config.cacheTtlMs
    });
  }

  private async fetchJson<T>(
    url: string,
    headers: Record<string, string>,
    maxAttempts: number
  ): Promise<T> {
    const isPublic = url.startsWith(GECKOTERMINAL_PUBLIC_BASE);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (isPublic) {
        await this.pacePublicRequest();
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);
      try {
        const response = await this.fetchImpl(url, {
          method: "GET",
          headers,
          signal: controller.signal
        });
        if (response.status === 429 && attempt < maxAttempts) {
          const retryAfter = Number(response.headers.get("retry-after") ?? "0");
          const waitMs =
            Number.isFinite(retryAfter) && retryAfter > 0
              ? Math.min(3500, retryAfter * 1000)
              : 1200 * attempt;
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          continue;
        }
        if (!response.ok) {
          const err = new Error(`Upstream HTTP ${response.status} for ${url}`) as Error & {
            status?: number;
          };
          err.status = response.status;
          throw err;
        }
        return (await response.json()) as T;
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error(`Upstream request exhausted retries for ${url}`);
  }
}
