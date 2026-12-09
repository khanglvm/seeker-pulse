import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { SeekerPulseApiClient } from "./api/client";
import {
  RadarIcon,
  ScanIcon,
  TerminalIcon,
  WalletIcon
} from "./components/Icons";
import { RadarScreen } from "./screens/RadarScreen";
import { ScannerScreen } from "./screens/ScannerScreen";
import { TerminalScreen } from "./screens/TerminalScreen";
import { WalletScreen, type WatchlistEntry } from "./screens/WalletScreen";
import { colors } from "./theme";
import {
  connectSeekerWallet,
  disconnectSeekerWallet,
  type SeekerWalletSession,
  type SolanaClusterMode
} from "./wallet/mwa";

type TabId = "radar" | "scan" | "terminal" | "wallet";

const DEFAULT_TOKEN_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

const INITIAL_WATCHLIST: WatchlistEntry[] = [
  {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    name: "Jupiter"
  },
  {
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    symbol: "BONK",
    name: "Bonk"
  }
];

export default function App() {
  const api = useMemo(() => new SeekerPulseApiClient(), []);
  const [tab, setTab] = useState<TabId>("radar");
  const [selectedMint, setSelectedMint] = useState<string>(DEFAULT_TOKEN_MINT);
  const [cluster, setCluster] = useState<SolanaClusterMode>("devnet");
  const [walletSession, setWalletSession] = useState<SeekerWalletSession | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>(INITIAL_WATCHLIST);

  function openToken(mint: string) {
    setSelectedMint(mint);
    setTab("terminal");
  }

  function toggleWatch(entry: WatchlistEntry) {
    setWatchlist((prev) => {
      const exists = prev.some((item) => item.mint === entry.mint);
      if (exists) return prev.filter((item) => item.mint !== entry.mint);
      return [entry, ...prev];
    });
  }

  async function handleConnectMwa(): Promise<SeekerWalletSession | null> {
    try {
      const session = await connectSeekerWallet({ cluster, useFakeWalletSandbox: false });
      setWalletSession(session);
      return session;
    } catch {
      const fallback = await connectSeekerWallet({ cluster, useFakeWalletSandbox: true });
      setWalletSession(fallback);
      return fallback;
    }
  }

  async function handleConnectFakeWallet(): Promise<void> {
    const session = await connectSeekerWallet({ cluster, useFakeWalletSandbox: true });
    setWalletSession(session);
  }

  async function handleDisconnect(): Promise<void> {
    if (!walletSession) return;
    await disconnectSeekerWallet(walletSession);
    setWalletSession(null);
  }

  const isSelectedWatched = watchlist.some((item) => item.mint === selectedMint);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        <StatusBar style="light" />

        <View style={styles.screenArea}>
          {tab === "radar" ? (
            <RadarScreen api={api} onSelectMint={openToken} />
          ) : tab === "scan" ? (
            <ScannerScreen onResolvedMint={openToken} />
          ) : tab === "terminal" ? (
            <TerminalScreen
              mint={selectedMint}
              api={api}
              walletSession={walletSession}
              isWatched={isSelectedWatched}
              onToggleWatch={toggleWatch}
              onRequestConnect={handleConnectMwa}
            />
          ) : (
            <WalletScreen
              api={api}
              walletSession={walletSession}
              cluster={cluster}
              onChangeCluster={setCluster}
              onConnectMwa={async () => {
                await handleConnectMwa();
              }}
              onConnectFakeWallet={handleConnectFakeWallet}
              onDisconnect={handleDisconnect}
              watchlist={watchlist}
              onOpenMint={openToken}
              onRemoveWatch={(mint) =>
                setWatchlist((prev) => prev.filter((item) => item.mint !== mint))
              }
            />
          )}
        </View>

        <View style={styles.tabBar}>
          <Pressable onPress={() => setTab("radar")} style={styles.tabBtn}>
            <RadarIcon
              size={20}
              color={tab === "radar" ? colors.accent : colors.textMuted}
            />
            <Text style={[styles.tabLabel, tab === "radar" && styles.tabLabelActive]}>
              Radar
            </Text>
          </Pressable>

          <Pressable onPress={() => setTab("scan")} style={styles.tabBtn}>
            <ScanIcon
              size={20}
              color={tab === "scan" ? colors.accent : colors.textMuted}
            />
            <Text style={[styles.tabLabel, tab === "scan" && styles.tabLabelActive]}>
              Scan
            </Text>
          </Pressable>

          <Pressable onPress={() => setTab("terminal")} style={styles.tabBtn}>
            <TerminalIcon
              size={20}
              color={tab === "terminal" ? colors.accent : colors.textMuted}
            />
            <Text style={[styles.tabLabel, tab === "terminal" && styles.tabLabelActive]}>
              Terminal
            </Text>
          </Pressable>

          <Pressable onPress={() => setTab("wallet")} style={styles.tabBtn}>
            <WalletIcon
              size={20}
              color={tab === "wallet" ? colors.accent : colors.textMuted}
            />
            <Text style={[styles.tabLabel, tab === "wallet" && styles.tabLabelActive]}>
              Wallet
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg
  },
  screenArea: {
    flex: 1
  },
  tabBar: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: 8
  },
  tabBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4
  },
  tabLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "600"
  },
  tabLabelActive: {
    color: colors.accent
  }
});
