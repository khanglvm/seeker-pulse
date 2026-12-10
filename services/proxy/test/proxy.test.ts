import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createProxyServer } from "../src/server.js";

const JUP_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

describe("SeekerPulse CoinGecko proxy server", () => {
  const servers: Array<ReturnType<typeof createProxyServer>["server"]> = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop()!;
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
  });

  async function startTestProxy(
    env: Record<string, string>,
    fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>
  ): Promise<string> {
    const config = loadConfig({ PORT: "0", HOST: "127.0.0.1", CACHE_TTL_MS: "5000", ...env });
    const { server } = createProxyServer({ config, fetchImpl });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address() as AddressInfo;
    return `http://127.0.0.1:${addr.port}`;
  }

  it("reports zero-key-in-APK health and selects CoinGecko Pro when analyst key is set", async () => {
    const seenUrls: string[] = [];
    const baseUrl = await startTestProxy(
      { COINGECKO_API_KEY: "cg-analyst-test-key", COINGECKO_API_PLAN: "analyst" },
      async (url, init) => {
        seenUrls.push(url);
        if (url.startsWith("https://pro-api.coingecko.com/")) {
          const headers = init?.headers as Record<string, string>;
          expect(headers["x-cg-pro-api-key"]).toBe("cg-analyst-test-key");
          return mockJsonResponse({
            data: [
              {
                id: "solana_Pool111111111111111111111111111111111111",
                type: "pool",
                attributes: {
                  address: "Pool111111111111111111111111111111111111",
                  name: "TEST / SOL",
                  base_token_price_usd: "0.05",
                  reserve_in_usd: "18000",
                  fdv_usd: "2500000",
                  pool_created_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
                  volume_usd: { h24: "85000" },
                  transactions: { h1: { buys: 10, sells: 35 }, h24: { buys: 50, sells: 130 } }
                },
                relationships: {
                  base_token: { data: { id: `solana_${JUP_MINT}`, type: "token" } }
                }
              }
            ],
            included: []
          });
        }
        return mockJsonResponse({ error: "unexpected" }, 500);
      }
    );

    const health = await (await fetch(`${baseUrl}/health`)).json();
    expect(health.status).toBe("ok");
    expect(health.provider).toBe("coingecko-pro");
    expect(health.keyConfigured).toBe(true);
    expect(health.zeroKeyInApk).toBe(true);

    const trending = await (await fetch(`${baseUrl}/api/longtail/trending`)).json();
    expect(trending.count).toBe(1);
    expect(trending.meta.provider).toBe("coingecko-pro");
    expect(trending.meta.fallbackUsed).toBe(false);
    expect(trending.pools[0].risk.tier).toBe("high_risk");
    expect(seenUrls[0]).toContain("pro-api.coingecko.com/api/v3/onchain");
  });

  it("gracefully falls back to public GeckoTerminal when Pro key fails and to pool quote when Jupiter fails", async () => {
    const baseUrl = await startTestProxy(
      { COINGECKO_API_KEY: "expired-key", COINGECKO_API_PLAN: "analyst" },
      async (url) => {
        if (url.startsWith("https://pro-api.coingecko.com/")) {
          return mockJsonResponse({ error: "Unauthorized" }, 401);
        }
        if (url.includes("lite-api.jup.ag")) {
          throw new Error("Jupiter unreachable in sandbox");
        }
        if (url.includes(`/tokens/${SOL_MINT}`)) {
          return mockJsonResponse({
            data: {
              id: `solana_${SOL_MINT}`,
              type: "token",
              attributes: {
                address: SOL_MINT,
                symbol: "SOL",
                name: "Wrapped SOL",
                decimals: 9,
                price_usd: "150",
                total_reserve_in_usd: "50000000"
              }
            },
            included: []
          });
        }
        if (url.includes(`/tokens/${JUP_MINT}`)) {
          return mockJsonResponse({
            data: {
              id: `solana_${JUP_MINT}`,
              type: "token",
              attributes: {
                address: JUP_MINT,
                symbol: "JUP",
                name: "Jupiter",
                decimals: 6,
                price_usd: "0.25",
                total_reserve_in_usd: "3000000"
              }
            },
            included: []
          });
        }
        return mockJsonResponse({}, 404);
      }
    );

    const quoteRes = await fetch(
      `${baseUrl}/api/swap/quote?inputMint=${SOL_MINT}&outputMint=${JUP_MINT}&amount=100000000`
    );
    expect(quoteRes.status).toBe(200);
    const quote = await quoteRes.json();
    expect(quote.source).toBe("pool-price-estimate");
    expect(quote.outAmountUi).toBeGreaterThan(50);
    expect(quote.guardrail.status).toBe("allow");
  });

  it("validates bad Solana mints with HTTP 400", async () => {
    const baseUrl = await startTestProxy({});
    const res = await fetch(`${baseUrl}/api/token/not-a-valid-mint`);
    expect(res.status).toBe(400);
  });

  it("serves stale cached response when upstream later returns HTTP 429", async () => {
    let calls = 0;
    const baseUrl = await startTestProxy(
      { CACHE_TTL_MS: "1" },
      async () => {
        calls += 1;
        if (calls === 1) {
          return mockJsonResponse({
            data: [
              {
                id: "solana_Pool222222222222222222222222222222222222",
                type: "pool",
                attributes: {
                  address: "Pool222222222222222222222222222222222222",
                  name: "SAFE / SOL",
                  base_token_price_usd: "1.2",
                  reserve_in_usd: "500000",
                  fdv_usd: "4000000",
                  pool_created_at: "2024-01-01T00:00:00Z",
                  volume_usd: { h24: "250000" },
                  transactions: { h1: { buys: 40, sells: 38 }, h24: { buys: 400, sells: 390 } }
                },
                relationships: {
                  base_token: { data: { id: `solana_${JUP_MINT}`, type: "token" } }
                }
              }
            ],
            included: []
          });
        }
        return mockJsonResponse({ error: "Too Many Requests" }, 429);
      }
    );

    const first = await (await fetch(`${baseUrl}/api/longtail/trending`)).json();
    expect(first.count).toBe(1);
    await new Promise((r) => setTimeout(r, 15));
    const secondRes = await fetch(`${baseUrl}/api/longtail/trending`);
    expect(secondRes.status).toBe(200);
    const second = await secondRes.json();
    expect(second.count).toBe(1);
    expect(second.meta.cached).toBe(true);
    expect(second.meta.fallbackUsed).toBe(true);
  });

  it.runIf(process.env.LIVE_SMOKE === "1")(
    "passes live Solana smoke tests against real SOL, JUP, BONK, and trending pools",
    async () => {
      const liveEnv: Record<string, string> = {};
      if (process.env.COINGECKO_API_KEY) {
        liveEnv.COINGECKO_API_KEY = process.env.COINGECKO_API_KEY;
      }
      if (process.env.COINGECKO_API_PLAN) {
        liveEnv.COINGECKO_API_PLAN = process.env.COINGECKO_API_PLAN;
      }
      const baseUrl = await startTestProxy(liveEnv);

      const trendingRes = await fetch(`${baseUrl}/api/longtail/trending?limit=5`);
      expect(trendingRes.status).toBe(200);
      const trending = await trendingRes.json();
      expect(trending.count).toBeGreaterThan(0);
      expect(trending.pools[0].risk.score).toBeGreaterThanOrEqual(0);
      expect(trending.pools[0].risk.score).toBeLessThanOrEqual(100);

      for (const mint of [SOL_MINT, JUP_MINT, BONK_MINT]) {
        const tokRes = await fetch(`${baseUrl}/api/token/${mint}`);
        expect(tokRes.status).toBe(200);
        const tok = await tokRes.json();
        expect(tok.mint).toBe(mint);
        expect(tok.priceUsd).toBeGreaterThan(0);
        expect(tok.risk.score).toBeGreaterThanOrEqual(0);
      }

      const quoteRes = await fetch(
        `${baseUrl}/api/swap/quote?inputMint=${SOL_MINT}&outputMint=${JUP_MINT}&amount=100000000&outputDecimals=6`
      );
      expect(quoteRes.status).toBe(200);
      const quote = await quoteRes.json();
      expect(quote.outAmountUi).toBeGreaterThan(0);
      expect(["jupiter-v1", "pool-price-estimate"]).toContain(quote.source);
    }
  );
});
