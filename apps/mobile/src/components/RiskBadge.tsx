import React from "react";
import { StyleSheet, Text, View } from "react-native";
import type { RiskTier } from "@seekerpulse/core";
import { colors, radii } from "../theme";

interface RiskBadgeProps {
  score: number;
  tier: RiskTier;
}

export function RiskBadge({ score, tier }: RiskBadgeProps) {
  const palette =
    tier === "safe"
      ? { bg: colors.safeBg, fg: colors.safe, label: "Safe" }
      : tier === "caution"
        ? { bg: colors.cautionBg, fg: colors.caution, label: "Caution" }
        : { bg: colors.highRiskBg, fg: colors.highRisk, label: "High Risk" };

  return (
    <View style={[styles.badge, { backgroundColor: palette.bg, borderColor: palette.fg }]}>
      <Text style={[styles.score, { color: palette.fg }]}>{score}</Text>
      <Text style={[styles.label, { color: palette.fg }]}>{palette.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.sm,
    borderWidth: 1
  },
  score: {
    fontSize: 12,
    fontWeight: "700",
    fontFamily: "monospace"
  },
  label: {
    fontSize: 11,
    fontWeight: "600"
  }
});
