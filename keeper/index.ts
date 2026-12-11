import { createPublicClient, createWalletClient, defineChain, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { loadAbis, loadDeploymentAddresses, repoRoot } from "../sim/chain.js";

type Options = { once: boolean; rpc?: string; chain: "anvil" | "base-sepolia" };
const ACTIVE = 1n;
const OPEN = 0n;

function parseArgs(args: string[]): Options {
  const opts: Options = { once: false, chain: "anvil" };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--once") opts.once = true;
    else if (arg === "--rpc") opts.rpc = args[++i];
    else if (arg === "--chain") {
      const chain = args[++i];
      if (chain !== "anvil" && chain !== "base-sepolia") throw new Error("--chain must be anvil or base-sepolia.");
      opts.chain = chain;
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function safeMessage(error: unknown, rpcUrl: string): string {
  const message = error instanceof Error ? error.message : String(error);
  return rpcUrl ? message.split(rpcUrl).join("[RPC]") : message;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const rpcUrl = options.rpc ?? process.env.KEEPER_RPC_URL ?? (options.chain === "anvil" ? "http://127.0.0.1:8545" : undefined);
  if (!rpcUrl) throw new Error("Set --rpc or KEEPER_RPC_URL for Base Sepolia.");
  const resolvedRpcUrl: string = rpcUrl;
  const root = repoRoot();
  const [abis, addresses] = await Promise.all([loadAbis(root), Promise.resolve(loadDeploymentAddresses(root))]);
  const chain = options.chain === "anvil"
    ? defineChain({ id: 31_337, name: "Anvil", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } })
    : defineChain({ id: 84_532, name: "Base Sepolia", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } });
  const publicClient: any = createPublicClient({ chain, transport: http(resolvedRpcUrl) });
  const factory = addresses.potFactory;
  let send: (address: Address, abi: readonly unknown[], functionName: string, args: readonly unknown[]) => Promise<Hex>;

  if (options.chain === "anvil") {
    const discoveryClient: any = createWalletClient({ chain, transport: http(resolvedRpcUrl) });
    const [account] = await discoveryClient.getAddresses();
    if (!account) throw new Error("Anvil returned no unlocked account.");
    const wallet: any = createWalletClient({ account, chain, transport: http(resolvedRpcUrl) });
    send = async (address, abi, functionName, args) => wallet.writeContract({ address, abi, functionName, args });
  } else {
    const key = process.env.KEEPER_PRIVATE_KEY;
    if (!key) throw new Error("Set KEEPER_PRIVATE_KEY for non-Anvil networks.");
    const account = privateKeyToAccount(key as Hex);
    const wallet: any = createWalletClient({ account, chain, transport: http(rpcUrl) });
    send = async (address, abi, functionName, args) => wallet.writeContract({ address, abi, functionName, args });
  }

  async function pass() {
    const count = BigInt(await publicClient.readContract({ address: factory, abi: abis.factory, functionName: "potCount" }));
    const now = BigInt((await publicClient.getBlock()).timestamp);
    for (let i = 0n; i < count; i++) {
      try {
        const pot: Address = await publicClient.readContract({ address: factory, abi: abis.factory, functionName: "potAt", args: [i] });
        const status = BigInt(await publicClient.readContract({ address: pot, abi: abis.rentPot, functionName: "potStatus" }));
        if (status !== ACTIVE) continue;
        const cycle = BigInt(await publicClient.readContract({ address: pot, abi: abis.rentPot, functionName: "currentCycle" }));
        const [dueDate, total, , cycleStatus] = await publicClient.readContract({ address: pot, abi: abis.rentPot, functionName: "cycleInfo", args: [cycle] }) as [bigint, bigint, bigint, number];
        const [rentAmount, refundAfter] = await Promise.all([
          publicClient.readContract({ address: pot, abi: abis.rentPot, functionName: "rentAmount" }) as Promise<bigint>,
          publicClient.readContract({ address: pot, abi: abis.rentPot, functionName: "refundAfter" }) as Promise<bigint>,
        ]);
        let action: "release" | "markFailed" | undefined;
        if (BigInt(cycleStatus) === OPEN && now >= BigInt(dueDate) && BigInt(total) === BigInt(rentAmount)) action = "release";
        else if (BigInt(cycleStatus) === OPEN && now > BigInt(dueDate) + BigInt(refundAfter) && BigInt(total) < BigInt(rentAmount)) action = "markFailed";
        if (!action) continue;
        try {
          const hash = await send(pot, abis.rentPot, action, [cycle]);
          console.log(`${action} pot=${pot} cycle=${cycle} tx=${hash}`);
          await publicClient.waitForTransactionReceipt({ hash });
        } catch (error) {
          console.error(`${action} reverted pot=${pot} cycle=${cycle}: ${safeMessage(error, resolvedRpcUrl)}`);
        }
      } catch (error) {
        console.error(`scan failed potIndex=${i}: ${safeMessage(error, resolvedRpcUrl)}`);
      }
    }
  }

  do {
    await pass();
    if (!options.once) await new Promise((resolve) => setTimeout(resolve, 5_000));
  } while (!options.once);
}

void main().catch((error) => {
  console.error(safeMessage(error, process.env.KEEPER_RPC_URL ?? ""));
  process.exitCode = 1;
});
