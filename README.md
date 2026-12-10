# SeekerPulse

SeekerPulse is an Android app for Solana Seeker and a zero-key CoinGecko on-chain API proxy for evaluating long-tail Solana pools before swapping. It scans QR codes, Solana Pay URIs, and DEX links, scores pool risk from 0 to 100 using live liquidity and order-flow metrics, and routes swaps through Solana Mobile Wallet Adapter (MWA) and Jupiter.

- Installable Android APK (v1.0.0): https://github.com/khanglvm/seeker-pulse/releases/tag/v1.0.0
- Direct APK download: https://github.com/khanglvm/seeker-pulse/releases/download/v1.0.0/seekerpulse-v1.0.0-android.apk
- Live interactive mobile preview: https://khanglvm.github.io/seeker-pulse/
- Demo film (YouTube): https://youtu.be/dd5TIryUJQs

Market data is provided by the [CoinGecko API](https://www.coingecko.com/en/api).

## Screenshots

| Long-Tail Radar | Token Risk Detail | Mint Scanner | Seeker Wallet and Proxy |
| --- | --- | --- | --- |
| ![Long-Tail Radar](docs/screenshots/01-radar-feed.png) | ![Token Risk Detail](docs/screenshots/02-token-risk-detail.png) | ![Mint Scanner](docs/screenshots/03-qr-scanner-swap.png) | ![Seeker Wallet and Proxy](docs/screenshots/04-wallet-proxy-health.png) |

## How CoinGecko API is used

SeekerPulse consumes CoinGecko Onchain API (Pro Analyst tier via `https://pro-api.coingecko.com/api/v3/onchain`) behind a Node 24 server proxy (`services/proxy`). No CoinGecko API key is bundled in `apps/mobile/`, `docs/`, or the signed Android APK.

### Endpoints called by the proxy

- `GET /networks/solana/trending_pools?include=base_token,quote_token&page=1`: populates the Long-Tail Radar trending feed with live liquidity, 24h volume, pool age, transaction counts, and 24h sparklines.
- `GET /networks/solana/new_pools?include=base_token,quote_token&page=1`: populates the New Pools feed for freshly launched Solana pairs.
- `GET /networks/solana/tokens/:mint?include=top_pools`: loads token price, total reserve, FDV, and top pools for any scanned or searched Base58 mint.
- `GET /networks/solana/tokens/:mint/info`: retrieves on-chain security fields (mint authority, freeze authority, top-10 holder concentration, and GT score).
- `GET /networks/solana/pools/:poolAddress/ohlcv/hour?aggregate=1&limit=24`: loads 24-hour hourly candles for the Token Risk Detail chart.

### Zero-key architecture and attribution

- When `COINGECKO_API_KEY` and `COINGECKO_API_PLAN=analyst` are set on the proxy host, `GET /health` reports `provider: "coingecko-pro"`, `plan: "analyst"`, `keyConfigured: true`, and `zeroKeyInApk: true`.
- The proxy caches upstream responses in memory with configurable TTL (`CACHE_TTL_MS`), retries HTTP 429 with backoff, and falls back to public GeckoTerminal Solana endpoints (`https://api.geckoterminal.com/api/v2`) if a key is absent or rate-limited.
- If a user installs the APK without configuring a proxy URL, `apps/mobile` falls back directly to live public GeckoTerminal Solana endpoints while displaying `"Mode: Public Fallback (connect zero-key proxy for Pro Analyst limits)"` so live data works out of the box.
- Every data screen in `apps/mobile` and `docs/` renders a tappable `"Data by CoinGecko API"` link pointing to `https://www.coingecko.com/en/api`.

## How Solana Mobile is used

`apps/mobile` is built for Solana Seeker (`dev.khangle.seekerpulse`) using Expo, React Native, TypeScript, `@solana-mobile/mobile-wallet-adapter-protocol-web3js`, and `@solana/web3.js`.

1. MWA 2.0 session management in `apps/mobile/src/wallet/mwa.ts` calls `transact` and `wallet.authorize` with the SeekerPulse app identity against `solana:devnet` or `solana:mainnet`.
2. Pre-swap risk guardrails in `packages/core/src/swapGuardrails.ts` run before wallet signing opens: they block swaps when freeze authority is active, trade size exceeds 10 SOL, or estimated price impact reaches 10%, and they require an explicit override when a pool scores 65 or higher.
3. On `mainnet-beta`, `executeMwaSwap` fetches a Jupiter v1 swap route (`https://lite-api.jup.ag/swap/v1/quote` and `/swap`), deserializes the `VersionedTransaction`, and submits it to Seed Vault via `wallet.signAndSendTransactions`.
4. On `devnet`, `executeMwaSwap` builds a 0.000001 SOL self-transfer and signs it through `wallet.signAndSendTransactions` so Seed Vault signing can be tested with zero mainnet spend.
5. On emulators without MWA Fake Wallet installed, the Wallet screen provides a Fake Wallet sandbox toggle to verify the full swap and signing UI flow.

## Built from December 1, 2026 onwards

- December 9, 2026: scaffolded the monorepo (`packages/core`, `services/proxy`, `apps/mobile`, `docs`), implemented the 0 to 100 risk engine, 7-format mint parser, swap guardrails, zero-key CoinGecko proxy, MWA 2.0 Seed Vault flow, and live GitHub Pages preview.
- December 10, 2026: verified live CoinGecko Pro Analyst integration against Solana pools and tokens, added mandatory CoinGecko API attribution and instant public fallback across every screen, shipped a signed release Android APK (`v1.0.0`) via GitHub Actions with automated zero-key binary checks, captured mobile screenshots, and published the YouTube walkthrough film.

## Deterministic long-tail risk model

Every pool and token receives a score from 0 (lowest risk) to 100 (highest risk), mapped to Safe (0 to 34), Caution (35 to 64), and High Risk (65 to 100).

| Factor | Weight | Triggers |
| --- | --- | --- |
| Liquidity depth (USD) | 0 to 30 | `LOW_LIQUIDITY` below $50,000; `VERIFIED_DEPTH` at or above $250,000 with pool age over 7 days |
| FDV to liquidity ratio | 0 to 22 | `EXTREME_FDV_RATIO` at or above 40x (critical at 100x) |
| Pool age | 0 to 18 | `FRESH_POOL` under 24 hours (critical under 6 hours) |
| 1h and 24h buy/sell imbalance | 0 to 15 | `SELL_PRESSURE` when sells exceed 55% to 65% of recent swaps |
| 1 SOL impact and turnover | 0 to 15 | `HIGH_PRICE_IMPACT` at or above 2% (critical at 5%), `STALE_VOLUME` under $1,000 24h volume |
| On-chain contract signals | up to 40 (capped at 100) | `MINT_AUTHORITY_ACTIVE`, `FREEZE_AUTHORITY_ACTIVE`, `CONCENTRATED_HOLDERS` (top 10 wallets at or above 75%) |

## Workspace layout

| Package | Path | Responsibility |
| --- | --- | --- |
| Core engine | `packages/core` | Risk scorer, 7-format mint and URI parser, CoinGecko and GeckoTerminal normalizer, swap guardrails |
| On-chain proxy | `services/proxy` | Node 24 HTTP server for CoinGecko Pro/Demo Onchain API, public fallback, TTL cache, 429 backoff, Jupiter swap quotes |
| Seeker mobile app | `apps/mobile` | Native Android app (`dev.khangle.seekerpulse`) with `expo-camera` QR scanning, SVG charts, CoinGecko attribution, and MWA 2.0 signing |
| Interactive preview | `docs` | Static GitHub Pages mobile terminal connected to live Solana pool data |

## Local setup

Prerequisites: Node.js 24 and pnpm 10 or newer.

1. Install dependencies:

```bash
pnpm install
```

2. Copy `.env.example` to `.env` and configure your server-side CoinGecko key (optional; leave `COINGECKO_API_KEY` empty to run in public fallback mode):

```bash
cp .env.example .env
```

Environment variables in `.env.example`:

```env
COINGECKO_API_KEY=
COINGECKO_API_PLAN=analyst
PORT=8787
HOST=0.0.0.0
ALLOWED_ORIGINS=*
CACHE_TTL_MS=20000
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
JUPITER_QUOTE_BASE_URL=https://lite-api.jup.ag/swap/v1
```

3. Start the proxy:

```bash
pnpm dev:proxy
```

The proxy listens on `http://0.0.0.0:8787`.

4. Check proxy health:

```bash
curl -s http://127.0.0.1:8787/health
```

Expected output includes `"status":"ok"` and `"zeroKeyInApk":true`. With a CoinGecko Analyst key set, it reports `"provider":"coingecko-pro"`, `"plan":"analyst"`, and `"keyConfigured":true`.

5. Start the Expo Android app:

```bash
EXPO_PUBLIC_PROXY_URL=http://10.0.2.2:8787 pnpm dev:mobile
```

## Verification commands

Run TypeScript checks across all packages:

```bash
pnpm typecheck
```

Run unit and mocked proxy tests:

```bash
pnpm test
```

Run live smoke tests against Solana `SOL`, `JUP`, `BONK`, and trending pools:

```bash
LIVE_SMOKE=1 pnpm test:live
```

## Android APK release build

The signed release APK is built automatically on `ubuntu-latest` by `.github/workflows/android-apk.yml`. The workflow checks that no `CG-` API key pattern exists in `apps/mobile/`, `docs/`, or the compiled APK, signs the release binary with v1 and v2 signatures, and uploads `seekerpulse-v1.0.0-android.apk`.

To install on a Solana Seeker or Android device, download `seekerpulse-v1.0.0-android.apk` from the [v1.0.0 release](https://github.com/khanglvm/seeker-pulse/releases/tag/v1.0.0) or install over ADB:

```bash
adb install -r seekerpulse-v1.0.0-android.apk
```
