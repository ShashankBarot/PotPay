import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  encodePacked,
  getAddress,
  http,
  keccak256,
  pad,
  parseEventLogs,
  toHex,
  type Address,
  type Chain,
} from "viem";
import { anvil } from "viem/chains";
import { depositEscrowAbi } from "../../web/lib/abi/DepositEscrow.ts";
import { mockUSDCAbi } from "../../web/lib/abi/MockUSDC.ts";
import { potFactoryAbi } from "../../web/lib/abi/PotFactory.ts";
import { rentPotAbi } from "../../web/lib/abi/RentPot.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, "..", "..");

export const DAY = 86_400n;
export const MODE_A_TIMERS = {
  period: 30n * DAY, // 2,592,000s (30 days)
  grace: 2n * DAY,
  cancelWindow: 2n * DAY,
  refundAfter: 7n * DAY,
  claimWindow: 7n * DAY,
  disputeWindow: 3n * DAY,
  mediatorTimeout: 7n * DAY,
} as const;

export const PotStatus = {
  Draft: 0,
  Active: 1,
  Completed: 2,
} as const;

export const CycleStatus = {
  Open: 0,
  Released: 1,
  Failed: 2,
} as const;

export const EscrowStatus = {
  Held: 0,
  Proposed: 1,
  Disputed: 2,
  Settled: 3,
} as const;

export interface SimActors {
  deployer: Address;
  arjun: Address;
  meera: Address;
  kabir: Address;
  isha: Address;
  landlord: Address;
  mediator: Address;
  stranger: Address;
}

export interface PotSetupOptions {
  creator?: Address;
  rentAmount?: bigint;
  cycles?: bigint;
  period?: bigint;
  firstDueOffset?: bigint;
  grace?: bigint;
  cancelWindow?: bigint;
  refundAfter?: bigint;
  memberTarget?: bigint;
  depositAmount?: bigint;
  claimWindow?: bigint;
  disputeWindow?: bigint;
  mediatorTimeout?: bigint;
  joinLabel?: string;
  landlordLabel?: string;
  landlordName?: string;
}

export interface CreatedPotResult {
  potAddress: Address;
  escrowAddress: Address;
  joinCode: `0x${string}`;
  landlordCode: `0x${string}`;
  firstDue: bigint;
  leaseEnd: bigint;
}

export interface ScenarioResult {
  id: string;
  title: string;
  passed: boolean;
  durationMs: number;
  summary: string;
  error?: string;
}

function loadContractArtifact(contractName: string): {
  abi: unknown[];
  bytecode: `0x${string}`;
} {
  const artifactPath = path.join(
    REPO_ROOT,
    "contracts",
    "out",
    `${contractName}.sol`,
    `${contractName}.json`
  );
  if (!fs.existsSync(artifactPath)) {
    throw new Error(
      `Missing compiled artifact ${artifactPath}. Run "forge build" in contracts/ first.`
    );
  }
  const parsed = JSON.parse(fs.readFileSync(artifactPath, "utf8")) as {
    abi: unknown[];
    bytecode?: { object?: string };
  };
  const object = parsed.bytecode?.object;
  if (!object) {
    throw new Error(`Missing bytecode in ${artifactPath}`);
  }
  const bytecode = (object.startsWith("0x") ? object : `0x${object}`) as `0x${string}`;
  return { abi: parsed.abi, bytecode };
}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

export async function assertReverts(
  fn: () => Promise<unknown>,
  label: string
): Promise<void> {
  let succeeded = false;
  try {
    await fn();
    succeeded = true;
  } catch {
    // Expected revert
  }
  if (succeeded) {
    throw new Error(`Expected revert (${label}), but transaction succeeded.`);
  }
}

export function secretFromLabel(label: string): `0x${string}` {
  return pad(toHex(label), { size: 32 });
}

export class SimHarness {
  readonly rpcUrl: string;
  readonly chain: Chain;
  readonly publicClient;
  readonly actors: SimActors;
  readonly mockUsdc: Address;
  readonly potFactory: Address;
  readonly preDeploySnapshot: `0x${string}`;

  private constructor(params: {
    rpcUrl: string;
    chain: Chain;
    publicClient: ReturnType<typeof createPublicClient>;
    actors: SimActors;
    mockUsdc: Address;
    potFactory: Address;
    preDeploySnapshot: `0x${string}`;
  }) {
    this.rpcUrl = params.rpcUrl;
    this.chain = params.chain;
    this.publicClient = params.publicClient;
    this.actors = params.actors;
    this.mockUsdc = params.mockUsdc;
    this.potFactory = params.potFactory;
    this.preDeploySnapshot = params.preDeploySnapshot;
  }

