import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from "react-native";
import type { TokenDetailResponse } from "@seekerpulse/core";
import type { SeekerPulseApiClient } from "../api/client";
import type { SeekerWalletSession } from "../wallet/mwa";
import { BuySellBar } from "../components/BuySellBar";
import { CoinGeckoAttribution } from "../components/CoinGeckoAttribution";
import { BookmarkIcon, ShieldIcon, SwapIcon } from "../components/Icons";
import { RiskBadge } from "../components/RiskBadge";
import { OhlcvChart } from "../components/Sparkline";
import { SwapDrawer } from "../components/SwapDrawer";
import { formatAgeHours, formatUsd, shortenAddress } from "../format";
import { colors, radii, spacing } from "../theme";

interface TerminalScreenProps {
  mint: string;
  api: SeekerPulseApiClient;
  walletSession: SeekerWalletSession | null;
  isWatched: boolean;
  onToggleWatch: (token: { mint: string; symbol: string; name: string }) => void;
  onRequestConnect: () => Promise<SeekerWalletSession | null>;
}

export function TerminalScreen({
  mint,
  api,
  walletSession,
  isWatched,
  onToggleWatch,
  onRequestConnect
}: TerminalScreenProps) {
  const [token, setToken] = useState<TokenDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [swapOpen, setSwapOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    api
      .getTokenDetail(mint)
      .then((res) => {
        if (active) setToken(res);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load token data.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mint, api]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  if (error || !token) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error ?? "Token not found."}</Text>
      </View>
    );
  }

  const m = token.risk.metrics;
  const isFallback =
    token.meta.provider === "geckoterminal-public" || token.meta.fallbackUsed;

  return (
    <View style={styles.root}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <View style={styles.titleBlock}>
            <Text style={styles.symbolHeading}>{token.symbol}</Text>
            <Text style={styles.mintText}>{shortenAddress(token.mint, 6)}</Text>
          </View>
          <View style={styles.headerActions}>
            <RiskBadge score={token.risk.score} tier={token.risk.tier} />
            <Pressable
              onPress={() =>
                onToggleWatch({ mint: token.mint, symbol: token.symbol, name: token.name })
              }
              style={styles.watchBtn}
            >
              <BookmarkIcon
                size={18}
                color={isWatched ? colors.accent : colors.textSecondary}
                filled={isWatched}
              />
            </Pressable>
          </View>
        </View>

        <View style={styles.priceRow}>
          <Text style={styles.priceMain}>{formatUsd(token.priceUsd)}</Text>
          <Text style={styles.providerTag}>{token.meta.provider}</Text>
        </View>

        <CoinGeckoAttribution isFallback={isFallback} />

        <OhlcvChart
          candles={token.ohlcv}
          fallbackSeries={token.topPool?.sparkline ?? []}
        />

        <View style={styles.metricsGrid}>
          <View style={styles.metricCard}>
            <Text style={styles.metricName}>Liquidity</Text>
            <Text style={styles.metricVal}>{formatUsd(m.liquidityUsd)}</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricName}>FDV / Liq</Text>
            <Text style={styles.metricVal}>
              {m.fdvToLiquidityRatio !== null ? `${m.fdvToLiquidityRatio.toFixed(1)}x` : "--"}
            </Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricName}>Pool Age</Text>
            <Text style={styles.metricVal}>{formatAgeHours(m.poolAgeHours)}</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricName}>1 SOL Impact</Text>
            <Text style={styles.metricVal}>{m.estimatedImpact1SolPct.toFixed(2)}%</Text>
          </View>
        </View>

        <View style={styles.panel}>
          <Text style={styles.sectionTitle}>24h Order Flow</Text>
          <BuySellBar buys={m.buys24h} sells={m.sells24h} />
        </View>

        <View style={styles.panel}>
          <View style={styles.panelHeader}>
            <ShieldIcon size={16} color={colors.accent} />
            <Text style={styles.sectionTitle}>Risk Signals</Text>
          </View>
          <View style={styles.flagWrap}>
            {token.risk.flags.length === 0 ? (
              <Text style={styles.cleanText}>No elevated risk triggers detected.</Text>
            ) : (
              token.risk.flags.map((flag) => {
                const chipColor =
                  flag.severity === "critical"
                    ? colors.highRisk
                    : flag.severity === "warning"
                      ? colors.caution
                      : colors.safe;
                return (
                  <View
                    key={`${flag.code}-${flag.label}`}
                    style={[styles.flagCard, { borderColor: chipColor }]}
                  >
                    <Text style={[styles.flagCode, { color: chipColor }]}>{flag.code}</Text>
                    <Text style={styles.flagDetail}>{flag.detail}</Text>
                  </View>
                );
              })
            )}
          </View>
        </View>

        <View style={styles.panel}>
          <Text style={styles.sectionTitle}>On-Chain Security</Text>
          <View style={styles.secRow}>
            <Text style={styles.secLabel}>Mint authority</Text>
            <Text style={styles.secVal}>{token.security.mintAuthority.toUpperCase()}</Text>
          </View>
          <View style={styles.secRow}>
            <Text style={styles.secLabel}>Freeze authority</Text>
            <Text style={styles.secVal}>{token.security.freezeAuthority.toUpperCase()}</Text>
          </View>
          <View style={styles.secRow}>
            <Text style={styles.secLabel}>Top 10 holders</Text>
            <Text style={styles.secVal}>
              {token.security.top10HolderPct !== null
                ? `${token.security.top10HolderPct.toFixed(1)}%`
                : "--"}
            </Text>
          </View>
          <View style={styles.secRow}>
            <Text style={styles.secLabel}>GT Score</Text>
            <Text style={styles.secVal}>
              {token.security.gtScore !== null ? token.security.gtScore.toFixed(1) : "--"}
            </Text>
          </View>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable onPress={() => setSwapOpen(true)} style={styles.swapCta}>
          <SwapIcon size={18} color={colors.bg} />
          <Text style={styles.swapCtaText}>Swap SOL to {token.symbol}</Text>
        </Pressable>
      </View>

      <SwapDrawer
        visible={swapOpen}
        onClose={() => setSwapOpen(false)}
        token={token}
        api={api}
        walletSession={walletSession}
        onRequestConnect={onRequestConnect}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg
  },
  scroll: {
    flex: 1
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: 92
  },
  center: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg
  },
  errorText: {
    color: colors.highRisk,
    fontSize: 14
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  titleBlock: {
    gap: 2
  },
  symbolHeading: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: "700"
  },
  mintText: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: "monospace"
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm
  },
  watchBtn: {
    padding: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  priceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline"
  },
  priceMain: {
    color: colors.textPrimary,
    fontSize: 28,
    fontWeight: "700",
    fontFamily: "monospace"
  },
  providerTag: {
    color: colors.textMuted,
    fontSize: 11,
    fontFamily: "monospace"
  },
  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm
  },
  metricCard: {
    width: "48.5%",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: 4
  },
  metricName: {
    color: colors.textMuted,
    fontSize: 12
  },
  metricVal: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: "700",
    fontFamily: "monospace"
  },
  panel: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm
  },
  panelHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "700"
  },
  flagWrap: {
    gap: spacing.sm
  },
  flagCard: {
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.sm,
    backgroundColor: colors.bg,
    gap: 3
  },
  flagCode: {
    fontSize: 11,
    fontWeight: "700",
    fontFamily: "monospace"
  },
  flagDetail: {
    color: colors.textSecondary,
    fontSize: 12
  },
  cleanText: {
    color: colors.safe,
    fontSize: 13
  },
  secRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 3
  },
  secLabel: {
    color: colors.textSecondary,
    fontSize: 13
  },
  secVal: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: "monospace"
  },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    padding: spacing.md
  },
  swapCta: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8
  },
  swapCtaText: {
    color: colors.bg,
    fontSize: 15,
    fontWeight: "700"
  }
});
