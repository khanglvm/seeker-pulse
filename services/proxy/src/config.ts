import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export type CoinGeckoPlan = "analyst" | "demo" | "public";

export interface ProxyConfig {
  port: number;
  host: string;
  coinGeckoApiKey: string;
  coinGeckoPlan: CoinGeckoPlan;
  allowedOrigins: string;
  cacheTtlMs: number;
  jupiterQuoteBaseUrl: string;
  solanaRpcUrl: string;
  requestTimeoutMs: number;
}

/**
 * Loads key=value pairs from a local .env file without overriding
 * environment variables already present in process.env.
 */
export function loadDotEnv(paths: string[]): void {
  for (const filePath of paths) {
    const abs = resolve(filePath);
    if (!existsSync(abs)) continue;
    const raw = readFileSync(abs, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, "");
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

function normalizePlan(raw: string | undefined, hasKey: boolean): CoinGeckoPlan {
  const lower = (raw ?? "").trim().toLowerCase();
  if (lower === "analyst" || lower === "pro") return hasKey ? "analyst" : "public";
  if (lower === "demo") return hasKey ? "demo" : "public";
  if (lower === "public") return "public";
  return hasKey ? "analyst" : "public";
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ProxyConfig {
  const coinGeckoApiKey = (env.COINGECKO_API_KEY ?? "").trim();
  const hasKey = coinGeckoApiKey.length > 0;
  const coinGeckoPlan = normalizePlan(env.COINGECKO_API_PLAN, hasKey);

  const port = Number(env.PORT ?? "8787");
  const cacheTtlMs = Number(env.CACHE_TTL_MS ?? "45000");
  const requestTimeoutMs = Number(env.REQUEST_TIMEOUT_MS ?? "10000");

  return {
    port: Number.isFinite(port) && port >= 0 ? port : 8787,
    host: (env.HOST ?? "0.0.0.0").trim() || "0.0.0.0",
    coinGeckoApiKey,
    coinGeckoPlan,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? "*").trim() || "*",
    cacheTtlMs: Number.isFinite(cacheTtlMs) && cacheTtlMs >= 0 ? cacheTtlMs : 20000,
    jupiterQuoteBaseUrl:
      (env.JUPITER_QUOTE_BASE_URL ?? "https://lite-api.jup.ag/swap/v1").replace(/\/+$/, ""),
    solanaRpcUrl: (env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com").trim(),
    requestTimeoutMs:
      Number.isFinite(requestTimeoutMs) && requestTimeoutMs > 0 ? requestTimeoutMs : 10000
  };
}
