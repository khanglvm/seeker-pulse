import { describe, expect, it } from "vitest";
import { isValidSolanaAddress, parseMintInput } from "../src/mintParser.js";

const JUP_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const BONK_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const POOL_ADDR = "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg";

describe("parseMintInput", () => {
  it("parses raw Solana Base58 mint addresses", () => {
    const res = parseMintInput(`  ${JUP_MINT}  `);
    expect(res.valid).toBe(true);
    expect(res.mint).toBe(JUP_MINT);
    expect(res.source).toBe("raw_base58");
    expect(res.kind).toBe("token");
  });

  it("parses Solana Pay URI with spl-token and amount", () => {
    const res = parseMintInput(
      `solana:Seeker1111111111111111111111111111111111111?spl-token=${BONK_MINT}&amount=0.5`
    );
    expect(res.valid).toBe(true);
    expect(res.mint).toBe(BONK_MINT);
    expect(res.source).toBe("solana_pay_spl_token");
    expect(res.amountSol).toBe(0.5);
  });

  it("parses direct solana:<mint> URIs", () => {
    const res = parseMintInput(`solana:${JUP_MINT}`);
    expect(res.valid).toBe(true);
    expect(res.mint).toBe(JUP_MINT);
    expect(res.source).toBe("solana_uri_direct");
  });

  it("parses GeckoTerminal token and pool URLs", () => {
    const tokRes = parseMintInput(
      `https://www.geckoterminal.com/solana/tokens/${JUP_MINT}`
    );
    expect(tokRes.valid).toBe(true);
    expect(tokRes.mint).toBe(JUP_MINT);
    expect(tokRes.kind).toBe("token");
    expect(tokRes.source).toBe("geckoterminal_url");

    const poolRes = parseMintInput(
      `https://geckoterminal.com/solana/pools/${POOL_ADDR}`
    );
    expect(poolRes.valid).toBe(true);
    expect(poolRes.mint).toBe(POOL_ADDR);
    expect(poolRes.kind).toBe("pool");
    expect(poolRes.source).toBe("geckoterminal_url");
  });

  it("parses DexScreener Solana URLs", () => {
    const res = parseMintInput(`https://dexscreener.com/solana/${POOL_ADDR}`);
    expect(res.valid).toBe(true);
    expect(res.mint).toBe(POOL_ADDR);
    expect(res.source).toBe("dexscreener_url");
  });

  it("parses Jupiter swap URLs (pair slug and query param)", () => {
    const slugRes = parseMintInput(`https://jup.ag/swap/SOL-${BONK_MINT}`);
    expect(slugRes.valid).toBe(true);
    expect(slugRes.mint).toBe(BONK_MINT);
    expect(slugRes.source).toBe("jupiter_url");

    const queryRes = parseMintInput(`https://jup.ag/swap?outputMint=${JUP_MINT}`);
    expect(queryRes.valid).toBe(true);
    expect(queryRes.mint).toBe(JUP_MINT);
    expect(queryRes.source).toBe("jupiter_url");
  });

  it("parses Pump.fun, Birdeye, Solscan, and SeekerPulse deep links", () => {
    expect(parseMintInput(`https://pump.fun/coin/${BONK_MINT}`).mint).toBe(BONK_MINT);
    expect(parseMintInput(`https://birdeye.so/token/${JUP_MINT}?chain=solana`).mint).toBe(
      JUP_MINT
    );
    expect(parseMintInput(`https://solscan.io/token/${JUP_MINT}`).mint).toBe(JUP_MINT);
    const deep = parseMintInput(`seekerpulse://token/${BONK_MINT}`);
    expect(deep.valid).toBe(true);
    expect(deep.mint).toBe(BONK_MINT);
    expect(deep.source).toBe("seekerpulse_deep_link");
  });

  it("rejects invalid addresses containing non-Base58 chars (0, O, I, l) or garbage", () => {
    expect(isValidSolanaAddress("0OIl111111111111111111111111111111111111111")).toBe(false);
    expect(parseMintInput("").valid).toBe(false);
    expect(parseMintInput("https://example.com/not-a-mint").valid).toBe(false);
    expect(parseMintInput("solana:invalid-address").valid).toBe(false);
  });
});
