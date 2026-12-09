import type { ParsedMintResult } from "./types.js";

const BASE58_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export function isValidSolanaAddress(value: string): boolean {
  return BASE58_MINT_RE.test(value.trim());
}

function parsePositiveNumber(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return parsed;
}

/**
 * Parses Solana mint or pool identifiers from QR payloads, deep links,
 * Solana Pay URIs, and common DEX explorer URLs.
 */
export function parseMintInput(rawInput: string): ParsedMintResult {
  const input = rawInput.trim();
  if (!input) {
    return {
      valid: false,
      mint: null,
      kind: "unknown",
      source: null,
      error: "Input is empty."
    };
  }

  // 1. Raw Solana Base58 mint address
  if (isValidSolanaAddress(input)) {
    return {
      valid: true,
      mint: input,
      kind: "token",
      source: "raw_base58"
    };
  }

  // 2. SeekerPulse deep link: seekerpulse://token/<mint>
  if (input.toLowerCase().startsWith("seekerpulse://")) {
    const cleaned = input.slice("seekerpulse://".length).split("?")[0] ?? "";
    const parts = cleaned.split("/").filter(Boolean);
    const candidate = parts[parts.length - 1] ?? "";
    if (isValidSolanaAddress(candidate)) {
      return {
        valid: true,
        mint: candidate,
        kind: parts[0]?.toLowerCase() === "pool" ? "pool" : "token",
        source: "seekerpulse_deep_link"
      };
    }
    return {
      valid: false,
      mint: null,
      kind: "unknown",
      source: null,
      error: "SeekerPulse link does not contain a valid Solana address."
    };
  }

  // 3. Solana Pay URI: solana:<address>?spl-token=<mint>&amount=0.5
  if (input.toLowerCase().startsWith("solana:")) {
    const withoutScheme = input.slice("solana:".length);
    const [pathPart = "", queryPart = ""] = withoutScheme.split("?");
    const params = new URLSearchParams(queryPart);
    const splToken = params.get("spl-token")?.trim() ?? "";
    const amountSol = parsePositiveNumber(params.get("amount"));

    if (splToken && isValidSolanaAddress(splToken)) {
      return {
        valid: true,
        mint: splToken,
        kind: "token",
        source: "solana_pay_spl_token",
        amountSol
      };
    }

    const directTarget = pathPart.replace(/^\/+/, "").trim();
    if (isValidSolanaAddress(directTarget)) {
      return {
        valid: true,
        mint: directTarget,
        kind: "token",
        source: "solana_uri_direct",
        amountSol
      };
    }

    return {
      valid: false,
      mint: null,
      kind: "unknown",
      source: null,
      error: "Solana URI does not include a valid SPL mint or address."
    };
  }

  // 4. Web URLs (DexScreener, GeckoTerminal, CoinGecko, Jupiter, Pump.fun, Birdeye, Solscan)
  let parsedUrl: URL | null = null;
  try {
    const normalizedUrl = /^https?:\/\//i.test(input) ? input : `https://${input}`;
    parsedUrl = new URL(normalizedUrl);
  } catch {
    parsedUrl = null;
  }

  if (parsedUrl) {
    const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, "");
    const segments = parsedUrl.pathname.split("/").filter(Boolean);

    if (host === "dexscreener.com" || host.endsWith(".dexscreener.com")) {
      const candidate = segments[1] ?? segments[segments.length - 1] ?? "";
      if (segments[0]?.toLowerCase() === "solana" && isValidSolanaAddress(candidate)) {
        return {
          valid: true,
          mint: candidate,
          kind: "pool",
          source: "dexscreener_url"
        };
      }
    }

    if (host === "geckoterminal.com" || host.endsWith(".geckoterminal.com")) {
      const tokenIdx = segments.findIndex((s) => s.toLowerCase() === "tokens");
      if (tokenIdx >= 0) {
        const candidate = segments[tokenIdx + 1] ?? "";
        if (isValidSolanaAddress(candidate)) {
          return {
            valid: true,
            mint: candidate,
            kind: "token",
            source: "geckoterminal_url"
          };
        }
      }
      const poolIdx = segments.findIndex((s) => s.toLowerCase() === "pools");
      if (poolIdx >= 0) {
        const candidate = segments[poolIdx + 1] ?? "";
        if (isValidSolanaAddress(candidate)) {
          return {
            valid: true,
            mint: candidate,
            kind: "pool",
            source: "geckoterminal_url"
          };
        }
      }
    }

    if (host === "coingecko.com" || host.endsWith(".coingecko.com")) {
      const candidate = segments.find((seg) => isValidSolanaAddress(seg)) ?? "";
      if (candidate) {
        return {
          valid: true,
          mint: candidate,
          kind: "token",
          source: "coingecko_url"
        };
      }
    }

    if (host === "jup.ag" || host.endsWith(".jup.ag")) {
      // e.g. https://jup.ag/swap/SOL-<mint> or ?outputMint=<mint>
      const queryMint =
        parsedUrl.searchParams.get("outputMint") ??
        parsedUrl.searchParams.get("inputMint") ??
        "";
      if (isValidSolanaAddress(queryMint)) {
        return {
          valid: true,
          mint: queryMint,
          kind: "token",
          source: "jupiter_url"
        };
      }
      const lastSeg = segments[segments.length - 1] ?? "";
      const pairParts = lastSeg.split("-");
      const mintCandidate = [...pairParts].reverse().find((part) => isValidSolanaAddress(part));
      if (mintCandidate) {
        return {
          valid: true,
          mint: mintCandidate,
          kind: "token",
          source: "jupiter_url"
        };
      }
    }

    if (host === "pump.fun" || host.endsWith(".pump.fun")) {
      const candidate = [...segments].reverse().find((seg) => isValidSolanaAddress(seg)) ?? "";
      if (candidate) {
        return {
          valid: true,
          mint: candidate,
          kind: "token",
          source: "pumpfun_url"
        };
      }
    }

    if (host === "birdeye.so" || host.endsWith(".birdeye.so")) {
      const candidate = segments.find((seg) => isValidSolanaAddress(seg)) ?? "";
      if (candidate) {
        return {
          valid: true,
          mint: candidate,
          kind: "token",
          source: "birdeye_url"
        };
      }
    }

    if (host === "solscan.io" || host.endsWith(".solscan.io")) {
      const candidate = segments.find((seg) => isValidSolanaAddress(seg)) ?? "";
      if (candidate) {
        return {
          valid: true,
          mint: candidate,
          kind: "token",
          source: "solscan_url"
        };
      }
    }
  }

  return {
    valid: false,
    mint: null,
    kind: "unknown",
    source: null,
    error: "Unrecognized Solana mint address or token link."
  };
}
