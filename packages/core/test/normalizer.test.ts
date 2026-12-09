import { describe, expect, it } from "vitest";
import {
  normalizeOhlcv,
  normalizePoolsResponse,
  normalizeTokenDetail
} from "../src/normalizer.js";

describe("CoinGecko / GeckoTerminal normalizer", () => {
  it("normalizes JSON:API trending pools with included base/quote token metadata", () => {
    const pools = normalizePoolsResponse(
      {
        data: [
          {
            id: "solana_HdngvFTYVLFETcmv5ND3G3upH4yNR5r6NLyFUJtYD5mo",
            type: "pool",
            attributes: {
              address: "HdngvFTYVLFETcmv5ND3G3upH4yNR5r6NLyFUJtYD5mo",
              name: "TWO / SOL",
              base_token_price_usd: "0.000676",
              quote_token_price_usd: "145.5",
              pool_created_at: "2026-12-09T12:10:13Z",
              fdv_usd: "676447.82",
              reserve_in_usd: "59589.60",
              price_change_percentage: { m5: "1.1", h1: "99.3", h6: "295.8", h24: "2407.2" },
              volume_usd: { h1: "411731.9", h24: "1771861.9" },
              transactions: {
                h1: { buys: 4245, sells: 3458 },
                h24: { buys: 22932, sells: 18528 }
              }
            },
            relationships: {
              base_token: { data: { id: "solana_7jH111111111111111111111111111111111111111", type: "token" } },
              quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
              dex: { data: { id: "raydium", type: "dex" } }
            }
          }
        ],
        included: [
          {
            id: "solana_7jH111111111111111111111111111111111111111",
            type: "token",
            attributes: {
              address: "7jH111111111111111111111111111111111111111",
              symbol: "TWO",
              name: "Two Coin",
              image_url: "https://example.com/two.png"
            }
          }
        ]
      },
      { nowMs: Date.parse("2026-12-10T00:00:00Z") }
    );

    expect(pools).toHaveLength(1);
    const pool = pools[0]!;
    expect(pool.baseSymbol).toBe("TWO");
    expect(pool.baseTokenMint).toBe("7jH111111111111111111111111111111111111111");
    expect(pool.dexId).toBe("raydium");
    expect(pool.sparkline).toHaveLength(7);
    expect(pool.risk.flags.map((f) => f.code)).toContain("FRESH_POOL");
  });

  it("normalizes token detail, security info, and sorted OHLCV candles", () => {
    const detail = normalizeTokenDetail({
      tokenPayload: {
        data: {
          id: "solana_JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
          type: "token",
          attributes: {
            address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
            symbol: "JUP",
            name: "Jupiter",
            decimals: 6,
            price_usd: "0.2015",
            fdv_usd: "1382840133",
            total_reserve_in_usd: "3252518.2",
            volume_usd: { h24: "2614539.9" }
          }
        },
        included: [
          {
            id: "solana_C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg",
            type: "pool",
            attributes: {
              address: "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg",
              name: "JUP / SOL",
              base_token_price_usd: "0.2015",
              reserve_in_usd: "1800000",
              pool_created_at: "2024-03-10T00:00:00Z",
              volume_usd: { h24: "1200000" },
              transactions: { h1: { buys: 100, sells: 90 }, h24: { buys: 2100, sells: 1950 } }
            }
          }
        ]
      },
      infoPayload: {
        data: {
          id: "solana_JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
          type: "token",
          attributes: {
            mint_authority: "no",
            freeze_authority: "no",
            gt_score: 89.6,
            gt_verified: true,
            holders: { count: 824801, distribution_percentage: { top_10: "64.7" } }
          }
        }
      },
      ohlcvPayload: {
        data: {
          attributes: {
            ohlcv_list: [
              [1796842800, 0.203, 0.204, 0.201, 0.2015, 21383],
              [1796839200, 0.2, 0.204, 0.2, 0.203, 222856]
            ]
          }
        }
      },
      meta: {
        provider: "geckoterminal-public",
        plan: "public",
        fallbackUsed: false,
        cached: false,
        fetchedAt: "2026-12-10T00:00:00Z"
      },
      nowMs: Date.parse("2026-12-10T00:00:00Z")
    });

    expect(detail.symbol).toBe("JUP");
    expect(detail.security.mintAuthority).toBe("no");
    expect(detail.security.top10HolderPct).toBe(64.7);
    expect(detail.ohlcv).toHaveLength(2);
    expect(detail.ohlcv[0]!.timestamp).toBeLessThan(detail.ohlcv[1]!.timestamp);
    expect(detail.risk.flags.map((f) => f.code)).toContain("VERIFIED_DEPTH");
  });

  it("filters malformed OHLCV candles cleanly", () => {
    const candles = normalizeOhlcv({
      data: { attributes: { ohlcv_list: [[0, 1, 1, 1, 0, 10], [1700000000, 1, 2, 0.9, 1.5, 50]] } }
    });
    expect(candles).toHaveLength(1);
    expect(candles[0]!.close).toBe(1.5);
  });
});
