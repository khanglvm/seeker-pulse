import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, radii } from "../theme";

interface BuySellBarProps {
  buys: number;
  sells: number;
}

export function BuySellBar({ buys, sells }: BuySellBarProps) {
  const total = buys + sells;
  const buyPct = total > 0 ? Math.round((buys / total) * 100) : 50;
  const sellPct = 100 - buyPct;

  return (
    <View style={styles.container}>
      <View style={styles.labelRow}>
        <Text style={[styles.countText, { color: colors.buy }]}>
          Buys {buys.toLocaleString("en-US")} ({buyPct}%)
        </Text>
        <Text style={[styles.countText, { color: colors.sell }]}>
          Sells {sells.toLocaleString("en-US")} ({sellPct}%)
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.buyFill, { flex: Math.max(1, buyPct) }]} />
        <View style={[styles.sellFill, { flex: Math.max(1, sellPct) }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 6
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between"
  },
  countText: {
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "monospace"
  },
  track: {
    height: 8,
    borderRadius: radii.pill,
    overflow: "hidden",
    flexDirection: "row",
    backgroundColor: colors.surfaceElevated
  },
  buyFill: {
    backgroundColor: colors.buy
  },
  sellFill: {
    backgroundColor: colors.sell
  }
});