  static async create(rpcUrl: string): Promise<SimHarness> {
    const chain: Chain = {
      ...anvil,
      rpcUrls: { default: { http: [rpcUrl] } },
    };
    const publicClient = createPublicClient({
      chain,
      transport: http(rpcUrl),
    });

    const preDeploySnapshot = await (
      publicClient.request as (args: {
        method: string;
        params?: unknown[];
      }) => Promise<`0x${string}`>
    )({ method: "evm_snapshot" });

    const accounts = await publicClient.request({ method: "eth_accounts" });
    if (!Array.isArray(accounts) || accounts.length < 8) {
      throw new Error("Expected at least 8 unlocked Anvil accounts.");
    }

    const actors: SimActors = {
      deployer: getAddress(accounts[0]),
      arjun: getAddress(accounts[1]),
      meera: getAddress(accounts[2]),
      kabir: getAddress(accounts[3]),
      isha: getAddress(accounts[4]),
      landlord: getAddress(accounts[5]),
      mediator: getAddress(accounts[6]),
      stranger: getAddress(accounts[7]),
    };

    const deployerClient = createWalletClient({
      account: actors.deployer,
      chain,
      transport: http(rpcUrl),
    });

    const usdcArtifact = loadContractArtifact("MockUSDC");
    const factoryArtifact = loadContractArtifact("PotFactory");

    const usdcHash = await deployerClient.deployContract({
      abi: mockUSDCAbi,
      bytecode: usdcArtifact.bytecode,
    });
    const usdcReceipt = await publicClient.waitForTransactionReceipt({ hash: usdcHash });
    if (!usdcReceipt.contractAddress) {
      throw new Error("Failed to deploy MockUSDC");
    }
    const mockUsdc = getAddress(usdcReceipt.contractAddress);

    const factoryHash = await deployerClient.deployContract({
      abi: potFactoryAbi,
      bytecode: factoryArtifact.bytecode,
      args: [mockUsdc],
    });
    const factoryReceipt = await publicClient.waitForTransactionReceipt({
      hash: factoryHash,
    });
    if (!factoryReceipt.contractAddress) {
      throw new Error("Failed to deploy PotFactory");
    }
    const potFactory = getAddress(factoryReceipt.contractAddress);

    return new SimHarness({
      rpcUrl,
      chain,
      publicClient,
      actors,
      mockUsdc,
      potFactory,
      preDeploySnapshot,
    });
  }

  walletFor(account: Address) {
    return createWalletClient({
      account,
      chain: this.chain,
      transport: http(this.rpcUrl),
    });
  }

  async snapshot(): Promise<`0x${string}`> {
    const id = await (
      this.publicClient.request as (args: {
        method: string;
        params?: unknown[];
      }) => Promise<`0x${string}`>
    )({ method: "evm_snapshot" });
    return id;
  }

  async revert(snapshotId: `0x${string}`): Promise<void> {
    await (
      this.publicClient.request as (args: {
        method: string;
        params?: unknown[];
      }) => Promise<boolean>
    )({ method: "evm_revert", params: [snapshotId] });
  }

  async getTimestamp(): Promise<bigint> {
    const block = await this.publicClient.getBlock({ blockTag: "latest" });
    return block.timestamp;
  }

  async warpSeconds(seconds: bigint): Promise<bigint> {
    if (seconds <= 0n) {
      return this.getTimestamp();
    }
    const req = this.publicClient.request as (args: {
      method: string;
      params?: unknown[];
    }) => Promise<unknown>;
    await req({
      method: "anvil_increaseTime",
      params: [Number(seconds)],
    });
    await req({ method: "evm_mine", params: [] });
    return this.getTimestamp();
  }

  async warpTo(targetTimestamp: bigint): Promise<bigint> {
    const now = await this.getTimestamp();
    if (targetTimestamp > now) {
      return this.warpSeconds(targetTimestamp - now);
    }
    return now;
  }

