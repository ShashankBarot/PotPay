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

interface KeyedDeploymentEntry {
  chainName?: string;
  deploymentBlock?: number;
  mockUsdc?: string;
  mockUSDC?: string;
  potFactory?: string;
  defaultMediator?: string;
}

const DEFAULT_ANVIL_MEDIATOR =
  "0x976EA74026E726554dB657fA54763abd0C3a0aa9" as const;

export function getChainIdForKey(chainKey: SupportedChainKey): 31337 | 84532 {
  return chainKey === "base-sepolia" ? 84532 : 31337;
}

/**
 * Loads per-chain deployment addresses and deploymentBlock.
 * Supports both per-chain keyed deployments.json and Deploy.s.sol's flat
 * `{ mockUSDC, potFactory }` output, plus optional NEXT_PUBLIC_* overrides.
 */
export function getDeploymentConfig(
  chainKey: SupportedChainKey = getActiveChainKey()
): ChainDeployment {
  const chainId = getChainIdForKey(chainKey);
  const raw = deploymentsJson as Record<string, unknown>;
  const keyed = raw[String(chainId)] as KeyedDeploymentEntry | undefined;
  const flat = raw as KeyedDeploymentEntry;

  const envMockUsdc = process.env.NEXT_PUBLIC_MOCK_USDC_ADDRESS;
  const envPotFactory = process.env.NEXT_PUBLIC_POT_FACTORY_ADDRESS;
  const envDeployBlock = Number(process.env.NEXT_PUBLIC_DEPLOYMENT_BLOCK);

  const mockUsdc = (envMockUsdc ||
    keyed?.mockUsdc ||
    keyed?.mockUSDC ||
    flat.mockUSDC ||
    flat.mockUsdc ||
    "0x5FbDB2315678afecb367f032d93F642f64180aa3") as `0x${string}`;

  const potFactory = (envPotFactory ||
    keyed?.potFactory ||
    flat.potFactory ||
    "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512") as `0x${string}`;

  const defaultMediator = (keyed?.defaultMediator ||
    DEFAULT_ANVIL_MEDIATOR) as `0x${string}`;

  const deploymentBlock =
    Number.isFinite(envDeployBlock) && envDeployBlock >= 0
      ? envDeployBlock
      : keyed?.deploymentBlock ?? 0;

  return {
    chainId,
    chainName:
      keyed?.chainName ?? (chainId === 84532 ? "Base Sepolia" : "Anvil"),
    deploymentBlock,
    mockUsdc,
    potFactory,
    defaultMediator,
  };
}
