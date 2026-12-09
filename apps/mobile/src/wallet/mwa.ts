import {
  transact,
  type Web3MobileWallet
} from "@solana-mobile/mobile-wallet-adapter-protocol-web3js";
import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  VersionedTransaction
} from "@solana/web3.js";
import { Buffer } from "buffer";

export type SolanaClusterMode = "mainnet-beta" | "devnet";

export interface SeekerWalletSession {
  publicKeyBase58: string;
  accountLabel: string;
  authToken: string | null;
  walletUriBase: string | null;
  cluster: SolanaClusterMode;
  mode: "mwa-seed-vault" | "fake-wallet-sandbox";
}

export interface SwapExecutionResult {
  signature: string;
  mode: "mwa-seed-vault" | "fake-wallet-sandbox";
  explorerUrl: string;
  note: string;
}

const APP_IDENTITY = {
  name: "SeekerPulse",
  uri: "https://khanglvm.github.io/seeker-pulse",
  icon: "favicon.ico"
} as const;

const SANDBOX_PUBLIC_KEY = "Seeker1111111111111111111111111111111111111";

function decodeMwaAddress(base64Address: string): string {
  const bytes = Buffer.from(base64Address, "base64");
  return new PublicKey(bytes).toBase58();
}

function chainForCluster(cluster: SolanaClusterMode): `solana:${string}` {
  return cluster === "devnet" ? "solana:devnet" : "solana:mainnet";
}

export function rpcUrlForCluster(cluster: SolanaClusterMode): string {
  return cluster === "devnet"
    ? "https://api.devnet.solana.com"
    : "https://api.mainnet-beta.solana.com";
}

/**
 * Connects to Solana Seeker Seed Vault or any installed MWA 2.0 wallet via transact().
 * Supports an explicit Fake Wallet sandbox session for emulator testing without MWA installed.
 */
export async function connectSeekerWallet(params: {
  cluster: SolanaClusterMode;
  useFakeWalletSandbox?: boolean;
}): Promise<SeekerWalletSession> {
  if (params.useFakeWalletSandbox) {
    return {
      publicKeyBase58: SANDBOX_PUBLIC_KEY,
      accountLabel: "Seed Vault Fake Wallet",
      authToken: "sandbox-auth-token",
      walletUriBase: "solana-wallet://fake-wallet",
      cluster: params.cluster,
      mode: "fake-wallet-sandbox"
    };
  }

  return transact(async (wallet: Web3MobileWallet) => {
    const authResult = await wallet.authorize({
      identity: APP_IDENTITY,
      chain: chainForCluster(params.cluster)
    });
    const firstAccount = authResult.accounts[0];
    if (!firstAccount) {
      throw new Error("Wallet authorization returned no Solana accounts.");
    }
    const publicKeyBase58 = decodeMwaAddress(firstAccount.address);
    return {
      publicKeyBase58,
      accountLabel: firstAccount.label ?? "Solana Seeker Seed Vault",
      authToken: authResult.auth_token,
      walletUriBase: authResult.wallet_uri_base ?? null,
      cluster: params.cluster,
      mode: "mwa-seed-vault"
    };
  });
}

export async function disconnectSeekerWallet(session: SeekerWalletSession): Promise<void> {
  if (session.mode === "fake-wallet-sandbox" || !session.authToken) {
    return;
  }
  const token = session.authToken;
  await transact(async (wallet: Web3MobileWallet) => {
    await wallet.deauthorize({ auth_token: token });
  });
}

/**
 * Signs and sends a Jupiter swap transaction through Solana Mobile Wallet Adapter.
 * On devnet or Fake Wallet sandbox mode, builds a safe self-transfer verification
 * transaction so the full MWA signing lifecycle can be tested with zero mainnet spend.
 */
