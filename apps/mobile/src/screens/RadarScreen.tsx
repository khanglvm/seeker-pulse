import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import {
  parseMintInput,
  type LongTailPoolItem,
  type RiskTier
} from "@seekerpulse/core";
import type { SeekerPulseApiClient } from "../api/client";
import { CoinGeckoAttribution } from "../components/CoinGeckoAttribution";
import { RiskBadge } from "../components/RiskBadge";
import { Sparkline } from "../components/Sparkline";
import { RefreshIcon, SearchIcon } from "../components/Icons";
import { formatAgeHours, formatPct, formatUsd } from "../format";
import { colors, radii, spacing } from "../theme";

type FilterMode = "all" | RiskTier;

interface RadarScreenProps {
  api: SeekerPulseApiClient;
  onSelectMint: (mint: string) => void;
}

const FILTER_OPTIONS: Array<{ key: FilterMode; label: string }> = [
  { key: "all", label: "All" },
  { key: "safe", label: "Safe" },
  { key: "caution", label: "Caution" },
  { key: "high_risk", label: "High Risk" }
];

export function RadarScreen({ api, onSelectMint }: RadarScreenProps) {
  const [poolMode, setPoolMode] = useState<"trending" | "new">("trending");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [search, setSearch] = useState("");
  const [pools, setPools] = useState<LongTailPoolItem[]>([]);
  const [dataSource, setDataSource] = useState<"proxy" | "public-fallback">("public-fallback");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPools = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await api.getTrendingPools({
          mode: poolMode,
          filter,
          query: search.trim(),
          limit: 25
        });
        setPools(res.pools);
        setDataSource(res.source);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Unable to load Solana pools.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, poolMode, filter, search]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPools(false);
    }, 180);
    return () => clearTimeout(timer);
  }, [loadPools]);

  function handleSearchSubmit() {
    const parsed = parseMintInput(search);
    if (parsed.valid && parsed.mint) {
      onSelectMint(parsed.mint);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <Text style={styles.heading}>Long-Tail Radar</Text>
        <View style={styles.modeSwitch}>
          <Pressable
            onPress={() => setPoolMode("trending")}
            style={[styles.modeBtn, poolMode === "trending" && styles.modeBtnActive]}
          >
            <Text style={[styles.modeText, poolMode === "trending" && styles.modeTextActive]}>
              Trending
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setPoolMode("new")}
            style={[styles.modeBtn, poolMode === "new" && styles.modeBtnActive]}
          >
            <Text style={[styles.modeText, poolMode === "new" && styles.modeTextActive]}>
              New Pools
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.searchRow}>
        <SearchIcon size={16} color={colors.textMuted} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          onSubmitEditing={handleSearchSubmit}
          placeholder="Search symbol or paste Solana mint"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={styles.searchInput}
        />
        <Pressable onPress={() => void loadPools(true)} style={styles.refreshBtn}>
          <RefreshIcon size={15} color={colors.textSecondary} />
        </Pressable>
      </View>

      <View style={styles.filterRow}>
        {FILTER_OPTIONS.map((opt) => {
          const active = filter === opt.key;
          return (
            <Pressable
              key={opt.key}
              onPress={() => setFilter(opt.key)}
              style={[styles.filterChip, active && styles.filterChipActive]}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {error ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void loadPools(false)} style={styles.retryBtn}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {loading && pools.length === 0 ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color={colors.accent} size="large" />
        </View>
      ) : (
        <FlatList
          data={pools}
          keyExtractor={(item) => item.poolAddress}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadPools(true)}
              tintColor={colors.accent}
            />
          }
          ListEmptyComponent={
            <View style={styles.centerBox}>
              <Text style={styles.emptyText}>No matching Solana pools.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const positive = item.priceChange24hPct >= 0;
            return (
              <Pressable
                onPress={() => onSelectMint(item.baseTokenMint)}
                style={styles.poolCard}
              >
                <View style={styles.poolTopRow}>
                  <View style={styles.symbolBlock}>
                    <Text style={styles.symbolText} numberOfLines={1}>
                      {item.baseSymbol}
                    </Text>
                    <Text style={styles.pairText} numberOfLines={1}>
                      {item.poolName}
                    </Text>
                  </View>
                  <Sparkline points={item.sparkline} positive={positive} />
                  <View style={styles.priceBlock}>
                    <Text style={styles.priceText}>{formatUsd(item.priceUsd)}</Text>
                    <Text
                      style={[
                        styles.changeText,
                        { color: positive ? colors.safe : colors.highRisk }
                      ]}
                    >
                      {formatPct(item.priceChange24hPct)}
                    </Text>
                  </View>
                </View>

                <View style={styles.poolBottomRow}>
                  <RiskBadge score={item.risk.score} tier={item.risk.tier} />
                  <View style={styles.metricRow}>
                    <Text style={styles.metricLabel}>Liq {formatUsd(item.liquidityUsd)}</Text>
                    <Text style={styles.metricLabel}>Vol {formatUsd(item.volume24hUsd)}</Text>
                    <Text style={styles.metricLabel}>
                      Age {formatAgeHours(item.risk.metrics.poolAgeHours)}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}

      <View style={styles.attributionFooter}>
        <CoinGeckoAttribution isFallback={dataSource === "public-fallback"} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.md
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  heading: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: "700"
  },
  modeSwitch: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 2
  },
  modeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.sm
  },
  modeBtnActive: {
    backgroundColor: colors.surfaceElevated
  },
  modeText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "600"
  },
  modeTextActive: {
    color: colors.textPrimary
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    gap: spacing.sm
  },
  searchInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 14,
    paddingVertical: 11
  },
  refreshBtn: {
    padding: 4
  },
  filterRow: {
    flexDirection: "row",
    gap: spacing.sm
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  filterChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentDim
  },
  filterText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: "600"
  },
  filterTextActive: {
    color: colors.accent
  },
  listContent: {
    gap: spacing.sm,
    paddingBottom: spacing.xl
  },
  poolCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm
  },
  poolTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm
  },
  symbolBlock: {
    flex: 1
  },
  symbolText: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: "700"
  },
  pairText: {
    color: colors.textMuted,
    fontSize: 12
  },
  priceBlock: {
    alignItems: "flex-end",
    minWidth: 82
  },
  priceText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "700",
    fontFamily: "monospace"
  },
  changeText: {
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace"
  },
  poolBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm
  },
  metricRow: {
    flexDirection: "row",
    gap: spacing.md
  },
  metricLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontFamily: "monospace"
  },
  centerBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 14
  },
  errorCard: {
    backgroundColor: colors.highRiskBg,
    borderWidth: 1,
    borderColor: colors.highRisk,
    borderRadius: radii.md,
    padding: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  errorText: {
    color: colors.textPrimary,
    fontSize: 13,
    flex: 1
  },
  retryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.sm,
    backgroundColor: colors.bg
  },
  retryText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: "600"
  },
  attributionFooter: {
    paddingBottom: spacing.sm
  }
});
