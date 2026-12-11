import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clients,
  loadAbis,
  loadDeploymentAddresses,
  repoRoot,
  revertSnapshot,
  rpc,
  snapshot,
  unlockedWallets,
} from "./chain.js";
import { scenarios, type ScenarioResult } from "./scenarios.js";

const rpcUrl = process.env.ANVIL_RPC_URL ?? "http://127.0.0.1:8545";
const results: Array<{ id: string; title: string; status: "PASS" | "FAIL" | "BLOCKED"; detail: string; numbers?: Record<string, string> }> = [];

function reportText() {
  const rows = results.map((result) => {
    const numbers = result.numbers
      ? Object.entries(result.numbers).map(([key, value]) => `${key}=${value}`).join("; ")
      : "—";
    return `| ${result.id} | ${result.status} | ${result.title} | ${numbers} | ${result.detail.replaceAll("|", "\\|")} |`;
  });
  return [
    "# PotPay Anvil simulation report",
    "",
    `- RPC: local Anvil (${rpcUrl.startsWith("http://127.0.0.1") || rpcUrl.startsWith("http://localhost") ? "loopback" : "custom local endpoint"})`,
    "- Timer configuration: period 120s, grace 30s, cancel window 30s, refund-after 60s.",
    "- Keeper actions in S1 and S2 were executed through `keeper/index.ts` using Anvil unlocked accounts.",
    "",
    "| Scenario | Result | Description | Key numbers | Notes |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

function writeReport(root: string) {
  writeFileSync(resolve(root, "sim", "report.md"), reportText(), "utf8");
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const dataRoot = repoRoot();
  try {
    const abis = await loadAbis(dataRoot);
    const addresses = loadDeploymentAddresses(dataRoot);
    const chainClients = clients(rpcUrl);
    const chainId = await chainClients.publicClient.getChainId();
    if (chainId !== 31_337) throw new Error(`Expected local Anvil chain ID 31337; got ${chainId}.`);
    const wallets = await unlockedWallets(chainClients.discoveryClient, chainClients.chain, rpcUrl);
    const accounts = wallets.map((wallet: any) => wallet.account.address as `0x${string}`);
    const ctx = { root, dataRoot, rpcUrl, ...chainClients, wallets, accounts, abis, addresses };
    await rpc(chainClients.testClient, "evm_mine");
    let currentSnapshot = await snapshot(chainClients.testClient);

    for (const scenario of scenarios) {
      try {
        const result: ScenarioResult = await scenario.run(ctx);
        results.push({ id: scenario.id, title: scenario.title, status: "PASS", detail: result.summary, numbers: result.numbers });
        console.log(`PASS ${scenario.id}: ${result.summary}`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        results.push({ id: scenario.id, title: scenario.title, status: "FAIL", detail });
        console.error(`FAIL ${scenario.id}: ${detail}`);
      } finally {
        await revertSnapshot(chainClients.testClient, currentSnapshot);
        await rpc(chainClients.testClient, "evm_mine");
        currentSnapshot = await snapshot(chainClients.testClient);
      }
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    for (const scenario of scenarios) {
      if (!results.some((result) => result.id === scenario.id)) {
        results.push({ id: scenario.id, title: scenario.title, status: "BLOCKED", detail });
      }
    }
    console.error(`Simulation preflight failed: ${detail}`);
  }

  writeReport(root);
  const failed = results.some((result) => result.status !== "PASS");
  console.log(`Simulation report: ${resolve(root, "sim", "report.md")}`);
  if (failed) process.exitCode = 1;
}

void main();
