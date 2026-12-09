# SeekerPulse

SeekerPulse is a native Solana Seeker Android app and CoinGecko on-chain API proxy for evaluating long-tail Solana pools before swapping. It scans QR codes, Solana Pay URIs, and DEX links, scores pool risk from 0 to 100 using live liquidity and order-flow metrics, and routes swaps through Solana Mobile Wallet Adapter (MWA) and Jupiter.

Live interactive mobile preview: https://khanglvm.github.io/seeker-pulse/

Demo film (YouTube): https://youtu.be/dd5TIryUJQs

## Quick start

Prerequisites: Node.js 24 and pnpm 10 or newer.

1. Install workspace dependencies:

```bash
pnpm install
```

2. Copy the environment template and start the CoinGecko proxy:

```bash
cp .env.example .env
pnpm dev:proxy
```

The proxy starts on `http://0.0.0.0:8787`. With `COINGECKO_API_KEY` left empty, it queries public GeckoTerminal Solana endpoints live.

3. Verify the proxy health endpoint:

```bash
curl -s http://127.0.0.1:8787/health
```

Expected output reports `"status":"ok"` and `"zeroKeyInApk":true`.

4. Start the Expo app for Android:

```bash
EXPO_PUBLIC_PROXY_URL=http://10.0.2.2:8787 pnpm dev:mobile
```

## Architecture and zero-key security model

No CoinGecko API key is bundled into `apps/mobile` or `docs/`. The Android APK calls `services/proxy` over HTTPS, and the proxy attaches server-side credentials from `.env`.

| Package | Path | Responsibility |
| --- | --- | --- |
| Core engine | `packages/core` | Deterministic 0 to 100 risk scorer, 7-format mint and URI parser, CoinGecko/GeckoTerminal normalizer, MWA swap guardrails |
| On-chain proxy | `services/proxy` | Node 24 HTTP server routing CoinGecko Pro/Demo Onchain API with automatic GeckoTerminal public fallback, TTL cache, 429 retry backoff, and Jupiter swap quotes |
| Seeker mobile app | `apps/mobile` | Native Expo + React Native + TypeScript Android app (`dev.khangle.seekerpulse`) with `expo-camera` QR scanning, SVG charts, and Solana MWA 2.0 signing |
| Interactive preview | `docs` | Static GitHub Pages mobile terminal talking to live GeckoTerminal and Jupiter endpoints |

### Proxy endpoints

- `GET /health`: returns active upstream provider (`coingecko-pro`, `coingecko-demo`, or `geckoterminal-public`), plan, and key configuration state.
- `GET /api/longtail/trending?mode=trending|new&filter=all|safe|caution|high_risk&limit=20&q=`: returns live Solana pools enriched with risk scores, flags, and sparkline series.
- `GET /api/token/:mint`: fetches token pools, security metadata (`/info`), and 24-hour hourly OHLCV candles in parallel, then computes the full risk breakdown.
- `GET /api/swap/quote?inputMint=...&outputMint=...&amount=...&slippageBps=50`: fetches a live Jupiter v1 swap quote and falls back to a constant-product pool reserve estimate if Jupiter is unreachable.

## Deterministic long-tail risk model

Every pool and token receives a score from 0 (lowest risk) to 100 (highest risk), mapped to three tiers: Safe (0 to 34), Caution (35 to 64), and High Risk (65 to 100).

| Factor | Weight | Triggers |
| --- | --- | --- |
| Liquidity depth (USD) | 0 to 30 | `LOW_LIQUIDITY` below $50,000; `VERIFIED_DEPTH` at or above $250,000 with pool age over 7 days |
| FDV to liquidity ratio | 0 to 22 | `EXTREME_FDV_RATIO` at or above 40x (critical at 100x) |
| Pool age | 0 to 18 | `FRESH_POOL` under 24 hours (critical under 6 hours) |
| 1h and 24h buy/sell imbalance | 0 to 15 | `SELL_PRESSURE` when sells exceed 55% to 65% of recent swaps |
| 1 SOL impact and turnover | 0 to 15 | `HIGH_PRICE_IMPACT` at or above 2% (critical at 5%), `STALE_VOLUME` under $1,000 24h volume |
| On-chain contract signals | up to 40 (capped at 100) | `MINT_AUTHORITY_ACTIVE`, `FREEZE_AUTHORITY_ACTIVE`, `CONCENTRATED_HOLDERS` (top 10 wallets at or above 75%) |

## Solana Mobile Wallet Adapter and Seed Vault flow

`apps/mobile/src/wallet/mwa.ts` integrates `@solana-mobile/mobile-wallet-adapter-protocol-web3js` (`transact`) and `@solana/web3.js`:

1. Authorization requests MWA 2.0 sessions against `solana:devnet` or `solana:mainnet` using the SeekerPulse app identity.
2. Before opening the signing drawer, `evaluateSwapGuardrails` blocks swaps with active freeze authority, swaps exceeding 10 SOL, or swaps above 10% estimated price impact, and requires an explicit override for pools scoring 65 or higher.
3. On `mainnet-beta`, the app requests a serialized Jupiter v1 swap transaction and submits it to `wallet.signAndSendTransactions`. On `devnet`, it signs a minimal 0.000001 SOL self-transfer to verify the Seed Vault lifecycle without mainnet spend.
4. For emulators without MWA Fake Wallet installed, the Wallet screen includes a Fake Wallet sandbox toggle.

## Plugging in a CoinGecko Analyst API key

1. Claim the complimentary CoinGecko Analyst API key through the hackathon form before December 12, 2026 at 23:59 UTC.
2. Edit `.env` on the proxy host (never in `apps/mobile/`):

```env
COINGECKO_API_KEY=CG-your-analyst-key
COINGECKO_API_PLAN=analyst
```

3. Restart the proxy:

```bash
pnpm --filter @seekerpulse/proxy start
```

4. Confirm `"provider":"coingecko-pro"` and `"keyConfigured":true` on `GET /health`. If the key hits a quota limit or expires, the proxy falls back to public GeckoTerminal endpoints and sets `"fallbackUsed":true` in response metadata.

## Testing and verification

Run TypeScript checks across all workspace packages:

```bash
pnpm typecheck
```

Run unit and mocked proxy integration tests:

```bash
pnpm test
```

Run live smoke tests against Solana `SOL`, `JUP`, `BONK`, and trending pools:

```bash
LIVE_SMOKE=1 pnpm test
```

## Building the Android APK for Solana Seeker

Deploy `services/proxy` to a public HTTPS host first, then set `EXPO_PUBLIC_PROXY_URL` to that URL.

### Option A: EAS cloud build (APK)

1. Install and sign in to EAS CLI:

```bash
npm install -g eas-cli
eas login
```

2. Update `apps/mobile/eas.json` so `build.preview.env.EXPO_PUBLIC_PROXY_URL` points to your deployed proxy URL.
3. Build the Android APK:

```bash
cd apps/mobile
eas build --platform android --profile preview
```

### Option B: Local Android build

Prerequisites: Android Studio SDK, JDK 17, and an Android Emulator running Solana Mobile Fake Wallet or a physical Solana Seeker over ADB.

```bash
cd apps/mobile
EXPO_PUBLIC_PROXY_URL=https://your-proxy-host.example.com npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

The signed or unsigned APK outputs under `apps/mobile/android/app/build/outputs/apk/release/`.
