import { http, createConfig } from "wagmi";
import { anvil, baseSepolia } from "wagmi/chains";

export type SupportedChainKey = "anvil" | "base-sepolia";

const anvilRpcUrl =
  process.env.NEXT_PUBLIC_RPC_URL_ANVIL || "http://127.0.0.1:8545";
const baseSepoliaRpcUrl =
  process.env.NEXT_PUBLIC_RPC_URL_BASE_SEPOLIA || "https://sepolia.base.org";

export const potpayAnvil = {
  ...anvil,
  rpcUrls: {
    default: { http: [anvilRpcUrl] },
  },
} as const;

export const potpayBaseSepolia = {
  ...baseSepolia,
  rpcUrls: {
    default: { http: [baseSepoliaRpcUrl] },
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

export function getExplorerTxUrl(txRef: string, chainKey = getActiveChainKey()) {
  if (chainKey === "base-sepolia") {
    return `https://sepolia.basescan.org/tx/${txRef}`;
  }
  return `http://127.0.0.1:8545/?tx=${txRef}`;
}

export const wagmiConfig = createConfig({
  chains: supportedChains,
  ssr: true,
  transports: {
    [potpayAnvil.id]: http(anvilRpcUrl),
    [potpayBaseSepolia.id]: http(baseSepoliaRpcUrl),
  },
});
