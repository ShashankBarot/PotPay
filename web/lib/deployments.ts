import deploymentsJson from "./deployments.json";
import { getActiveChainKey, type SupportedChainKey } from "./chains";

export interface ChainDeployment {
  chainId: 31337 | 84532;
  chainName: string;
  deploymentBlock: number;
  mockUsdc: `0x${string}`;
  potFactory: `0x${string}`;
  defaultMediator: `0x${string}`;
}

type RawDeploymentMap = Record<
  string,
  {
    chainName: string;
    deploymentBlock: number;
    mockUsdc: string;
    potFactory: string;
    defaultMediator: string;
  }
>;

const rawMap = deploymentsJson as RawDeploymentMap;

export function getChainIdForKey(chainKey: SupportedChainKey): 31337 | 84532 {
  return chainKey === "base-sepolia" ? 84532 : 31337;
}

export function getDeploymentConfig(
  chainKey: SupportedChainKey = getActiveChainKey()
): ChainDeployment {
  const chainId = getChainIdForKey(chainKey);
  const entry = rawMap[String(chainId)] ?? rawMap["31337"];
  return {
    chainId,
    chainName: entry.chainName,
    deploymentBlock: entry.deploymentBlock,
    mockUsdc: entry.mockUsdc as `0x${string}`,
    potFactory: entry.potFactory as `0x${string}`,
    defaultMediator: entry.defaultMediator as `0x${string}`,
  };
}
