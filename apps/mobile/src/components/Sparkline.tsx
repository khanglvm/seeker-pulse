import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Polyline, Stop } from "react-native-svg";
import type { OhlcvCandle } from "@seekerpulse/core";
import { colors } from "../theme";
import { formatUsd } from "../format";

interface SparklineProps {
  points: number[];
  width?: number;
  height?: number;
  positive?: boolean;
}

export function Sparkline({ points, width = 76, height = 28, positive = true }: SparklineProps) {
  const safe = points.length >= 2 ? points : [1, 1];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = max - min || 1;
  const padY = 3;

  const coords = safe
    .map((v, i) => {
      const x = (i / (safe.length - 1)) * width;
      const y = height - padY - ((v - min) / span) * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const stroke = positive ? colors.safe : colors.highRisk;

  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <Polyline
        points={coords}
        fill="none"
        stroke={stroke}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

interface OhlcvChartProps {
  candles: OhlcvCandle[];
  fallbackSeries?: number[];
  width?: number;
  height?: number;
}

export function OhlcvChart({
  candles,
  fallbackSeries = [],
  width = 328,
  height = 148
}: OhlcvChartProps) {
  const series =
    candles.length >= 2
      ? candles.map((c) => c.close)
      : fallbackSeries.length >= 2
        ? fallbackSeries
        : [1, 1];

  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const padTop = 10;
  const padBottom = 10;
  const plotHeight = height - padTop - padBottom;

  const first = series[0] ?? 0;
  const last = series[series.length - 1] ?? 0;
  const positive = last >= first;
  const stroke = positive ? colors.safe : colors.highRisk;

  const linePoints = series.map((val, idx) => {
    const x = (idx / Math.max(1, series.length - 1)) * width;
    const y = padTop + plotHeight - ((val - min) / span) * plotHeight;
    return { x, y };
  });

  const linePath = linePoints
    .map((pt, idx) => `${idx === 0 ? "M" : "L"}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L${width} ${height} L0 ${height} Z`;

  return (
    <View style={styles.chartBox}>
      <View style={styles.rangeRow}>
        <Text style={styles.rangeText}>24H HIGH {formatUsd(max)}</Text>
        <Text style={styles.rangeText}>24H LOW {formatUsd(min)}</Text>
      </View>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Defs>
          <LinearGradient id="ohlcvFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={stroke} stopOpacity={0.28} />
            <Stop offset="1" stopColor={stroke} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d={areaPath} fill="url(#ohlcvFill)" />
        <Path
          d={linePath}
          fill="none"
          stroke={stroke}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  chartBox: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12
  },
  rangeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8
  },
  rangeText: {
    color: colors.textMuted,
    fontSize: 11,
    fontFamily: "monospace"
  }
});
