import React from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing } from "../theme";
import { ExternalLinkIcon } from "./Icons";

const COINGECKO_API_URL = "https://www.coingecko.com/en/api";

interface CoinGeckoAttributionProps {
  isFallback?: boolean;
}

export function CoinGeckoAttribution({ isFallback = false }: CoinGeckoAttributionProps) {
  function openAttributionUrl() {
    void Linking.openURL(COINGECKO_API_URL);
  }

  return (
    <View style={styles.container}>
      {isFallback ? (
        <Text style={styles.fallbackText}>
          Mode: Public Fallback (connect zero-key proxy for Pro Analyst limits)
        </Text>
      ) : null}
      <Pressable
        onPress={openAttributionUrl}
        accessibilityRole="link"
        accessibilityLabel="Data by CoinGecko API"
        style={styles.linkRow}
      >
        <Text style={styles.linkText}>Data by CoinGecko API</Text>
        <ExternalLinkIcon size={12} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 4
  },
  fallbackText: {
    color: colors.caution,
    fontSize: 11,
    lineHeight: 15
  },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6
  },
  linkText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: "600",
    textDecorationLine: "underline"
  }
});
