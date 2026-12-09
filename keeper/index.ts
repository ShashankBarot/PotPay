import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  type Address,
  type Chain,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { anvil, baseSepolia } from "viem/chains";
import { potFactoryAbi } from "../web/lib/abi/PotFactory.ts";
import { rentPotAbi } from "../web/lib/abi/RentPot.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

type ChainKey = "anvil" | "base-sepolia";

interface DeploymentFileEntry {
  potFactory?: string;
}

export interface KeeperTickResult {
  chainKey: ChainKey;
  factoryAddress: Address;
  blockTimestamp: bigint;
  potCount: number;
  released: Array<{ pot: Address; cycle: bigint; txHash: `0x${string}` }>;
  markedFailed: Array<{ pot: Address; cycle: bigint; txHash: `0x${string}` }>;
  skipped: number;
}

function loadRootEnv(): void {
  const envPath = path.join(REPO_ROOT, ".env");
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(envPath);
    } catch {
      // Ignore malformed or unreadable .env files; process.env still works.
    }
  }
}

function resolveChainKey(): ChainKey {
  const configured = (process.env.CHAIN || process.env.NEXT_PUBLIC_CHAIN || "anvil")
    .trim()
    .toLowerCase();
  if (configured === "base-sepolia" || configured === "basesepolia") {
    return "base-sepolia";
  }
  return "anvil";
}

function getChainConfig(chainKey: ChainKey): { chain: Chain; rpcUrl: string } {
  if (chainKey === "base-sepolia") {
    const rpcUrl =
      process.env.RPC_URL ||
      process.env.RPC_URL_BASE_SEPOLIA ||
      process.env.NEXT_PUBLIC_RPC_URL_BASE_SEPOLIA ||
      "https://sepolia.base.org";
    return {
      chain: {
        ...baseSepolia,
        rpcUrls: { default: { http: [rpcUrl] } },
      },
      rpcUrl,
    };
  }

  const rpcUrl =
    process.env.RPC_URL ||
    process.env.RPC_URL_ANVIL ||
    process.env.NEXT_PUBLIC_RPC_URL_ANVIL ||
    "http://127.0.0.1:8545";
  return {
    chain: {
      ...anvil,
      rpcUrls: { default: { http: [rpcUrl] } },
    },
    rpcUrl,
  };
}

function resolveFactoryAddress(chainKey: ChainKey): Address {
  const fromEnv =
    process.env.POT_FACTORY_ADDRESS || process.env.NEXT_PUBLIC_POT_FACTORY_ADDRESS;
  if (fromEnv && fromEnv.trim()) {
    return getAddress(fromEnv.trim());
  }

  const webDeploymentsPath = path.join(REPO_ROOT, "web", "lib", "deployments.json");
  if (fs.existsSync(webDeploymentsPath)) {
    const raw = JSON.parse(fs.readFileSync(webDeploymentsPath, "utf8")) as Record<
      string,
      unknown
    >;
    const chainIdKey = chainKey === "base-sepolia" ? "84532" : "31337";
    const entry = (raw[chainIdKey] as DeploymentFileEntry | undefined) ?? (raw as DeploymentFileEntry);
    if (entry?.potFactory) {
      return getAddress(entry.potFactory);
    }
  }

  throw new Error(
    "Could not resolve PotFactory address. Set POT_FACTORY_ADDRESS or populate web/lib/deployments.json."
  );
}

function normalizePrivateKey(raw: string): `0x${string}` {
  const trimmed = raw.trim();
  const prefixed = trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(prefixed)) {
    throw new Error("KEEPER_PRIVATE_KEY must be a 32-byte hex private key.");
  }
  return prefixed as `0x${string}`;
}

export async function createKeeperClients(options?: {
  chainKey?: ChainKey;
  rpcUrl?: string;
  factoryAddress?: Address;
}) {
  loadRootEnv();
  const chainKey = options?.chainKey ?? resolveChainKey();
  const defaultCfg = getChainConfig(chainKey);
  const rpcUrl = options?.rpcUrl ?? defaultCfg.rpcUrl;
  const chain: Chain = {
    ...defaultCfg.chain,
    rpcUrls: { default: { http: [rpcUrl] } },
  };
  const factoryAddress = options?.factoryAddress ?? resolveFactoryAddress(chainKey);

  const publicClient = createPublicClient({
    chain,
    transport: http(rpcUrl),
  });

  const rawKey = process.env.KEEPER_PRIVATE_KEY?.trim();
  if (rawKey) {
    const account = privateKeyToAccount(normalizePrivateKey(rawKey));
    const walletClient = createWalletClient({
      account,
      chain,
      transport: http(rpcUrl),
    });
    return { chainKey, rpcUrl, factoryAddress, publicClient, walletClient, keeperAddress: account.address };
  }

  if (chainKey === "base-sepolia") {
    throw new Error(
      "KEEPER_PRIVATE_KEY is required when CHAIN=base-sepolia. Use a fresh funded throwaway key."
    );
  }

  const accounts = await publicClient.request({ method: "eth_accounts" });
  const accountIndex = Number(process.env.KEEPER_ACCOUNT_INDEX ?? "0");
  const selected = accounts[accountIndex];
  if (!selected) {
    throw new Error(
      `Anvil unlocked account #${accountIndex} unavailable and KEEPER_PRIVATE_KEY is not set.`
    );
  }
  const keeperAddress = getAddress(selected);
  const walletClient = createWalletClient({
    account: keeperAddress,
    chain,
    transport: http(rpcUrl),
  });

  return { chainKey, rpcUrl, factoryAddress, publicClient, walletClient, keeperAddress };
}

