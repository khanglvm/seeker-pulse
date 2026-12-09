import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import {
  SOL_MINT,
  isValidSolanaAddress,
  normalizePoolsResponse,
  normalizeTokenDetail,
  type RawOhlcvPayload,
  type RawPoolsPayload,
  type RawTokenInfoPayload,
  type RawTokenPayload,
  type RiskTier
} from "@seekerpulse/core";
import type { ProxyConfig } from "./config.js";
import { fetchSwapQuote } from "./jupiter.js";
import { CoinGeckoUpstreamClient, type FetchLike } from "./upstream.js";

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  allowedOrigins: string
): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": allowedOrigins,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "content-type, accept",
    "cache-control": "no-store"
  });
  res.end(payload);
}

export interface ProxyServerOptions {
  config: ProxyConfig;
  fetchImpl?: FetchLike;
}

export function createProxyServer(options: ProxyServerOptions): {
  server: Server;
  upstream: CoinGeckoUpstreamClient;
} {
  const { config, fetchImpl } = options;
  const upstream = new CoinGeckoUpstreamClient(config, fetchImpl);
  const startedAt = new Date().toISOString();

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "access-control-allow-origin": config.allowedOrigins,
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "content-type, accept"
        });
        res.end();
        return;
      }

      if (req.method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed. Use GET." }, config.allowedOrigins);
        return;
      }

      const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
      const pathname = url.pathname.replace(/\/+$/, "") || "/";

      // 1. GET /health
      if (pathname === "/health") {
        const provider = upstream.getActiveProviderInfo();
        sendJson(
          res,
          200,
          {
            status: "ok",
            service: "seeker-pulse-proxy",
            startedAt,
            provider: provider.provider,
            plan: provider.plan,
            keyConfigured: provider.keyConfigured,
            zeroKeyInApk: true
          },
          config.allowedOrigins
        );
        return;
      }

      // 2. GET /api/longtail/trending
      if (pathname === "/api/longtail/trending") {
        const mode = url.searchParams.get("mode") === "new" ? "new_pools" : "trending_pools";
        const filterParam = (url.searchParams.get("filter") ?? "all").toLowerCase();
        const searchQuery = (url.searchParams.get("q") ?? "").trim().toLowerCase();
        const limitRaw = Number(url.searchParams.get("limit") ?? "20");
        const limit = Number.isFinite(limitRaw) ? Math.min(40, Math.max(1, Math.floor(limitRaw))) : 20;

        const { data, meta } = await upstream.fetchOnchain<RawPoolsPayload>(
          `/networks/solana/${mode}?include=base_token,quote_token&page=1`
        );
        let pools = normalizePoolsResponse(data);

        if (filterParam === "safe" || filterParam === "caution" || filterParam === "high_risk") {
          pools = pools.filter((item) => item.risk.tier === (filterParam as RiskTier));
        }

        if (searchQuery) {
          pools = pools.filter(
            (item) =>
              item.baseSymbol.toLowerCase().includes(searchQuery) ||
              item.baseName.toLowerCase().includes(searchQuery) ||
              item.baseTokenMint.toLowerCase().includes(searchQuery) ||
              item.poolAddress.toLowerCase().includes(searchQuery)
          );
        }

        const sliced = pools.slice(0, limit);
        sendJson(
          res,
          200,
          {
            mode: mode === "new_pools" ? "new" : "trending",
            count: sliced.length,
            pools: sliced,
            meta
          },
          config.allowedOrigins
        );
        return;
      }

      // 3. GET /api/token/:mint
      const tokenMatch = pathname.match(/^\/api\/token\/([^/]+)$/);
      if (tokenMatch) {
        const mint = decodeURIComponent(tokenMatch[1] ?? "").trim();
        if (!isValidSolanaAddress(mint)) {
          sendJson(
            res,
            400,
            { error: "Invalid Solana Base58 mint address.", mint },
            config.allowedOrigins
          );
          return;
        }

        const tokenRes = await upstream.fetchOnchain<RawTokenPayload>(
          `/networks/solana/tokens/${encodeURIComponent(mint)}?include=top_pools`
        );

        const topPoolId = tokenRes.data.included?.find((inc) => inc.type === "pool")?.attributes?.address;
        const topPoolAddress = typeof topPoolId === "string" ? topPoolId : null;

        const [infoRes, ohlcvRes] = await Promise.all([
          upstream
            .fetchOnchain<RawTokenInfoPayload>(
              `/networks/solana/tokens/${encodeURIComponent(mint)}/info`,
              { maxAttempts: 1 }
            )
            .catch(() => null),
          topPoolAddress
            ? upstream
                .fetchOnchain<RawOhlcvPayload>(
                  `/networks/solana/pools/${encodeURIComponent(topPoolAddress)}/ohlcv/hour?aggregate=1&limit=24`,
                  { maxAttempts: 1 }
                )
                .catch(() => null)
            : Promise.resolve(null)
        ]);

        const detail = normalizeTokenDetail({
          tokenPayload: tokenRes.data,
          infoPayload: infoRes?.data ?? null,
          ohlcvPayload: ohlcvRes?.data ?? null,
          meta: tokenRes.meta
        });

        sendJson(res, 200, detail, config.allowedOrigins);
        return;
      }

      // 4. GET /api/swap/quote
      if (pathname === "/api/swap/quote") {
        const inputMint = (url.searchParams.get("inputMint") ?? SOL_MINT).trim();
        const outputMint = (url.searchParams.get("outputMint") ?? "").trim();
        const amount = (url.searchParams.get("amount") ?? "100000000").trim();
        const slippageBpsRaw = Number(url.searchParams.get("slippageBps") ?? "50");
        const outputDecimalsRaw = url.searchParams.get("outputDecimals");

        if (!isValidSolanaAddress(inputMint) || !isValidSolanaAddress(outputMint)) {
          sendJson(
            res,
            400,
            { error: "Both inputMint and outputMint must be valid Solana addresses." },
            config.allowedOrigins
          );
          return;
        }

        if (!/^\d+$/.test(amount) || BigInt(amount) <= 0n) {
          sendJson(
            res,
            400,
            { error: "amount must be a positive integer in base units (lamports)." },
            config.allowedOrigins
          );
          return;
        }

        const slippageBps =
          Number.isFinite(slippageBpsRaw) && slippageBpsRaw >= 1 && slippageBpsRaw <= 2000
            ? Math.floor(slippageBpsRaw)
            : 50;

        const outputDecimalsHint =
          outputDecimalsRaw !== null && Number.isFinite(Number(outputDecimalsRaw))
            ? Number(outputDecimalsRaw)
            : undefined;

        const quote = await fetchSwapQuote({
          inputMint,
          outputMint,
          amount,
          slippageBps,
          outputDecimalsHint,
          config,
          upstream,
          fetchImpl
        });

        sendJson(res, 200, quote, config.allowedOrigins);
        return;
      }

      sendJson(res, 404, { error: "Route not found.", pathname }, config.allowedOrigins);
    } catch (err) {
      const errorObj = err as Error & { status?: number };
      const status =
        errorObj.status && errorObj.status >= 400 && errorObj.status < 600
          ? errorObj.status
          : 502;
      sendJson(
        res,
        status,
        {
          error: errorObj.message || "Upstream request failed.",
          status
        },
        config.allowedOrigins
      );
    }
  });

  return { server, upstream };
}
