import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  decodeEventLog,
  defineChain,
  encodeFunctionData,
  getAddress,
  http,
  type Address,
  type Hex,
} from "viem";

const moduleDir = dirname(fileURLToPath(import.meta.url));

export function repoRoot(): string {
  return resolve(process.env.POTPAY_REPO_ROOT ?? resolve(moduleDir, ".."));
}

export function localChain(rpcUrl: string) {
  return defineChain({
    id: 31_337,
    name: "Anvil",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}

export async function loadAbis(root: string) {
  const abiDir = resolve(root, "web", "lib", "abi");
  const loadModule = async (file: string) => {
    const url = pathToFileURL(resolve(abiDir, file)).href;
    return import(url) as Promise<Record<string, unknown>>;
  };
  try {
    const [factoryModule, rentPotModule, tokenModule, escrowModule] = await Promise.all([
      loadModule("PotFactory.ts"),
      loadModule("RentPot.ts"),
      loadModule("MockUSDC.ts"),
      loadModule("DepositEscrow.ts"),
    ]);
    return {
      factory: factoryModule.potFactoryAbi as readonly unknown[],
      rentPot: rentPotModule.rentPotAbi as readonly unknown[],
      token: tokenModule.mockUSDCAbi as readonly unknown[],
      escrow: escrowModule.depositEscrowAbi as readonly unknown[],
    };
  } catch {
    throw new Error(`Generated ABIs not found under ${abiDir}; supply POTPAY_REPO_ROOT pointing to a checkout containing web/lib/abi.`);
  }
}

export function loadDeploymentAddresses(root: string) {
  const file = resolve(root, "contracts", "deployments.json");
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    throw new Error(`Missing or invalid ${file}; it must contain the deployed mockUSDC and potFactory addresses.`);
  }
  if (typeof data.mockUSDC !== "string" || typeof data.potFactory !== "string") {
    throw new Error(`${file} must contain string fields mockUSDC and potFactory.`);
  }
  return { mockUSDC: getAddress(data.mockUSDC), potFactory: getAddress(data.potFactory) };
}

export function clients(rpcUrl: string) {
  const chain = localChain(rpcUrl);
  const transport = http(rpcUrl);
  const publicClient = createPublicClient({ chain, transport });
  const testClient = createTestClient({ chain, mode: "anvil", transport });
  const discoveryClient = createWalletClient({ chain, transport });
  return { chain, publicClient: publicClient as any, testClient: testClient as any, discoveryClient: discoveryClient as any };
}

export async function unlockedWallets(discoveryClient: any, chain: any, rpcUrl: string) {
  const addresses = (await discoveryClient.getAddresses()) as Address[];
  if (addresses.length < 6) throw new Error(`Anvil returned ${addresses.length} unlocked accounts; at least 6 are needed.`);
  return addresses.map((address) =>
    createWalletClient({ account: getAddress(address), chain, transport: http(rpcUrl) }) as any,
  );
}

export async function sendContract(
  wallet: any,
  publicClient: any,
  address: Address,
  abi: readonly unknown[],
  functionName: string,
  args: readonly unknown[] = [],
): Promise<{ hash: Hex; receipt: any }> {
  const hash = (await wallet.writeContract({ address, abi, functionName, args })) as Hex;
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    let reason = "reverted without a decoded reason";
    try {
      await publicClient.call({
        account: wallet.account?.address,
        to: address,
        data: encodeFunctionData({ abi: abi as any, functionName, args: args as any }),
      });
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    throw new Error(`Transaction reverted (${hash}): ${reason}`);
  }
  return { hash, receipt };
}

export async function expectRevert(action: () => Promise<unknown>, description: string) {
  try {
    await action();
  } catch {
    return;
  }
  throw new Error(`Expected revert: ${description}`);
}

export async function readContract(
  publicClient: any,
  address: Address,
  abi: readonly unknown[],
  functionName: string,
  args: readonly unknown[] = [],
): Promise<any> {
  return publicClient.readContract({ address, abi, functionName, args });
}

export function eventArgs(log: any, abi: readonly unknown[], eventName: string): Record<string, unknown> | undefined {
  try {
    const decoded = decodeEventLog({ abi: abi as any, data: log.data, topics: log.topics, strict: false }) as any;
    return decoded.eventName === eventName ? (decoded.args as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export async function eventValues(
  publicClient: any,
  address: Address,
  abi: readonly unknown[],
  eventName: string,
  fromBlock: bigint,
) {
  const logs = await publicClient.getLogs({ address, fromBlock, toBlock: "latest" });
  return logs.flatMap((log: any) => {
    const args = eventArgs(log, abi, eventName);
    return args ? [args] : [];
  });
}

export async function rpc(testClient: any, method: string, params: unknown[] = []) {
  return (testClient.request as (input: { method: string; params: unknown[] }) => Promise<unknown>)(
    { method, params },
  );
}

export async function snapshot(testClient: any): Promise<string> {
  return String(await rpc(testClient, "evm_snapshot"));
}

export async function revertSnapshot(testClient: any, id: string) {
  const reverted = await rpc(testClient, "evm_revert", [id]);
  if (reverted !== true) throw new Error(`Anvil refused snapshot revert ${id}.`);
}

export async function increaseTimeAndMine(testClient: any, seconds: bigint) {
  if (seconds < 0n || seconds > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Invalid time jump.");
  const amount = Number(seconds);
  try {
    await rpc(testClient, "anvil_increaseTime", [amount]);
  } catch {
    await rpc(testClient, "evm_increaseTime", [amount]);
  }
  await rpc(testClient, "evm_mine");
}

export async function warpTo(testClient: any, publicClient: any, target: bigint) {
  let now = (await publicClient.getBlock()).timestamp as bigint;
  if (target < now) throw new Error(`Cannot warp backwards from ${now} to ${target}.`);
  if (target > now) await increaseTimeAndMine(testClient, target - now);
  now = (await publicClient.getBlock()).timestamp as bigint;
  if (now < target) await increaseTimeAndMine(testClient, target - now);
  const actual = (await publicClient.getBlock()).timestamp as bigint;
  if (actual < target) throw new Error(`Anvil time warp stopped at ${actual}, before ${target}.`);
}

export async function latestTimestamp(publicClient: any): Promise<bigint> {
  return (await publicClient.getBlock()).timestamp as bigint;
}