export async function runKeeperTick(
  clients: Awaited<ReturnType<typeof createKeeperClients>>
): Promise<KeeperTickResult> {
  const { chainKey, factoryAddress, publicClient, walletClient } = clients;

  const [bytecode, latestBlock] = await Promise.all([
    publicClient.getBytecode({ address: factoryAddress }),
    publicClient.getBlock({ blockTag: "latest" }),
  ]);

  const blockTimestamp = latestBlock.timestamp;

  if (!bytecode || bytecode === "0x") {
    return {
      chainKey,
      factoryAddress,
      blockTimestamp,
      potCount: 0,
      released: [],
      markedFailed: [],
      skipped: 0,
    };
  }

  const pots = await publicClient.readContract({
    address: factoryAddress,
    abi: potFactoryAbi,
    functionName: "allPots",
  });

  const released: KeeperTickResult["released"] = [];
  const markedFailed: KeeperTickResult["markedFailed"] = [];
  let skipped = 0;

  for (const potAddress of pots) {
    const [potStatusRaw, settledCycles, cycles, rentAmount, refundAfter] =
      await Promise.all([
        publicClient.readContract({
          address: potAddress,
          abi: rentPotAbi,
          functionName: "potStatus",
        }),
        publicClient.readContract({
          address: potAddress,
          abi: rentPotAbi,
          functionName: "settledCycles",
        }),
        publicClient.readContract({
          address: potAddress,
          abi: rentPotAbi,
          functionName: "cycles",
        }),
        publicClient.readContract({
          address: potAddress,
          abi: rentPotAbi,
          functionName: "rentAmount",
        }),
        publicClient.readContract({
          address: potAddress,
          abi: rentPotAbi,
          functionName: "refundAfter",
        }),
      ]);

    // PotStatus: 0 = Draft, 1 = Active, 2 = Completed
    if (Number(potStatusRaw) !== 1 || settledCycles >= cycles) {
      skipped += 1;
      continue;
    }

    const [dueDate, total, , cycleStatusRaw] = await publicClient.readContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "cycleInfo",
      args: [settledCycles],
    });

    // CycleStatus: 0 = Open, 1 = Released, 2 = Failed
    if (Number(cycleStatusRaw) !== 0) {
      skipped += 1;
      continue;
    }

    if (blockTimestamp >= dueDate && total === rentAmount) {
      const { request } = await publicClient.simulateContract({
        account: walletClient.account,
        address: potAddress,
        abi: rentPotAbi,
        functionName: "release",
        args: [settledCycles],
      });
      const txHash = await walletClient.writeContract(request);
      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
      if (receipt.status !== "success") {
        throw new Error(`release(${settledCycles}) reverted on ${potAddress}`);
      }
      released.push({ pot: potAddress, cycle: settledCycles, txHash });
      continue;
    }

    if (blockTimestamp > dueDate + refundAfter && total < rentAmount) {
      const { request } = await publicClient.simulateContract({
        account: walletClient.account,
        address: potAddress,
        abi: rentPotAbi,
        functionName: "markFailed",
        args: [settledCycles],
      });
      const txHash = await walletClient.writeContract(request);
      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
      if (receipt.status !== "success") {
        throw new Error(`markFailed(${settledCycles}) reverted on ${potAddress}`);
      }
      markedFailed.push({ pot: potAddress, cycle: settledCycles, txHash });
      continue;
    }

    skipped += 1;
  }

  return {
    chainKey,
    factoryAddress,
    blockTimestamp,
    potCount: pots.length,
    released,
    markedFailed,
    skipped,
  };
}

function logTick(result: KeeperTickResult): void {
  const ts = new Date().toISOString();
  if (result.potCount === 0 && result.released.length === 0 && result.markedFailed.length === 0) {
    console.log(
      `[${ts}] chain=${result.chainKey} blockTime=${result.blockTimestamp} pots=0`
    );
    return;
  }

  for (const item of result.released) {
    console.log(
      `[${ts}] RELEASED pot=${item.pot} cycle=${item.cycle} tx=${item.txHash}`
    );
  }
  for (const item of result.markedFailed) {
    console.log(
      `[${ts}] MARKED_FAILED pot=${item.pot} cycle=${item.cycle} tx=${item.txHash}`
    );
  }
  if (result.released.length === 0 && result.markedFailed.length === 0) {
    console.log(
      `[${ts}] chain=${result.chainKey} blockTime=${result.blockTimestamp} pots=${result.potCount} actions=0`
    );
  }
}

async function main(): Promise<void> {
  const once = process.argv.includes("--once");
  const pollMs = Math.max(1000, Number(process.env.KEEPER_POLL_MS ?? "5000") || 5000);
  const clients = await createKeeperClients();

  console.log(
    `[keeper] Started on ${clients.chainKey} (${clients.rpcUrl}) | factory=${clients.factoryAddress} | keeper=${clients.keeperAddress} | poll=${pollMs}ms`
  );

  let running = true;
  const stop = () => {
    running = false;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  do {
    try {
      const result = await runKeeperTick(clients);
      logTick(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[keeper] Tick error: ${message}`);
      if (once) process.exit(1);
    }

    if (once || !running) break;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  } while (running);

  console.log("[keeper] Stopped.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[keeper] Fatal: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