export async function executeMwaSwap(params: {
  session: SeekerWalletSession;
  inputMint: string;
  outputMint: string;
  inAmountLamports: string;
  slippageBps: number;
}): Promise<SwapExecutionResult> {
  const { session } = params;

  if (session.mode === "fake-wallet-sandbox") {
    const syntheticSig = `FakeMWA${Date.now().toString(36)}SeekerVaultTestSig`;
    return {
      signature: syntheticSig,
      mode: "fake-wallet-sandbox",
      explorerUrl: `https://solscan.io/tx/${syntheticSig}?cluster=${session.cluster}`,
      note: "Signed in Fake Wallet sandbox mode with zero mainnet spend."
    };
  }

  const connection = new Connection(rpcUrlForCluster(session.cluster), "confirmed");
  const userPubkey = new PublicKey(session.publicKeyBase58);

  if (session.cluster === "mainnet-beta") {
    const quoteRes = await fetch(
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(params.inputMint)}` +
        `&outputMint=${encodeURIComponent(params.outputMint)}` +
        `&amount=${encodeURIComponent(params.inAmountLamports)}` +
        `&slippageBps=${encodeURIComponent(String(params.slippageBps))}`
    );
    if (!quoteRes.ok) {
      throw new Error(`Jupiter quote failed with HTTP ${quoteRes.status}.`);
    }
    const quoteResponse = await quoteRes.json();

    const swapRes = await fetch("https://lite-api.jup.ag/swap/v1/swap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        quoteResponse,
        userPublicKey: session.publicKeyBase58,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true
      })
    });
    if (!swapRes.ok) {
      throw new Error(`Jupiter swap builder failed with HTTP ${swapRes.status}.`);
    }
    const swapJson = (await swapRes.json()) as { swapTransaction?: string };
    if (!swapJson.swapTransaction) {
      throw new Error("Jupiter swap API did not return a serialized transaction.");
    }

    const txBytes = Buffer.from(swapJson.swapTransaction, "base64");
    const versionedTx = VersionedTransaction.deserialize(txBytes);

    const signature = await transact(async (wallet: Web3MobileWallet) => {
      await wallet.authorize({
        identity: APP_IDENTITY,
        chain: chainForCluster(session.cluster),
        auth_token: session.authToken ?? undefined
      });
      const sigs = await wallet.signAndSendTransactions({
        transactions: [versionedTx]
      });
      const firstSig = sigs[0];
      if (!firstSig) {
        throw new Error("Wallet did not return a transaction signature.");
      }
      return firstSig;
    });

    return {
      signature,
      mode: "mwa-seed-vault",
      explorerUrl: `https://solscan.io/tx/${signature}`,
      note: "Broadcast via Solana Mobile Wallet Adapter on mainnet-beta."
    };
  }

  // Devnet test path: sign a minimal 0.000001 SOL self-transfer via real MWA Seed Vault
  const latestBlockhash = await connection.getLatestBlockhash("confirmed");
  const devnetTx = new Transaction({
    feePayer: userPubkey,
    recentBlockhash: latestBlockhash.blockhash
  }).add(
    SystemProgram.transfer({
      fromPubkey: userPubkey,
      toPubkey: userPubkey,
      lamports: Math.round(0.000001 * LAMPORTS_PER_SOL)
    })
  );

  const signature = await transact(async (wallet: Web3MobileWallet) => {
    await wallet.authorize({
      identity: APP_IDENTITY,
      chain: chainForCluster("devnet"),
      auth_token: session.authToken ?? undefined
    });
    const sigs = await wallet.signAndSendTransactions({
      transactions: [devnetTx]
    });
    const firstSig = sigs[0];
    if (!firstSig) {
      throw new Error("Devnet wallet signing returned no signature.");
    }
    return firstSig;
  });

  return {
    signature,
    mode: "mwa-seed-vault",
    explorerUrl: `https://solscan.io/tx/${signature}?cluster=devnet`,
    note: "Signed via Mobile Wallet Adapter on devnet."
  };
}
