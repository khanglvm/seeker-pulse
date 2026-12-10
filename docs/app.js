const GECKO_BASE = "https://api.geckoterminal.com/api/v2";
const JUPITER_BASE = "https://lite-api.jup.ag/swap/v1";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const state = {
  tab: "radar",
  poolMode: "trending",
  filter: "all",
  search: "",
  pools: [],
  poolsLoading: false,
  poolsError: null,
  selectedMint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  tokenDetail: null,
  tokenLoading: false,
  tokenError: null,
  proxyUrl: "",
  proxyStatus: "CoinGecko Public",
  proxyModeLabel: "Public Fallback",
  cluster: "devnet",
  wallet: null,
  watchlist: [
    { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbol: "JUP", name: "Jupiter" },
    { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK", name: "Bonk" }
  ],
  swapOpen: false,
  swapSol: 0.1,
  swapQuote: null,
  swapQuoteLoading: false,
  swapOverride: false,
  swapSignature: null,
  scanError: null
};

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtUsd(val) {
  if (val === null || val === undefined || !Number.isFinite(val)) return "--";
  if (val >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `$${(val / 1e6).toFixed(2)}M`;
  if (val >= 1e3) return `$${(val / 1e3).toFixed(1)}K`;
  if (val >= 1) return `$${val.toFixed(2)}`;
  if (val >= 0.01) return `$${val.toFixed(4)}`;
  if (val === 0) return "$0.00";
  return `$${val.toPrecision(3)}`;
}

function fmtPct(val) {
  if (val === null || val === undefined || !Number.isFinite(val)) return "--";
  return `${val > 0 ? "+" : ""}${val.toFixed(2)}%`;
}

function fmtAge(hours) {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return "Unknown";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${hours.toFixed(1)}h`;
  return `${Math.round(hours / 24)}d`;
}

function shortAddr(addr, n = 5) {
  if (!addr || addr.length <= n * 2 + 3) return addr;
  return `${addr.slice(0, n)}...${addr.slice(-n)}`;
}

function parseMintInput(rawInput) {
  const input = (rawInput || "").trim();
  if (!input) return { valid: false, mint: null, error: "Input is empty." };
  if (BASE58_RE.test(input)) return { valid: true, mint: input };

  if (input.toLowerCase().startsWith("seekerpulse://")) {
    const segs = input.slice("seekerpulse://".length).split("?")[0].split("/").filter(Boolean);
    const cand = segs[segs.length - 1] || "";
    if (BASE58_RE.test(cand)) return { valid: true, mint: cand };
  }

  if (input.toLowerCase().startsWith("solana:")) {
    const [pathPart = "", queryPart = ""] = input.slice("solana:".length).split("?");
    const params = new URLSearchParams(queryPart);
    const spl = (params.get("spl-token") || "").trim();
    if (BASE58_RE.test(spl)) return { valid: true, mint: spl };
    const direct = pathPart.replace(/^\/+/, "").trim();
    if (BASE58_RE.test(direct)) return { valid: true, mint: direct };
  }

  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    const segs = url.pathname.split("/").filter(Boolean);
    const qMint = url.searchParams.get("outputMint") || url.searchParams.get("inputMint") || "";
    if (BASE58_RE.test(qMint)) return { valid: true, mint: qMint };
    for (let i = segs.length - 1; i >= 0; i -= 1) {
      const parts = segs[i].split("-");
      for (let j = parts.length - 1; j >= 0; j -= 1) {
        if (BASE58_RE.test(parts[j])) return { valid: true, mint: parts[j] };
      }
    }
  } catch {
    // ignore malformed URL
  }

  return { valid: false, mint: null, error: "Unrecognized Solana mint address or token link." };
}

function computeRisk(input) {
  const liq = Math.max(0, Number(input.liquidityUsd) || 0);
  const fdv = input.fdvUsd && Number(input.fdvUsd) > 0 ? Number(input.fdvUsd) : null;
  const vol24 = Math.max(0, Number(input.volume24hUsd) || 0);
  const buys1h = Math.max(0, Math.floor(Number(input.buys1h) || 0));
  const sells1h = Math.max(0, Math.floor(Number(input.sells1h) || 0));
  const buys24h = Math.max(0, Math.floor(Number(input.buys24h) || 0));
  const sells24h = Math.max(0, Math.floor(Number(input.sells24h) || 0));
  const solUsd = input.solPriceUsd > 10 ? input.solPriceUsd : 150;

  let ageHours = null;
  if (input.poolCreatedAt) {
    const ms = Date.parse(input.poolCreatedAt);
    if (Number.isFinite(ms)) ageHours = Math.max(0, Number(((Date.now() - ms) / 3600000).toFixed(1)));
  }

  const fdvToLiq = fdv && liq > 0 ? Number((fdv / liq).toFixed(2)) : null;
  const impact1Sol = liq > 0 ? Math.min(99.9, Number(((solUsd / (liq / 2 + solUsd)) * 100).toFixed(2))) : 99.9;
  const flags = [];

  let liqPts = 0;
  if (liq < 10000) {
    liqPts = 30;
    flags.push({ code: "LOW_LIQUIDITY", severity: "critical", detail: `Pool reserve is ${fmtUsd(liq)}, below $10K.` });
  } else if (liq < 50000) {
    liqPts = 20;
    flags.push({ code: "LOW_LIQUIDITY", severity: "warning", detail: `Pool reserve is ${fmtUsd(liq)}, leaving trades exposed to slippage.` });
  } else if (liq < 250000) {
    liqPts = 8;
  }

  let fdvPts = 0;
  if (fdvToLiq !== null) {
    if (fdvToLiq >= 100) {
      fdvPts = 22;
      flags.push({ code: "EXTREME_FDV_RATIO", severity: "critical", detail: `FDV is ${fdvToLiq.toFixed(1)}x pool liquidity.` });
    } else if (fdvToLiq >= 40) {
      fdvPts = 15;
      flags.push({ code: "EXTREME_FDV_RATIO", severity: "warning", detail: `FDV is ${fdvToLiq.toFixed(1)}x pool liquidity.` });
    } else if (fdvToLiq >= 15) {
      fdvPts = 7;
    }
  }

  let agePts = 0;
  if (ageHours !== null) {
    if (ageHours < 6) {
      agePts = 18;
      flags.push({ code: "FRESH_POOL", severity: "critical", detail: `Pool launched ${ageHours.toFixed(1)} hours ago.` });
    } else if (ageHours < 24) {
      agePts = 13;
      flags.push({ code: "FRESH_POOL", severity: "warning", detail: `Pool is ${ageHours.toFixed(1)} hours old.` });
    } else if (ageHours < 72) {
      agePts = 6;
    }
  } else {
    agePts = 5;
  }

  const total1h = buys1h + sells1h;
  const total24h = buys24h + sells24h;
  const sell1h = total1h > 0 ? sells1h / total1h : 0;
  const sell24h = total24h > 0 ? sells24h / total24h : 0;
  let imbPts = 0;
  if ((total1h >= 10 && sell1h >= 0.65) || (total24h >= 25 && sell24h >= 0.62)) {
    imbPts = 15;
    flags.push({ code: "SELL_PRESSURE", severity: "critical", detail: "Sells dominate recent pool order flow." });
  } else if ((total1h >= 10 && sell1h >= 0.56) || (total24h >= 25 && sell24h >= 0.55)) {
    imbPts = 9;
    flags.push({ code: "SELL_PRESSURE", severity: "warning", detail: "Sell transactions outpace buys." });
  } else if (total24h < 10) {
    imbPts = 5;
  }

  let impPts = 0;
  if (impact1Sol >= 5) {
    impPts = 15;
    flags.push({ code: "HIGH_PRICE_IMPACT", severity: "critical", detail: `Estimated 1 SOL impact is ${impact1Sol.toFixed(2)}%.` });
  } else if (impact1Sol >= 2) {
    impPts = 9;
    flags.push({ code: "HIGH_PRICE_IMPACT", severity: "warning", detail: `Estimated 1 SOL impact is ${impact1Sol.toFixed(2)}%.` });
  } else if (vol24 < 1000 && liq < 250000) {
    impPts = 10;
  }

  let secPts = 0;
  const sec = input.security || {};
  if (sec.mintAuthority === "yes") {
    secPts += 15;
    flags.push({ code: "MINT_AUTHORITY_ACTIVE", severity: "critical", detail: "Token mint authority is active." });
  }
  if (sec.freezeAuthority === "yes") {
    secPts += 15;
    flags.push({ code: "FREEZE_AUTHORITY_ACTIVE", severity: "critical", detail: "Token freeze authority is active." });
  }

  if (liq >= 250000 && (ageHours === null || ageHours >= 168) && sec.mintAuthority !== "yes" && sec.freezeAuthority !== "yes") {
    flags.push({ code: "VERIFIED_DEPTH", severity: "positive", detail: `Established reserve of ${fmtUsd(liq)}.` });
  }

  const score = Math.min(100, Math.max(0, Math.round(liqPts + fdvPts + agePts + imbPts + impPts + secPts)));
  const tier = score <= 34 ? "safe" : score <= 64 ? "caution" : "high_risk";

  return {
    score,
    tier,
    flags,
    metrics: {
      liquidityUsd: liq,
      fdvToLiquidityRatio: fdvToLiq,
      poolAgeHours: ageHours,
      buys24h,
      sells24h,
      estimatedImpact1SolPct: impact1Sol
    }
  };
}

function buildSparkline(price, chg) {
  if (!price || price <= 0) return [1, 1, 1, 1, 1];
  const back = (pct) => {
    const f = 1 + (Number(pct) || 0) / 100;
    return f > 0.01 ? price / f : price;
  };
  const p24 = back(chg.h24);
  const p6 = back(chg.h6);
  const p1 = back(chg.h1);
  const p5 = back(chg.m5);
  return [p24, (p24 + p6) / 2, p6, (p6 + p1) / 2, p1, p5, price];
}

function normalizePool(pool, includedMap, security) {
  const a = pool.attributes || {};
  const r = pool.relationships || {};
  const baseId = r.base_token?.data?.id || "";
  const baseInc = includedMap.get(baseId)?.attributes || {};
  const name = a.name || "UNKNOWN / SOL";
  const [symFallback = "UNKNOWN"] = name.split("/").map((s) => s.trim());
  const priceUsd = Number(a.base_token_price_usd) || 0;
  const quoteUsd = Number(a.quote_token_price_usd) || 0;
  const chg = a.price_change_percentage || {};
  const vol = a.volume_usd || {};
  const tx = a.transactions || {};
  const mint = baseInc.address || (baseId.includes("_") ? baseId.split("_").slice(1).join("_") : baseId);

  const risk = computeRisk({
    liquidityUsd: Number(a.reserve_in_usd) || 0,
    fdvUsd: a.fdv_usd ? Number(a.fdv_usd) : null,
    volume24hUsd: Number(vol.h24) || 0,
    buys1h: tx.h1?.buys || 0,
    sells1h: tx.h1?.sells || 0,
    buys24h: tx.h24?.buys || 0,
    sells24h: tx.h24?.sells || 0,
    poolCreatedAt: a.pool_created_at || null,
    solPriceUsd: quoteUsd,
    security
  });

  return {
    poolAddress: a.address || pool.id,
    poolName: name,
    baseTokenMint: mint,
    baseSymbol: baseInc.symbol || symFallback,
    baseName: baseInc.name || symFallback,
    priceUsd,
    priceChange24hPct: Number(chg.h24) || 0,
    liquidityUsd: Number(a.reserve_in_usd) || 0,
    volume24hUsd: Number(vol.h24) || 0,
    sparkline: buildSparkline(priceUsd, chg),
    risk
  };
}

function sparklineSvg(points, positive) {
  const safe = points.length >= 2 ? points : [1, 1];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = max - min || 1;
  const w = 68;
  const h = 26;
  const coords = safe
    .map((v, i) => {
      const x = (i / (safe.length - 1)) * w;
      const y = h - 3 - ((v - min) / span) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const stroke = positive ? "#14F195" : "#F43F5E";
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${coords}" fill="none" stroke="${stroke}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
}

function ohlcvSvg(candles, fallback) {
  const series = candles.length >= 2 ? candles.map((c) => c.close) : fallback.length >= 2 ? fallback : [1, 1];
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const w = 328;
  const h = 132;
  const stroke = series[series.length - 1] >= series[0] ? "#14F195" : "#F43F5E";
  const pts = series.map((v, i) => {
    const x = (i / Math.max(1, series.length - 1)) * w;
    const y = 10 + (h - 20) - ((v - min) / span) * (h - 20);
    return { x, y };
  });
  const line = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const area = `${line} L${w} ${h} L0 ${h} Z`;
  return `
    <div class="panel">
      <div class="kv-row">
        <span class="muted">24H HIGH ${fmtUsd(max)}</span>
        <span class="muted">24H LOW ${fmtUsd(min)}</span>
      </div>
      <svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
        <defs>
          <linearGradient id="cgFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${stroke}" stop-opacity="0.28" />
            <stop offset="100%" stop-color="${stroke}" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path d="${area}" fill="url(#cgFill)" />
        <path d="${line}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </div>
  `;
}

function tierLabel(tier) {
  if (tier === "safe") return "Safe";
  if (tier === "caution") return "Caution";
  return "High Risk";
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function loadPools() {
  state.poolsLoading = true;
  state.poolsError = null;
  render();
  try {
    if (state.proxyUrl) {
      const qs = new URLSearchParams({ mode: state.poolMode, filter: "all", limit: "25" });
      const res = await fetchJson(`${state.proxyUrl}/api/longtail/trending?${qs.toString()}`);
      state.pools = res.pools || [];
      state.proxyStatus = `Proxy (${res.meta?.provider || "live"})`;
      state.proxyModeLabel = "Zero-Key Proxy";
    } else {
      const ep = state.poolMode === "new" ? "new_pools" : "trending_pools";
      const raw = await fetchJson(`${GECKO_BASE}/networks/solana/${ep}?include=base_token,quote_token&page=1`);
      const incMap = new Map((raw.included || []).map((i) => [i.id, i]));
      state.pools = (raw.data || []).map((p) => normalizePool(p, incMap));
      state.proxyStatus = "CoinGecko Public";
      state.proxyModeLabel = "Public Fallback";
    }
  } catch (err) {
    state.poolsError = err instanceof Error ? err.message : "Failed to load Solana pools.";
  } finally {
    state.poolsLoading = false;
    updateProviderPill();
    render();
  }
}

async function loadTokenDetail(mint) {
  state.selectedMint = mint;
  state.tokenLoading = true;
  state.tokenError = null;
  state.tokenDetail = null;
  render();

  try {
    if (state.proxyUrl) {
      const detail = await fetchJson(`${state.proxyUrl}/api/token/${encodeURIComponent(mint)}`);
      state.tokenDetail = detail;
    } else {
      const tok = await fetchJson(`${GECKO_BASE}/networks/solana/tokens/${encodeURIComponent(mint)}?include=top_pools`);
      const topPoolAddr = (tok.included || []).find((i) => i.type === "pool")?.attributes?.address;
      const [info, ohlcv] = await Promise.all([
        fetchJson(`${GECKO_BASE}/networks/solana/tokens/${encodeURIComponent(mint)}/info`).catch(() => null),
        topPoolAddr
          ? fetchJson(`${GECKO_BASE}/networks/solana/pools/${encodeURIComponent(topPoolAddr)}/ohlcv/hour?aggregate=1&limit=24`).catch(() => null)
          : Promise.resolve(null)
      ]);

      const attrs = tok.data?.attributes || {};
      const infoAttrs = info?.data?.attributes || {};
      const security = {
        mintAuthority: infoAttrs.mint_authority || "unknown",
        freezeAuthority: infoAttrs.freeze_authority || "unknown",
        top10HolderPct: infoAttrs.holders?.distribution_percentage?.top_10
          ? Number(infoAttrs.holders.distribution_percentage.top_10)
          : null,
        gtScore: infoAttrs.gt_score ? Number(infoAttrs.gt_score) : null
      };

      const incMap = new Map([[tok.data.id, tok.data], ...(tok.included || []).map((i) => [i.id, i])]);
      const pools = (tok.included || [])
        .filter((i) => i.type === "pool")
        .map((p) => normalizePool(p, incMap, security))
        .sort((a, b) => b.liquidityUsd - a.liquidityUsd);

      const topPool = pools[0] || null;
      const candles = (ohlcv?.data?.attributes?.ohlcv_list || [])
        .map((row) => ({ timestamp: row[0], close: row[4] }))
        .filter((c) => c.close > 0)
        .sort((a, b) => a.timestamp - b.timestamp);

      const risk = topPool
        ? computeRisk({
            liquidityUsd: Math.max(topPool.liquidityUsd, Number(attrs.total_reserve_in_usd) || 0),
            fdvUsd: attrs.fdv_usd ? Number(attrs.fdv_usd) : null,
            volume24hUsd: Math.max(Number(attrs.volume_usd?.h24) || 0, topPool.volume24hUsd),
            buys1h: topPool.risk.metrics.buys24h,
            sells1h: topPool.risk.metrics.sells24h,
            buys24h: topPool.risk.metrics.buys24h,
            sells24h: topPool.risk.metrics.sells24h,
            poolCreatedAt: null,
            security
          })
        : computeRisk({
            liquidityUsd: Number(attrs.total_reserve_in_usd) || 0,
            fdvUsd: attrs.fdv_usd ? Number(attrs.fdv_usd) : null,
            volume24hUsd: Number(attrs.volume_usd?.h24) || 0,
            security
          });

      if (topPool) {
        risk.metrics.poolAgeHours = topPool.risk.metrics.poolAgeHours;
      }

      state.tokenDetail = {
        mint: attrs.address || mint,
        symbol: attrs.symbol || "UNKNOWN",
        name: attrs.name || attrs.symbol || "Unknown Token",
        decimals: Number(attrs.decimals) || 6,
        priceUsd: Number(attrs.price_usd) || topPool?.priceUsd || 0,
        totalLiquidityUsd: Number(attrs.total_reserve_in_usd) || topPool?.liquidityUsd || 0,
        topPool,
        security,
        ohlcv: candles,
        risk,
        meta: { provider: "geckoterminal-public" }
      };
    }
  } catch (err) {
    state.tokenError = err instanceof Error ? err.message : "Unable to load token details.";
  } finally {
    state.tokenLoading = false;
    render();
  }
}

async function loadSwapQuote() {
  const tok = state.tokenDetail;
  if (!tok) return;
  state.swapQuoteLoading = true;
  state.swapQuote = null;
  state.swapSignature = null;
  renderSwapModal();

  const lamports = String(Math.max(1, Math.round(state.swapSol * 1e9)));
  try {
    if (state.proxyUrl) {
      const qs = new URLSearchParams({
        inputMint: SOL_MINT,
        outputMint: tok.mint,
        amount: lamports,
        slippageBps: "50",
        outputDecimals: String(tok.decimals)
      });
      state.swapQuote = await fetchJson(`${state.proxyUrl}/api/swap/quote?${qs.toString()}`);
    } else {
      const qs = new URLSearchParams({
        inputMint: SOL_MINT,
        outputMint: tok.mint,
        amount: lamports,
        slippageBps: "50"
      });
      const raw = await fetchJson(`${JUPITER_BASE}/quote?${qs.toString()}`);
      const outUi = Number(raw.outAmount) / 10 ** tok.decimals;
      const impactPct = Number((Math.abs(Number(raw.priceImpactPct || 0)) * 100).toFixed(4));
      const route = (raw.routePlan || []).map((r) => r.swapInfo?.label).filter(Boolean).join(" + ") || "Jupiter Router";
      state.swapQuote = {
        outAmountUi: Number(outUi.toFixed(6)),
        priceImpactPct: impactPct,
        routeLabel: route,
        source: "jupiter-v1"
      };
    }
  } catch {
    const swapUsd = state.swapSol * 150;
    const liq = tok.totalLiquidityUsd || 0;
    const impact = liq > 0 ? Math.min(99.9, Number(((swapUsd / (liq / 2 + swapUsd)) * 100).toFixed(2))) : 15;
    const outUi = tok.priceUsd > 0 ? (swapUsd * (1 - impact / 100)) / tok.priceUsd : 0;
    state.swapQuote = {
      outAmountUi: Number(outUi.toFixed(4)),
      priceImpactPct: impact,
      routeLabel: "Pool reserve estimate",
      source: "pool-price-estimate"
    };
  } finally {
    state.swapQuoteLoading = false;
    renderSwapModal();
  }
}

function updateProviderPill() {
  const pill = document.getElementById("provider-pill");
  if (pill) pill.textContent = state.proxyStatus;
  const modeEl = document.getElementById("attribution-mode");
  if (modeEl) modeEl.textContent = state.proxyModeLabel;
}

function openToken(mint) {
  state.tab = "terminal";
  syncTabs();
  void loadTokenDetail(mint);
}

function syncTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-tab") === state.tab);
  });
}

function renderRadar(root) {
  const q = state.search.trim().toLowerCase();
  const filtered = state.pools.filter((p) => {
    if (state.filter !== "all" && p.risk.tier !== state.filter) return false;
    if (!q) return true;
    return (
      p.baseSymbol.toLowerCase().includes(q) ||
      p.baseName.toLowerCase().includes(q) ||
      p.baseTokenMint.toLowerCase().includes(q)
    );
  });

  root.innerHTML = `
    <div class="screen-head">
      <h2 class="screen-title">Long-Tail Radar</h2>
      <div class="seg-switch">
        <button type="button" class="seg-btn ${state.poolMode === "trending" ? "active" : ""}" data-mode="trending">Trending</button>
        <button type="button" class="seg-btn ${state.poolMode === "new" ? "active" : ""}" data-mode="new">New Pools</button>
      </div>
    </div>

    <div class="search-box">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" stroke="#6B768B" stroke-width="1.75" />
        <line x1="16" y1="16" x2="20.5" y2="20.5" stroke="#6B768B" stroke-width="1.75" stroke-linecap="round" />
      </svg>
      <input id="radar-search" type="text" value="${escapeHtml(state.search)}" placeholder="Search symbol or paste Solana mint" />
      <button type="button" id="radar-refresh" class="icon-btn" aria-label="Refresh pools">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
          <polyline points="19.5 4.5 19.5 9 15 9" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    <div class="filter-row">
      ${["all", "safe", "caution", "high_risk"]
        .map((key) => {
          const label = key === "all" ? "All" : tierLabel(key);
          return `<button type="button" class="filter-chip ${state.filter === key ? "active" : ""}" data-filter="${key}">${label}</button>`;
        })
        .join("")}
    </div>

    ${state.poolsError ? `<div class="err-text">${escapeHtml(state.poolsError)}</div>` : ""}

    <div class="pool-list">
      ${
        state.poolsLoading && state.pools.length === 0
          ? `<div class="muted">Loading live Solana pools...</div>`
          : filtered.length === 0
            ? `<div class="muted">No matching Solana pools.</div>`
            : filtered
                .map((p) => {
                  const pos = p.priceChange24hPct >= 0;
                  return `
                    <button type="button" class="pool-card" data-mint="${escapeHtml(p.baseTokenMint)}">
                      <div class="pool-top">
                        <div class="pool-ident">
                          <div class="pool-symbol">${escapeHtml(p.baseSymbol)}</div>
                          <div class="pool-pair">${escapeHtml(p.poolName)}</div>
                        </div>
                        ${sparklineSvg(p.sparkline, pos)}
                        <div class="pool-price-col">
                          <div class="pool-price">${fmtUsd(p.priceUsd)}</div>
                          <div class="pool-chg" style="color:${pos ? "#14F195" : "#F43F5E"}">${fmtPct(p.priceChange24hPct)}</div>
                        </div>
                      </div>
                      <div class="pool-bottom">
                        <span class="risk-badge ${p.risk.tier}">
                          <span class="risk-score-num">${p.risk.score}</span>
                          <span>${tierLabel(p.risk.tier)}</span>
                        </span>
                        <div class="metric-strip">
                          <span>Liq ${fmtUsd(p.liquidityUsd)}</span>
                          <span>Vol ${fmtUsd(p.volume24hUsd)}</span>
                          <span>Age ${fmtAge(p.risk.metrics.poolAgeHours)}</span>
                        </div>
                      </div>
                    </button>
                  `;
                })
                .join("")
      }
    </div>
  `;

  root.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.poolMode = btn.getAttribute("data-mode");
      void loadPools();
    });
  });

  root.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filter = btn.getAttribute("data-filter");
      render();
    });
  });

  const searchInput = document.getElementById("radar-search");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      state.search = e.target.value;
      render();
      const restored = document.getElementById("radar-search");
      if (restored) {
        restored.focus();
        restored.setSelectionRange(state.search.length, state.search.length);
      }
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const parsed = parseMintInput(state.search);
        if (parsed.valid && parsed.mint) openToken(parsed.mint);
      }
    });
  }

  document.getElementById("radar-refresh")?.addEventListener("click", () => {
    void loadPools();
  });

  root.querySelectorAll("[data-mint]").forEach((card) => {
    card.addEventListener("click", () => {
      openToken(card.getAttribute("data-mint"));
    });
  });
}

function renderScanner(root) {
  root.innerHTML = `
    <div class="screen-head">
      <h2 class="screen-title">Mint Scanner</h2>
    </div>

    <div class="camera-sim">
      <div class="reticle-box"></div>
    </div>

    <div class="panel">
      <h3 class="panel-title">Paste mint or link</h3>
      <textarea id="scan-input" class="textarea-input" placeholder="Base58 mint, solana: URI, GeckoTerminal or DexScreener URL"></textarea>
      ${state.scanError ? `<div class="err-text">${escapeHtml(state.scanError)}</div>` : ""}
      <button type="button" id="scan-submit" class="primary-btn">Inspect Token Risk</button>
    </div>

    <div class="panel">
      <h3 class="panel-title">Quick lookup</h3>
      <div class="sample-row">
        <button type="button" class="sample-btn" data-sample="JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN">JUP</button>
        <button type="button" class="sample-btn" data-sample="DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263">BONK</button>
        <button type="button" class="sample-btn" data-sample="So11111111111111111111111111111111111111112">SOL</button>
      </div>
    </div>
  `;

  document.getElementById("scan-submit")?.addEventListener("click", () => {
    const val = document.getElementById("scan-input")?.value || "";
    const parsed = parseMintInput(val);
    if (!parsed.valid || !parsed.mint) {
      state.scanError = parsed.error || "Invalid mint input.";
      render();
      return;
    }
    state.scanError = null;
    openToken(parsed.mint);
  });

  root.querySelectorAll("[data-sample]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.scanError = null;
      openToken(btn.getAttribute("data-sample"));
    });
  });
}

function renderTerminal(root) {
  if (state.tokenLoading) {
    root.innerHTML = `<div class="muted">Loading on-chain metrics...</div>`;
    return;
  }
  if (state.tokenError || !state.tokenDetail) {
    root.innerHTML = `<div class="err-text">${escapeHtml(state.tokenError || "Token not found.")}</div>`;
    return;
  }

  const tok = state.tokenDetail;
  const m = tok.risk.metrics;
  const totalTx = (m.buys24h || 0) + (m.sells24h || 0);
  const buyPct = totalTx > 0 ? Math.round((m.buys24h / totalTx) * 100) : 50;
  const sellPct = 100 - buyPct;
  const watched = state.watchlist.some((w) => w.mint === tok.mint);

  root.innerHTML = `
    <div class="screen-head">
      <div>
        <h2 class="screen-title">${escapeHtml(tok.symbol)}</h2>
        <div class="muted" style="font-family:var(--mono)">${shortAddr(tok.mint, 6)}</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <span class="risk-badge ${tok.risk.tier}">
          <span class="risk-score-num">${tok.risk.score}</span>
          <span>${tierLabel(tok.risk.tier)}</span>
        </span>
        <button type="button" id="toggle-watch" class="icon-btn" aria-label="Save to watchlist">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="${watched ? "#14F195" : "none"}" aria-hidden="true">
            <path d="M6 4h12v16l-6-4-6 4V4z" stroke="${watched ? "#14F195" : "#9AA5B8"}" stroke-width="1.75" stroke-linejoin="round" />
          </svg>
        </button>
      </div>
    </div>

    <div class="kv-row">
      <div style="font-size:26px;font-weight:700;font-family:var(--mono)">${fmtUsd(tok.priceUsd)}</div>
      <a class="cg-inline-link" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a>
    </div>

    ${ohlcvSvg(tok.ohlcv || [], tok.topPool?.sparkline || [])}

    <div class="metrics-grid">
      <div class="metric-tile">
        <span class="metric-tile-label">Liquidity</span>
        <span class="metric-tile-val">${fmtUsd(m.liquidityUsd)}</span>
      </div>
      <div class="metric-tile">
        <span class="metric-tile-label">FDV / Liq</span>
        <span class="metric-tile-val">${m.fdvToLiquidityRatio !== null ? `${m.fdvToLiquidityRatio.toFixed(1)}x` : "--"}</span>
      </div>
      <div class="metric-tile">
        <span class="metric-tile-label">Pool Age</span>
        <span class="metric-tile-val">${fmtAge(m.poolAgeHours)}</span>
      </div>
      <div class="metric-tile">
        <span class="metric-tile-label">1 SOL Impact</span>
        <span class="metric-tile-val">${m.estimatedImpact1SolPct.toFixed(2)}%</span>
      </div>
    </div>

    <div class="panel">
      <h3 class="panel-title">24h Order Flow</h3>
      <div class="buy-sell-labels">
        <span style="color:#14F195">Buys ${(m.buys24h || 0).toLocaleString("en-US")} (${buyPct}%)</span>
        <span style="color:#F43F5E">Sells ${(m.sells24h || 0).toLocaleString("en-US")} (${sellPct}%)</span>
      </div>
      <div class="buy-sell-track">
        <div style="flex:${Math.max(1, buyPct)};background:#14F195"></div>
        <div style="flex:${Math.max(1, sellPct)};background:#F43F5E"></div>
      </div>
    </div>

    <div class="panel">
      <h3 class="panel-title">Risk Signals</h3>
      ${
        tok.risk.flags.length === 0
          ? `<div class="muted" style="color:#14F195">No elevated risk triggers detected.</div>`
          : tok.risk.flags
              .map((flag) => {
                const col =
                  flag.severity === "critical" ? "#F43F5E" : flag.severity === "warning" ? "#F59E0B" : "#14F195";
                return `
                  <div class="flag-card" style="border-color:${col}">
                    <span class="flag-code" style="color:${col}">${escapeHtml(flag.code)}</span>
                    <span class="flag-detail">${escapeHtml(flag.detail)}</span>
                  </div>
                `;
              })
              .join("")
      }
    </div>

    <div class="panel">
      <h3 class="panel-title">On-Chain Security</h3>
      <div class="kv-row"><span class="kv-label">Mint authority</span><span class="kv-val">${escapeHtml((tok.security?.mintAuthority || "unknown").toUpperCase())}</span></div>
      <div class="kv-row"><span class="kv-label">Freeze authority</span><span class="kv-val">${escapeHtml((tok.security?.freezeAuthority || "unknown").toUpperCase())}</span></div>
      <div class="kv-row"><span class="kv-label">Top 10 holders</span><span class="kv-val">${tok.security?.top10HolderPct !== null && tok.security?.top10HolderPct !== undefined ? `${tok.security.top10HolderPct.toFixed(1)}%` : "--"}</span></div>
      <div class="kv-row"><span class="kv-label">GT Score</span><span class="kv-val">${tok.security?.gtScore !== null && tok.security?.gtScore !== undefined ? tok.security.gtScore.toFixed(1) : "--"}</span></div>
    </div>

    <button type="button" id="open-swap" class="primary-btn">Swap SOL to ${escapeHtml(tok.symbol)}</button>
  `;

  document.getElementById("toggle-watch")?.addEventListener("click", () => {
    if (watched) {
      state.watchlist = state.watchlist.filter((w) => w.mint !== tok.mint);
    } else {
      state.watchlist = [{ mint: tok.mint, symbol: tok.symbol, name: tok.name }, ...state.watchlist];
    }
    render();
  });

  document.getElementById("open-swap")?.addEventListener("click", () => {
    state.swapOpen = true;
    state.swapOverride = false;
    state.swapSignature = null;
    void loadSwapQuote();
  });
}

function renderWallet(root) {
  root.innerHTML = `
    <div class="screen-head">
      <h2 class="screen-title">Seeker Wallet</h2>
    </div>

    <div class="panel">
      <div class="kv-row">
        <h3 class="panel-title">Seed Vault MWA</h3>
        <div class="seg-switch">
          <button type="button" class="seg-btn ${state.cluster === "devnet" ? "active" : ""}" data-cluster="devnet">Devnet</button>
          <button type="button" class="seg-btn ${state.cluster === "mainnet-beta" ? "active" : ""}" data-cluster="mainnet-beta">Mainnet</button>
        </div>
      </div>

      ${
        state.wallet
          ? `
            <div class="flag-card">
              <span class="flag-code" style="color:#14F195">${escapeHtml(state.wallet.label)}</span>
              <span class="kv-val">${shortAddr(state.wallet.pubkey, 8)}</span>
              <span class="muted">Cluster: ${escapeHtml(state.cluster)}</span>
            </div>
            <button type="button" id="wallet-disconnect" class="secondary-btn">Disconnect Wallet</button>
          `
          : `
            <button type="button" id="wallet-connect" class="primary-btn">Connect Fake Wallet Sandbox</button>
          `
      }
    </div>

    <div class="panel">
      <h3 class="panel-title">Watchlist</h3>
      ${
        state.watchlist.length === 0
          ? `<div class="muted">No saved tokens.</div>`
          : state.watchlist
              .map(
                (w) => `
                  <div class="watch-row">
                    <button type="button" class="watch-open" data-open-mint="${escapeHtml(w.mint)}">
                      <div style="font-weight:700;font-size:13px">${escapeHtml(w.symbol)}</div>
                      <div class="muted" style="font-family:var(--mono)">${shortAddr(w.mint, 6)}</div>
                    </button>
                    <button type="button" class="watch-remove" data-rm-mint="${escapeHtml(w.mint)}">Remove</button>
                  </div>
                `
              )
              .join("")
      }
    </div>

    <div class="panel">
      <h3 class="panel-title">CoinGecko API Proxy</h3>
      <input id="proxy-url-input" class="text-input" type="text" value="${escapeHtml(state.proxyUrl)}" placeholder="Optional local proxy URL (http://localhost:8787)" />
      <button type="button" id="save-proxy" class="secondary-btn">Save & Check Health</button>
      <div class="kv-row"><span class="kv-label">Active source</span><span class="kv-val" style="color:#14F195">${escapeHtml(state.proxyStatus)}</span></div>
      <div class="kv-row"><span class="kv-label">API key in client</span><span class="kv-val" style="color:#14F195">None</span></div>
      <div class="kv-row"><span class="kv-label">Market data</span><a class="cg-inline-link" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Data by CoinGecko API</a></div>
    </div>
  `;

  root.querySelectorAll("[data-cluster]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.cluster = btn.getAttribute("data-cluster");
      render();
    });
  });

  document.getElementById("wallet-connect")?.addEventListener("click", () => {
    state.wallet = {
      label: "Seed Vault Fake Wallet",
      pubkey: "Seeker1111111111111111111111111111111111111"
    };
    render();
  });

  document.getElementById("wallet-disconnect")?.addEventListener("click", () => {
    state.wallet = null;
    render();
  });

  root.querySelectorAll("[data-open-mint]").forEach((btn) => {
    btn.addEventListener("click", () => openToken(btn.getAttribute("data-open-mint")));
  });

  root.querySelectorAll("[data-rm-mint]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = btn.getAttribute("data-rm-mint");
      state.watchlist = state.watchlist.filter((w) => w.mint !== m);
      render();
    });
  });

  document.getElementById("save-proxy")?.addEventListener("click", async () => {
    const val = (document.getElementById("proxy-url-input")?.value || "").trim().replace(/\/+$/, "");
    state.proxyUrl = val;
    if (!val) {
      state.proxyStatus = "CoinGecko Public";
      state.proxyModeLabel = "Public Fallback";
      updateProviderPill();
      render();
      return;
    }
    try {
      const health = await fetchJson(`${val}/health`);
      state.proxyStatus = `${health.provider} (${health.plan})`;
      state.proxyModeLabel = "Zero-Key Proxy";
    } catch {
      state.proxyStatus = "Public Fallback";
      state.proxyModeLabel = "Public Fallback";
      state.proxyUrl = "";
    }
    updateProviderPill();
    render();
  });
}

function renderSwapModal() {
  const modal = document.getElementById("swap-modal");
  if (!modal) return;
  if (!state.swapOpen || !state.tokenDetail) {
    modal.classList.add("hidden");
    modal.innerHTML = "";
    return;
  }

  const tok = state.tokenDetail;
  const q = state.swapQuote;
  const highRisk = tok.risk.score >= 65 || (q && q.priceImpactPct >= 3);
  const blocked = (q && q.priceImpactPct >= 10) || tok.security?.freezeAuthority === "yes";
  const canSign = Boolean(q) && !state.swapQuoteLoading && !blocked && (!highRisk || state.swapOverride);

  modal.classList.remove("hidden");
  modal.innerHTML = `
    <div class="swap-sheet">
      <div class="screen-head">
        <h3 class="panel-title">Swap SOL to ${escapeHtml(tok.symbol)}</h3>
        <button type="button" id="close-swap" class="seg-btn">Close</button>
      </div>

      <div class="preset-row">
        ${[0.1, 0.5, 1.0]
          .map(
            (amt) =>
              `<button type="button" class="preset-btn ${state.swapSol === amt ? "active" : ""}" data-amt="${amt}">${amt} SOL</button>`
          )
          .join("")}
      </div>

      <div class="panel">
        ${
          state.swapQuoteLoading
            ? `<div class="muted">Fetching Jupiter quote...</div>`
            : q
              ? `
                <div class="kv-row"><span class="kv-label">Estimated output</span><span class="kv-val">${q.outAmountUi.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${escapeHtml(tok.symbol)}</span></div>
                <div class="kv-row"><span class="kv-label">Price impact</span><span class="kv-val" style="color:${q.priceImpactPct >= 5 ? "#F43F5E" : q.priceImpactPct >= 2 ? "#F59E0B" : "#14F195"}">${q.priceImpactPct.toFixed(2)}%</span></div>
                <div class="kv-row"><span class="kv-label">Route</span><span class="kv-val">${escapeHtml(q.routeLabel)}</span></div>
                <div class="kv-row"><span class="kv-label">Source</span><span class="kv-val">${escapeHtml(q.source)}</span></div>
              `
              : `<div class="err-text">Quote unavailable.</div>`
        }
      </div>

      ${
        blocked
          ? `<div class="flag-card" style="border-color:#F43F5E"><span class="flag-code" style="color:#F43F5E">SWAP BLOCKED</span><span class="flag-detail">Price impact exceeds 10% or freeze authority is active.</span></div>`
          : highRisk
            ? `
              <div class="flag-card" style="border-color:#F59E0B">
                <span class="flag-code" style="color:#F59E0B">RISK WARNING</span>
                <span class="flag-detail">Elevated risk score (${tok.risk.score}/100) or price impact detected.</span>
                <button type="button" id="toggle-override" class="secondary-btn" style="margin-top:6px">
                  ${state.swapOverride ? "Override confirmed" : "Confirm high-risk override"}
                </button>
              </div>
            `
            : ""
      }

      ${
        state.swapSignature
          ? `<div class="ok-box"><strong style="color:#14F195">Signed via Seed Vault Sandbox</strong><span style="font-family:var(--mono);font-size:11px">${escapeHtml(state.swapSignature)}</span></div>`
          : ""
      }

      <button type="button" id="exec-swap" class="primary-btn" ${canSign ? "" : "disabled"}>
        Sign via MWA Seed Vault
      </button>
    </div>
  `;

  document.getElementById("close-swap")?.addEventListener("click", () => {
    state.swapOpen = false;
    renderSwapModal();
  });

  modal.querySelectorAll("[data-amt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.swapSol = Number(btn.getAttribute("data-amt"));
      void loadSwapQuote();
    });
  });

  document.getElementById("toggle-override")?.addEventListener("click", () => {
    state.swapOverride = !state.swapOverride;
    renderSwapModal();
  });

  document.getElementById("exec-swap")?.addEventListener("click", () => {
    if (!state.wallet) {
      state.wallet = {
        label: "Seed Vault Fake Wallet",
        pubkey: "Seeker1111111111111111111111111111111111111"
      };
    }
    state.swapSignature = `FakeMWA${Date.now().toString(36)}SeekerVaultTestSig`;
    renderSwapModal();
  });
}

function render() {
  const root = document.getElementById("screen-root");
  if (!root) return;
  if (state.tab === "radar") renderRadar(root);
  else if (state.tab === "scan") renderScanner(root);
  else if (state.tab === "terminal") renderTerminal(root);
  else renderWallet(root);
  renderSwapModal();
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.tab = btn.getAttribute("data-tab");
    syncTabs();
    if (state.tab === "terminal" && !state.tokenDetail && !state.tokenLoading) {
      void loadTokenDetail(state.selectedMint);
    } else {
      render();
    }
  });
});

void loadPools();