  async faucet(account: Address): Promise<bigint> {
    const wallet = this.walletFor(account);
    const hash = await wallet.writeContract({
      address: this.mockUsdc,
      abi: mockUSDCAbi,
      functionName: "faucet",
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", `faucet failed for ${account}`);
    return this.balanceOf(account);
  }

  async ensureUsdc(account: Address, minBalance: bigint): Promise<void> {
    let bal = await this.balanceOf(account);
    while (bal < minBalance) {
      const availAt = await this.publicClient.readContract({
        address: this.mockUsdc,
        abi: mockUSDCAbi,
        functionName: "faucetAvailableAt",
        args: [account],
      });
      const now = await this.getTimestamp();
      if (now < availAt) {
        await this.warpTo(availAt);
      }
      bal = await this.faucet(account);
    }
  }

  async balanceOf(account: Address): Promise<bigint> {
    return this.publicClient.readContract({
      address: this.mockUsdc,
      abi: mockUSDCAbi,
      functionName: "balanceOf",
      args: [account],
    });
  }

  async createPot(opts: PotSetupOptions = {}): Promise<CreatedPotResult> {
    const creator = opts.creator ?? this.actors.arjun;
    const now = await this.getTimestamp();
    const period = opts.period ?? MODE_A_TIMERS.period;
    const firstDue = now + (opts.firstDueOffset ?? period);
    const cycles = opts.cycles ?? 3n;

    const joinCode = secretFromLabel(opts.joinLabel ?? `roommate-${now}`);
    const landlordCode = secretFromLabel(opts.landlordLabel ?? `landlord-${now}`);
    const salt = secretFromLabel(`salt-${now}`);
    const landlordNameHash = keccak256(
      encodePacked(["string", "bytes32"], [opts.landlordName ?? "Mr. Rao", salt])
    );

    const params = {
      token: this.mockUsdc,
      rentAmount: opts.rentAmount ?? 400_000_000n, // 400 mUSDC = ₹32,000
      cycles,
      period,
      firstDue,
      grace: opts.grace ?? MODE_A_TIMERS.grace,
      cancelWindow: opts.cancelWindow ?? MODE_A_TIMERS.cancelWindow,
      refundAfter: opts.refundAfter ?? MODE_A_TIMERS.refundAfter,
      memberTarget: opts.memberTarget ?? 4n,
      joinCodeHash: keccak256(joinCode),
      landlordCodeHash: keccak256(landlordCode),
      landlordNameHash,
      depositAmount: opts.depositAmount ?? 800_000_000n, // 800 mUSDC = ₹64,000
      mediator: this.actors.mediator,
      claimWindow: opts.claimWindow ?? MODE_A_TIMERS.claimWindow,
      disputeWindow: opts.disputeWindow ?? MODE_A_TIMERS.disputeWindow,
      mediatorTimeout: opts.mediatorTimeout ?? MODE_A_TIMERS.mediatorTimeout,
    };

    const wallet = this.walletFor(creator);
    const hash = await wallet.writeContract({
      address: this.potFactory,
      abi: potFactoryAbi,
      functionName: "createRentPot",
      args: [params],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", "createRentPot reverted");

    const logs = parseEventLogs({
      abi: potFactoryAbi,
      logs: receipt.logs,
      eventName: "PotCreated",
    });
    assert(logs.length === 1, "PotCreated event missing");

    return {
      potAddress: getAddress(logs[0].args.pot),
      escrowAddress: getAddress(logs[0].args.escrow),
      joinCode,
      landlordCode,
      firstDue,
      leaseEnd: firstDue + cycles * period,
    };
  }

  async joinPot(
    potAddress: Address,
    account: Address,
    code: `0x${string}`
  ): Promise<void> {
    const wallet = this.walletFor(account);
    const hash = await wallet.writeContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "join",
      args: [code],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", `join reverted for ${account}`);
  }

  async claimLandlord(
    potAddress: Address,
    account: Address,
    code: `0x${string}`
  ): Promise<void> {
    const wallet = this.walletFor(account);
    const hash = await wallet.writeContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "claimLandlord",
      args: [code],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", `claimLandlord reverted for ${account}`);
  }

  async setupFourRoommatePot(opts: PotSetupOptions = {}) {
    const created = await this.createPot({ ...opts, memberTarget: opts.memberTarget ?? 4n });
    const members = [
      this.actors.arjun,
      this.actors.meera,
      this.actors.kabir,
      this.actors.isha,
    ];
    for (const m of members.slice(1)) {
      await this.joinPot(created.potAddress, m, created.joinCode);
    }
    await this.claimLandlord(
      created.potAddress,
      this.actors.landlord,
      created.landlordCode
    );
    const status = await this.publicClient.readContract({
      address: created.potAddress,
      abi: rentPotAbi,
      functionName: "potStatus",
    });
    assert(Number(status) === PotStatus.Active, "pot did not become Active");
    return { ...created, members };
  }

  async contribute(
    potAddress: Address,
    account: Address,
    amount: bigint
  ): Promise<void> {
    const wallet = this.walletFor(account);
    const approveHash = await wallet.writeContract({
      address: this.mockUsdc,
      abi: mockUSDCAbi,
      functionName: "approve",
      args: [potAddress, amount],
    });
    await this.publicClient.waitForTransactionReceipt({ hash: approveHash });

    const contribHash = await wallet.writeContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "contribute",
      args: [amount],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({
      hash: contribHash,
    });
    assert(receipt.status === "success", `contribute failed for ${account}`);
  }

  async withdraw(
    potAddress: Address,
    account: Address,
    amount: bigint
  ): Promise<void> {
    const wallet = this.walletFor(account);
    const hash = await wallet.writeContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "withdraw",
      args: [amount],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", `withdraw failed for ${account}`);
  }

  async release(potAddress: Address, caller: Address, cycle: bigint) {
    const wallet = this.walletFor(caller);
    const hash = await wallet.writeContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "release",
      args: [cycle],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", `release(${cycle}) failed`);
    const logs = parseEventLogs({
      abi: rentPotAbi,
      logs: receipt.logs,
      eventName: "RentReleased",
    });
    assert(logs.length === 1, "RentReleased event missing");
    return logs[0].args;
  }

  async markFailed(potAddress: Address, caller: Address, cycle: bigint) {
    const wallet = this.walletFor(caller);
    const hash = await wallet.writeContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "markFailed",
      args: [cycle],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", `markFailed(${cycle}) failed`);
    const logs = parseEventLogs({
      abi: rentPotAbi,
      logs: receipt.logs,
      eventName: "CycleFailed",
    });
    assert(logs.length === 1, "CycleFailed event missing");
    return logs[0].args;
  }

  async claimRentRefund(potAddress: Address, account: Address, cycle: bigint) {
    const wallet = this.walletFor(account);
    const hash = await wallet.writeContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "claimRefund",
      args: [cycle],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", `claimRefund(${cycle}) failed`);
    const logs = parseEventLogs({
      abi: rentPotAbi,
      logs: receipt.logs,
      eventName: "Refunded",
    });
    assert(logs.length === 1, "Refunded event missing");
    return logs[0].args;
  }

  async deposit(
    potAddress: Address,
    escrowAddress: Address,
    account: Address
  ): Promise<bigint> {
    const depositTotal = await this.publicClient.readContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "depositAmount",
    });
    const share = await this.publicClient.readContract({
      address: potAddress,
      abi: rentPotAbi,
      functionName: "shareOf",
      args: [account, depositTotal],
    });

    const wallet = this.walletFor(account);
    const approveHash = await wallet.writeContract({
      address: this.mockUsdc,
      abi: mockUSDCAbi,
      functionName: "approve",
      args: [escrowAddress, share],
    });
    await this.publicClient.waitForTransactionReceipt({ hash: approveHash });

    const depHash = await wallet.writeContract({
      address: escrowAddress,
      abi: depositEscrowAbi,
      functionName: "deposit",
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash: depHash });
    assert(receipt.status === "success", `deposit failed for ${account}`);
    return share;
  }

  async proposeDeduction(
    escrowAddress: Address,
    landlord: Address,
    amount: bigint,
    note: string
  ): Promise<bigint> {
    const reasonHash = keccak256(encodePacked(["string"], [note]));
    const wallet = this.walletFor(landlord);
    const hash = await wallet.writeContract({
      address: escrowAddress,
      abi: depositEscrowAbi,
      functionName: "proposeDeduction",
      args: [amount, reasonHash],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", "proposeDeduction failed");
    const logs = parseEventLogs({
      abi: depositEscrowAbi,
      logs: receipt.logs,
      eventName: "DeductionProposed",
    });
    assert(logs.length === 1, "DeductionProposed event missing");
    return logs[0].args.proposedAt;
  }

  async claimFullRefund(escrowAddress: Address, tenant: Address): Promise<void> {
    const wallet = this.walletFor(tenant);
    const hash = await wallet.writeContract({
      address: escrowAddress,
      abi: depositEscrowAbi,
      functionName: "claimFullRefund",
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", "claimFullRefund failed");
  }

  async dispute(escrowAddress: Address, tenant: Address): Promise<bigint> {
    const wallet = this.walletFor(tenant);
    const hash = await wallet.writeContract({
      address: escrowAddress,
      abi: depositEscrowAbi,
      functionName: "dispute",
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", "dispute failed");
    const logs = parseEventLogs({
      abi: depositEscrowAbi,
      logs: receipt.logs,
      eventName: "Disputed",
    });
    assert(logs.length === 1, "Disputed event missing");
    return logs[0].args.disputedAt;
  }

  async finalize(escrowAddress: Address, caller: Address): Promise<void> {
    const wallet = this.walletFor(caller);
    const hash = await wallet.writeContract({
      address: escrowAddress,
      abi: depositEscrowAbi,
      functionName: "finalize",
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", "finalize failed");
  }

  async resolve(
    escrowAddress: Address,
    mediator: Address,
    amountToLandlord: bigint
  ): Promise<void> {
    const wallet = this.walletFor(mediator);
    const hash = await wallet.writeContract({
      address: escrowAddress,
      abi: depositEscrowAbi,
      functionName: "resolve",
      args: [amountToLandlord],
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", "resolve failed");
  }

  async claimEscrowRefund(escrowAddress: Address, tenant: Address): Promise<void> {
    const wallet = this.walletFor(tenant);
    const hash = await wallet.writeContract({
      address: escrowAddress,
      abi: depositEscrowAbi,
      functionName: "claimRefund",
    });
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
    assert(receipt.status === "success", `escrow claimRefund failed for ${tenant}`);
  }
}
