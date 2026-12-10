import React, { useEffect, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import type { ProxyHealthResponse, SeekerPulseApiClient } from "../api/client";
import type { SeekerWalletSession, SolanaClusterMode } from "../wallet/mwa";
import { CoinGeckoAttribution } from "../components/CoinGeckoAttribution";
import { shortenAddress } from "../format";
import { colors, radii, spacing } from "../theme";

export interface WatchlistEntry {
  mint: string;
  symbol: string;
  name: string;
}

interface WalletScreenProps {
  api: SeekerPulseApiClient;
  walletSession: SeekerWalletSession | null;
  cluster: SolanaClusterMode;
  onChangeCluster: (cluster: SolanaClusterMode) => void;
  onConnectMwa: () => Promise<void>;
  onConnectFakeWallet: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  watchlist: WatchlistEntry[];
  onOpenMint: (mint: string) => void;
  onRemoveWatch: (mint: string) => void;
}

export function WalletScreen({
  api,
  walletSession,
  cluster,
  onChangeCluster,
  onConnectMwa,
  onConnectFakeWallet,
  onDisconnect,
  watchlist,
  onOpenMint,
  onRemoveWatch
}: WalletScreenProps) {
  const [proxyUrlInput, setProxyUrlInput] = useState(api.getProxyUrl());
  const [health, setHealth] = useState<ProxyHealthResponse | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  async function refreshHealth() {
    setCheckingHealth(true);
    const result = await api.checkHealth();
    setHealth(result);
    setCheckingHealth(false);
  }

  useEffect(() => {
    void refreshHealth();
  }, []);

  function applyProxyUrl() {
    api.setProxyUrl(proxyUrlInput);
    void refreshHealth();
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Seeker Wallet</Text>

      <View style={styles.panel}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Seed Vault MWA</Text>
          <View style={styles.clusterSwitch}>
            {(["devnet", "mainnet-beta"] as const).map((c) => {
              const active = cluster === c;
              return (
                <Pressable
                  key={c}
                  onPress={() => onChangeCluster(c)}
                  style={[styles.clusterBtn, active && styles.clusterBtnActive]}
                >
                  <Text style={[styles.clusterText, active && styles.clusterTextActive]}>
                    {c === "mainnet-beta" ? "Mainnet" : "Devnet"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {walletSession ? (
          <View style={styles.connectedBox}>
            <Text style={styles.walletLabel}>{walletSession.accountLabel}</Text>
            <Text style={styles.pubkeyText}>{shortenAddress(walletSession.publicKeyBase58, 8)}</Text>
            <Text style={styles.metaText}>
              Mode: {walletSession.mode} ({walletSession.cluster})
            </Text>
            <Pressable onPress={() => void onDisconnect()} style={styles.secondaryBtn}>
              <Text style={styles.secondaryBtnText}>Disconnect Wallet</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.connectActions}>
            <Pressable onPress={() => void onConnectMwa()} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>Connect Seed Vault (MWA)</Text>
            </Pressable>
            <Pressable onPress={() => void onConnectFakeWallet()} style={styles.secondaryBtn}>
              <Text style={styles.secondaryBtnText}>Use Fake Wallet Sandbox</Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Watchlist</Text>
        {watchlist.length === 0 ? (
          <Text style={styles.metaText}>No saved tokens.</Text>
        ) : (
          watchlist.map((item) => (
            <View key={item.mint} style={styles.watchRow}>
              <Pressable onPress={() => onOpenMint(item.mint)} style={styles.watchMain}>
                <Text style={styles.watchSymbol}>{item.symbol}</Text>
                <Text style={styles.watchMint}>{shortenAddress(item.mint, 6)}</Text>
              </Pressable>
              <Pressable onPress={() => onRemoveWatch(item.mint)} style={styles.removeBtn}>
                <Text style={styles.removeText}>Remove</Text>
              </Pressable>
            </View>
          ))
        )}
      </View>

      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>CoinGecko API Proxy</Text>
        <TextInput
          value={proxyUrlInput}
          onChangeText={setProxyUrlInput}
          placeholder="http://10.0.2.2:8787"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
        />
        <Pressable onPress={applyProxyUrl} style={styles.secondaryBtn}>
          <Text style={styles.secondaryBtnText}>
            {checkingHealth ? "Checking Proxy" : "Save & Check Health"}
          </Text>
        </Pressable>
        <View style={styles.kvRow}>
          <Text style={styles.metaText}>Proxy status</Text>
          <Text style={[styles.kvVal, { color: health ? colors.safe : colors.caution }]}>
            {health ? `${health.provider} (${health.plan})` : "Public Fallback"}
          </Text>
        </View>
        <View style={styles.kvRow}>
          <Text style={styles.metaText}>API key in APK</Text>
          <Text style={[styles.kvVal, { color: colors.safe }]}>None</Text>
        </View>
      </View>

      <CoinGeckoAttribution isFallback={!health} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md
  },
  heading: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: "700"
  },
  panel: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm
  },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "700"
  },
  clusterSwitch: {
    flexDirection: "row",
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 2
  },
  clusterBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4
  },
  clusterBtnActive: {
    backgroundColor: colors.surfaceElevated
  },
  clusterText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "600"
  },
  clusterTextActive: {
    color: colors.textPrimary
  },
  connectedBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 6
  },
  walletLabel: {
    color: colors.accent,
    fontSize: 14,
    fontWeight: "700"
  },
  pubkeyText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontFamily: "monospace"
  },
  connectActions: {
    gap: spacing.sm
  },
  primaryBtn: {
    backgroundColor: colors.accent,
    paddingVertical: 12,
    borderRadius: radii.md,
    alignItems: "center"
  },
  primaryBtnText: {
    color: colors.bg,
    fontSize: 14,
    fontWeight: "700"
  },
  secondaryBtn: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: 10,
    borderRadius: radii.md,
    alignItems: "center"
  },
  secondaryBtnText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "600"
  },
  watchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10
  },
  watchMain: {
    flex: 1,
    gap: 2
  },
  watchSymbol: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: "700"
  },
  watchMint: {
    color: colors.textMuted,
    fontSize: 11,
    fontFamily: "monospace"
  },
  removeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4
  },
  removeText: {
    color: colors.highRisk,
    fontSize: 12,
    fontWeight: "600"
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    color: colors.textPrimary,
    fontSize: 13,
    fontFamily: "monospace",
    paddingHorizontal: spacing.md,
    paddingVertical: 10
  },
  kvRow: {
    flexDirection: "row",
    justifyContent: "space-between"
  },
  metaText: {
    color: colors.textSecondary,
    fontSize: 12
  },
  kvVal: {
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace"
  }
});
