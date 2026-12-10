import React, { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { parseMintInput } from "@seekerpulse/core";
import { CoinGeckoAttribution } from "../components/CoinGeckoAttribution";
import { ScanIcon } from "../components/Icons";
import { colors, radii, spacing } from "../theme";

interface ScannerScreenProps {
  onResolvedMint: (mint: string) => void;
}

const SAMPLE_MINTS = [
  { label: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { label: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { label: "SOL", mint: "So11111111111111111111111111111111111111112" }
] as const;

export function ScannerScreen({ onResolvedMint }: ScannerScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [manualInput, setManualInput] = useState("");
  const [scanLocked, setScanLocked] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  function resolveRawPayload(raw: string) {
    const parsed = parseMintInput(raw);
    if (!parsed.valid || !parsed.mint) {
      setFeedback(parsed.error ?? "Invalid Solana mint or link.");
      return;
    }
    setFeedback(null);
    onResolvedMint(parsed.mint);
  }

  function handleBarcodeScanned(event: BarcodeScanningResult) {
    if (scanLocked || !event.data) return;
    setScanLocked(true);
    const parsed = parseMintInput(event.data);
    if (parsed.valid && parsed.mint) {
      setFeedback(null);
      onResolvedMint(parsed.mint);
    } else {
      setFeedback(parsed.error ?? "QR code does not contain a Solana mint.");
    }
    setTimeout(() => setScanLocked(false), 1800);
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Mint Scanner</Text>

      <View style={styles.cameraCard}>
        {permission?.granted ? (
          <View style={styles.cameraWrap}>
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={handleBarcodeScanned}
            />
            <View style={styles.reticle} />
          </View>
        ) : (
          <View style={styles.permissionBox}>
            <ScanIcon size={28} color={colors.accent} />
            <Text style={styles.permissionTitle}>Camera access required</Text>
            <Pressable
              onPress={() => void requestPermission()}
              style={styles.permissionBtn}
            >
              <Text style={styles.permissionBtnText}>Grant Camera Access</Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.manualCard}>
        <Text style={styles.sectionTitle}>Paste mint or link</Text>
        <TextInput
          value={manualInput}
          onChangeText={setManualInput}
          placeholder="Base58 mint, solana: URI, GeckoTerminal or DexScreener URL"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          multiline
          style={styles.input}
        />
        {feedback ? <Text style={styles.errorText}>{feedback}</Text> : null}
        <Pressable
          onPress={() => resolveRawPayload(manualInput)}
          style={styles.inspectBtn}
        >
          <Text style={styles.inspectBtnText}>Inspect Token Risk</Text>
        </Pressable>
      </View>

      <View style={styles.quickCard}>
        <Text style={styles.sectionTitle}>Quick lookup</Text>
        <View style={styles.sampleRow}>
          {SAMPLE_MINTS.map((item) => (
            <Pressable
              key={item.label}
              onPress={() => onResolvedMint(item.mint)}
              style={styles.sampleBtn}
            >
              <Text style={styles.sampleText}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <CoinGeckoAttribution />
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
    gap: spacing.lg
  },
  heading: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: "700"
  },
  cameraCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    overflow: "hidden",
    height: 260
  },
  cameraWrap: {
    flex: 1,
    position: "relative",
    alignItems: "center",
    justifyContent: "center"
  },
  camera: {
    ...StyleSheet.absoluteFill
  },
  reticle: {
    width: 170,
    height: 170,
    borderWidth: 2,
    borderColor: colors.accent,
    borderRadius: radii.md,
    backgroundColor: "transparent"
  },
  permissionBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.md,
    padding: spacing.lg
  },
  permissionTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "600"
  },
  permissionBtn: {
    backgroundColor: colors.accent,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radii.md
  },
  permissionBtnText: {
    color: colors.bg,
    fontSize: 14,
    fontWeight: "700"
  },
  manualCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.md
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: "700"
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    color: colors.textPrimary,
    fontSize: 13,
    fontFamily: "monospace",
    padding: spacing.md,
    minHeight: 72,
    textAlignVertical: "top"
  },
  inspectBtn: {
    backgroundColor: colors.accent,
    paddingVertical: 13,
    borderRadius: radii.md,
    alignItems: "center"
  },
  inspectBtnText: {
    color: colors.bg,
    fontSize: 14,
    fontWeight: "700"
  },
  errorText: {
    color: colors.highRisk,
    fontSize: 12
  },
  quickCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.md
  },
  sampleRow: {
    flexDirection: "row",
    gap: spacing.sm
  },
  sampleBtn: {
    flex: 1,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingVertical: 10,
    alignItems: "center"
  },
  sampleText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "700",
    fontFamily: "monospace"
  }
});
