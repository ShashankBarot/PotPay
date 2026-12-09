import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SimHarness, type ScenarioResult } from "./lib/harness.ts";
import { runS1 } from "./scenarios/s1.ts";
import { runS2 } from "./scenarios/s2.ts";
import { runS3 } from "./scenarios/s3.ts";
import { runS4 } from "./scenarios/s4.ts";
import { runS5 } from "./scenarios/s5.ts";
import { runS6 } from "./scenarios/s6.ts";
import { runS7 } from "./scenarios/s7.ts";
import { runS8 } from "./scenarios/s8.ts";
import { runS9 } from "./scenarios/s9.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function loadRootEnv(): void {
  const envPath = path.join(REPO_ROOT, ".env");
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(envPath);
    } catch {
      // Ignore missing or unreadable .env
    }
  }
}

const SCENARIOS: Array<{
  id: string;
  title: string;
  run: (sim: SimHarness) => Promise<string>;
}> = [
  { id: "S1", title: "Happy path (4 roommates, 3x30d months)", run: runS1 },
  { id: "S2", title: "One roommate defaults & pull refunds", run: runS2 },
  { id: "S3", title: "Cancel inside window & deadline revert", run: runS3 },
  { id: "S4", title: "Late but complete release flags receipt late", run: runS4 },
  { id: "S5", title: "Deposit clean full refund after claimWindow", run: runS5 },
  { id: "S6", title: "Deposit deduction without dispute & finalize", run: runS6 },
  { id: "S7", title: "Deposit dispute & mediator resolve", run: runS7 },
  { id: "S8", title: "Wrong & reused invite codes revert", run: runS8 },
  { id: "S9", title: "Rounding: indivisible rent sums to exact total", run: runS9 },
];

function renderMarkdownReport(params: {
  rpcUrl: string;
  mockUsdc: string;
  potFactory: string;
  results: ScenarioResult[];
  totalDurationMs: number;
}): string {
  const passedCount = params.results.filter((r) => r.passed).length;
  const lines = [
    "# PotPay Anvil Simulation Report (Mode A: 30-Day Timers)",
    "",
    `- **Generated**: ${new Date().toISOString()}`,
    `- **RPC**: \`${params.rpcUrl}\``,
    `- **Sim MockUSDC**: \`${params.mockUsdc}\``,
    `- **Sim PotFactory**: \`${params.potFactory}\``,
    `- **Result**: **${passedCount}/${params.results.length} passed** (${params.totalDurationMs} ms)`,
    "",
    "| Scenario | Description | Status | Duration | Notes |",
    "| --- | --- | --- | ---: | --- |",
  ];

  for (const r of params.results) {
    const status = r.passed ? "PASS" : "FAIL";
    const notes = r.passed ? r.summary : `Error: ${r.error ?? "unknown"}`;
    lines.push(
      `| ${r.id} | ${r.title} | ${status} | ${r.durationMs} ms | ${notes} |`
    );
  }
  lines.push("");
  return lines.join("\n");
}

async function main(): Promise<void> {
  loadRootEnv();
  const rpcUrl =
    process.env.RPC_URL_ANVIL ||
    process.env.NEXT_PUBLIC_RPC_URL_ANVIL ||
    "http://127.0.0.1:8545";

  console.log(`[sim] Connecting to Anvil at ${rpcUrl}...`);
  const sim = await SimHarness.create(rpcUrl);
  console.log(
    `[sim] Deployed fresh sim contracts: MockUSDC=${sim.mockUsdc} PotFactory=${sim.potFactory}`
  );

  const results: ScenarioResult[] = [];
  const suiteStart = Date.now();

  for (const scenario of SCENARIOS) {
    const snap = await sim.snapshot();
    const start = Date.now();
    try {
      const summary = await scenario.run(sim);
      const durationMs = Date.now() - start;
      results.push({
        id: scenario.id,
        title: scenario.title,
        passed: true,
        durationMs,
        summary,
      });
      console.log(`[PASS] ${scenario.id} (${durationMs}ms) - ${summary}`);
    } catch (err) {
      const durationMs = Date.now() - start;
      const message = err instanceof Error ? err.message : String(err);
      results.push({
        id: scenario.id,
        title: scenario.title,
        passed: false,
        durationMs,
        summary: "",
        error: message,
      });
      console.error(`[FAIL] ${scenario.id} (${durationMs}ms) - ${message}`);
    } finally {
      await sim.revert(snap);
    }
  }

  // Restore Anvil to its pre-simulation state so existing local deployments remain untouched.
  await sim.revert(sim.preDeploySnapshot);

  const totalDurationMs = Date.now() - suiteStart;
  const report = renderMarkdownReport({
    rpcUrl,
    mockUsdc: sim.mockUsdc,
    potFactory: sim.potFactory,
    results,
    totalDurationMs,
  });

  const reportPath = path.join(__dirname, "report.md");
  fs.writeFileSync(reportPath, report, "utf8");
  console.log(`[sim] Wrote report to ${reportPath}`);

  const failed = results.filter((r) => !r.passed);
  if (failed.length > 0) {
    console.error(`[sim] ${failed.length} scenario(s) failed.`);
    process.exit(1);
  }
  console.log(`[sim] All ${results.length} scenarios passed in ${totalDurationMs}ms.`);
}

main().catch((err) => {
  console.error(`[sim] Fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
