import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View
} from "react-native";
import {
  SOL_MINT,
  evaluateSwapGuardrails,
  type SwapQuoteResponse,
  type TokenDetailResponse
} from "@seekerpulse/core";
import type { SeekerPulseApiClient } from "../api/client";
import {
  executeMwaSwap,
  type SeekerWalletSession,
  type SwapExecutionResult
} from "../wallet/mwa";
import { colors, radii, spacing } from "../theme";
import { AlertIcon, SwapIcon } from "./Icons";
import { CoinGeckoAttribution } from "./CoinGeckoAttribution";

const PRESET_SOL_AMOUNTS = [0.1, 0.5, 1.0] as const;

interface SwapDrawerProps {
  visible: boolean;
  onClose: () => void;
  token: TokenDetailResponse;
  api: SeekerPulseApiClient;
  walletSession: SeekerWalletSession | null;
  onRequestConnect: () => Promise<SeekerWalletSession | null>;
}

export function SwapDrawer({
  visible,
  onClose,
  token,
  api,
  walletSession,
  onRequestConnect
}: SwapDrawerProps) {
  const [amountSol, setAmountSol] = useState<number>(0.1);
  const [quote, setQuote] = useState<SwapQuoteResponse | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [overrideAck, setOverrideAck] = useState(false);
  const [signing, setSigning] = useState(false);
  const [txResult, setTxResult] = useState<SwapExecutionResult | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoadingQuote(true);
    setQuoteError(null);
    setTxResult(null);
    setTxError(null);
    setOverrideAck(false);

    api
      .getSwapQuote({
        outputMint: token.mint,
        amountSol,
        outputDecimals: token.decimals,
        outputPriceUsd: token.priceUsd,
        liquidityUsd: token.totalLiquidityUsd
      })
      .then((res) => {
        if (active) setQuote(res);
      })
      .catch((err: unknown) => {
        if (active) setQuoteError(err instanceof Error ? err.message : "Quote unavailable.");
      })
      .finally(() => {
        if (active) setLoadingQuote(false);
      });

    return () => {
      active = false;
    };
  }, [visible, amountSol, token.mint, token.decimals, token.priceUsd, token.totalLiquidityUsd, api]);

  const guardrail = quote
    ? evaluateSwapGuardrails({
        amountSol,
        priceImpactPct: quote.priceImpactPct,
        slippageBps: quote.slippageBps,
        risk: token.risk
      })
    : null;

  const canSign =
    Boolean(quote) &&
    !loadingQuote &&
    !signing &&
    guardrail?.status !== "block" &&
    (!guardrail?.requiresExplicitOverride || overrideAck);

  async function handleSignSwap() {
    if (!quote) return;
    setTxError(null);
    setSigning(true);
    try {
      const session = walletSession ?? (await onRequestConnect());
      if (!session) {
        setTxError("Connect Seeker Seed Vault before signing.");
        return;
      }
      const result = await executeMwaSwap({
        session,
        inputMint: SOL_MINT,
        outputMint: token.mint,
        inAmountLamports: quote.inAmount,
        slippageBps: quote.slippageBps
      });
      setTxResult(result);
    } catch (err: unknown) {
      setTxError(err instanceof Error ? err.message : "Wallet signing was cancelled.");
    } finally {
      setSigning(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Swap SOL to {token.symbol}</Text>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>

          <View style={styles.presetRow}>
            {PRESET_SOL_AMOUNTS.map((preset) => {
              const selected = amountSol === preset;
              return (
                <Pressable
                  key={preset}
                  onPress={() => setAmountSol(preset)}
                  style={[styles.presetBtn, selected && styles.presetBtnActive]}
                >
                  <Text style={[styles.presetText, selected && styles.presetTextActive]}>
                    {preset} SOL
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.quoteCard}>
            {loadingQuote ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={colors.accent} size="small" />
                <Text style={styles.metaText}>Fetching Jupiter route</Text>
              </View>
            ) : quoteError ? (
              <Text style={styles.errorText}>{quoteError}</Text>
            ) : quote ? (
              <>
                <View style={styles.kvRow}>
                  <Text style={styles.kvLabel}>Estimated output</Text>
                  <Text style={styles.kvValue}>
                    {quote.outAmountUi.toLocaleString("en-US", { maximumFractionDigits: 4 })}{" "}
                    {token.symbol}
                  </Text>
                </View>
                <View style={styles.kvRow}>
                  <Text style={styles.kvLabel}>Price impact</Text>
                  <Text
                    style={[
                      styles.kvValue,
                      {
                        color:
                          quote.priceImpactPct >= 5
                            ? colors.highRisk
                            : quote.priceImpactPct >= 2
                              ? colors.caution
                              : colors.safe
                      }
                    ]}
                  >
                    {quote.priceImpactPct.toFixed(2)}%
                  </Text>
                </View>
                <View style={styles.kvRow}>
                  <Text style={styles.kvLabel}>Route</Text>
                  <Text style={styles.kvValue}>{quote.routeLabel}</Text>
                </View>
                <View style={styles.kvRow}>
                  <Text style={styles.kvLabel}>Source</Text>
                  <Text style={styles.kvValue}>{quote.source}</Text>
                </View>
              </>
            ) : null}
          </View>

          {guardrail && guardrail.reasons.length > 0 ? (
            <View
              style={[
                styles.guardrailBox,
                guardrail.status === "block" ? styles.guardrailBlock : styles.guardrailWarn
              ]}
            >
              <View style={styles.guardrailHead}>
                <AlertIcon
                  size={15}
                  color={guardrail.status === "block" ? colors.highRisk : colors.caution}
                />
                <Text
                  style={[
                    styles.guardrailTitle,
                    { color: guardrail.status === "block" ? colors.highRisk : colors.caution }
                  ]}
                >
                  {guardrail.status === "block" ? "Swap Blocked" : "Risk Warning"}
                </Text>
              </View>
              {guardrail.reasons.map((reason) => (
                <Text key={reason} style={styles.guardrailReason}>
                  {reason}
                </Text>
              ))}
              {guardrail.requiresExplicitOverride ? (
                <Pressable
                  onPress={() => setOverrideAck((v) => !v)}
                  style={styles.overrideToggle}
                >
                  <Text style={styles.overrideText}>
                    {overrideAck ? "Override confirmed" : "Confirm high-risk override"}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {txError ? <Text style={styles.errorText}>{txError}</Text> : null}

          {txResult ? (
            <View style={styles.resultBox}>
              <Text style={styles.resultTitle}>Signature confirmed</Text>
              <Text style={styles.resultSig}>{txResult.signature}</Text>
              <Text style={styles.metaText}>{txResult.note}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleSignSwap}
            disabled={!canSign}
            style={[styles.signBtn, !canSign && styles.signBtnDisabled]}
          >
            {signing ? (
              <ActivityIndicator color={colors.bg} size="small" />
            ) : (
              <>
                <SwapIcon size={17} color={colors.bg} />
                <Text style={styles.signBtnText}>
                  {walletSession ? "Sign via MWA Seed Vault" : "Connect Wallet & Sign"}
                </Text>
              </>
            )}
          </Pressable>

          <CoinGeckoAttribution />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(5, 7, 11, 0.78)",
    justifyContent: "flex-end"
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
    gap: spacing.md
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  title: {
    color: colors.textPrimary,
    fontSize: 17,
    fontWeight: "700"
  },
  closeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated
  },
  closeText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: "600"
  },
  presetRow: {
    flexDirection: "row",
    gap: spacing.sm
  },
  presetBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    alignItems: "center"
  },
  presetBtnActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentDim
  },
  presetText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: "600",
    fontFamily: "monospace"
  },
  presetTextActive: {
    color: colors.accent
  },
  quoteCard: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 8
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  kvRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  kvLabel: {
    color: colors.textSecondary,
    fontSize: 13
  },
  kvValue: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: "600",
    fontFamily: "monospace"
  },
  guardrailBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.md,
    gap: 6
  },
  guardrailWarn: {
    borderColor: colors.caution,
    backgroundColor: colors.cautionBg
  },
  guardrailBlock: {
    borderColor: colors.highRisk,
    backgroundColor: colors.highRiskBg
  },
  guardrailHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  guardrailTitle: {
    fontSize: 13,
    fontWeight: "700"
  },
  guardrailReason: {
    color: colors.textPrimary,
    fontSize: 12
  },
  overrideToggle: {
    marginTop: 4,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radii.sm,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.caution,
    alignSelf: "flex-start"
  },
  overrideText: {
    color: colors.caution,
    fontSize: 12,
    fontWeight: "600"
  },
  resultBox: {
    backgroundColor: colors.safeBg,
    borderWidth: 1,
    borderColor: colors.safe,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: 4
  },
  resultTitle: {
    color: colors.safe,
    fontSize: 13,
    fontWeight: "700"
  },
  resultSig: {
    color: colors.textPrimary,
    fontSize: 11,
    fontFamily: "monospace"
  },
  metaText: {
    color: colors.textSecondary,
    fontSize: 12
  },
  errorText: {
    color: colors.highRisk,
    fontSize: 12
  },
  signBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.accent,
    paddingVertical: 14,
    borderRadius: radii.md
  },
  signBtnDisabled: {
    opacity: 0.45
  },
  signBtnText: {
    color: colors.bg,
    fontSize: 15,
    fontWeight: "700"
  }
});
