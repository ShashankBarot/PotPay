import { http, createConfig } from "wagmi";
import {
  createPublicClient as viemCreatePublicClient,
  createWalletClient as viemCreateWalletClient,
  http as viemHttp,
} from "viem";
import { anvil, baseSepolia } from "wagmi/chains";

export type SupportedChainKey = "anvil" | "base-sepolia";

export const ANVIL_RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL_ANVIL || "http://127.0.0.1:8545";
export const BASE_SEPOLIA_RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL_BASE_SEPOLIA || "https://sepolia.base.org";

export const potpayAnvil = {
  ...anvil,
  rpcUrls: {
    default: { http: [ANVIL_RPC_URL] },
  },
} as const;

export const potpayBaseSepolia = {
  ...baseSepolia,
  rpcUrls: {
    default: { http: [BASE_SEPOLIA_RPC_URL] },
  },
} as const;

export const supportedChains = [potpayAnvil, potpayBaseSepolia] as const;

export function getActiveChainKey(): SupportedChainKey {
  const configured = process.env.NEXT_PUBLIC_CHAIN;
  if (configured === "base-sepolia" || configured === "baseSepolia") {
    return "base-sepolia";
  }
  return "anvil";
}

export function getActiveChain() {
  return getActiveChainKey() === "base-sepolia"
    ? potpayBaseSepolia
    : potpayAnvil;
}

export function getActiveRpcUrl(): string {
  return getActiveChainKey() === "base-sepolia"
    ? BASE_SEPOLIA_RPC_URL
    : ANVIL_RPC_URL;
}

export function getExplorerTxUrl(
  txRef: string,
  chainKey = getActiveChainKey()
) {
  if (chainKey === "base-sepolia") {
    return `https://sepolia.basescan.org/tx/${txRef}`;
  }
  return `${ANVIL_RPC_URL}/?tx=${txRef}`;
}

export function createActivePublicClient() {
  return viemCreatePublicClient({
    chain: getActiveChain(),
    transport: viemHttp(getActiveRpcUrl()),
  });
}

export function createActiveWalletClient(account?: `0x${string}`) {
  return viemCreateWalletClient({
    account,
    chain: getActiveChain(),
    transport: viemHttp(getActiveRpcUrl()),
  });
}

export type ActivePublicClient = ReturnType<typeof createActivePublicClient>;

export const wagmiConfig = createConfig({
  chains: supportedChains,
  ssr: true,
  transports: {
    [potpayAnvil.id]: http(ANVIL_RPC_URL),
    [potpayBaseSepolia.id]: http(BASE_SEPOLIA_RPC_URL),
  },
});
