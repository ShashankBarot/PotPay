import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { formatUnits, getAddress, keccak256, maxUint256, stringToHex, encodePacked } from "viem";
import {
  eventArgs,
  eventValues,
  expectRevert,
  increaseTimeAndMine,
  latestTimestamp,
  readContract,
  sendContract,
  warpTo,
} from "./chain.js";

const USD = 1_000_000n;
const RENT = 400n * USD;
const DEPOSIT = 101n * USD + 3n;
const PERIOD = 120n;
const GRACE = 30n;
const CANCEL_WINDOW = 30n;
const REFUND_AFTER = 60n;
const CLAIM_WINDOW = 60n;
const DISPUTE_WINDOW = 30n;
const MEDIATOR_TIMEOUT = 60n;

export type SimulationContext = {
  root: string;
  dataRoot: string;
  rpcUrl: string;
  publicClient: any;
  testClient: any;
  wallets: any[];
  accounts: `0x${string}`[];
  abis: { factory: readonly unknown[]; rentPot: readonly unknown[]; token: readonly unknown[]; escrow: readonly unknown[] };
  addresses: { mockUSDC: `0x${string}`; potFactory: `0x${string}` };
};

export type ScenarioResult = { summary: string; numbers: Record<string, string> };
export type Scenario = { id: string; title: string; run: (ctx: SimulationContext) => Promise<ScenarioResult> };

type PotInstance = {
  pot: `0x${string}`;
  escrow: `0x${string}`;
  joinCode: `0x${string}`;
  landlordCode: `0x${string}`;
  firstDue: bigint;
  period: bigint;
  rentAmount: bigint;
  depositAmount: bigint;
  cycles: bigint;
  memberTarget: bigint;
  startBlock: bigint;
  creationReceipt: any;
};

function shareOf(total: bigint, memberTarget: bigint, index: number): bigint {
  const base = total / memberTarget;
  return index === 0 ? base + total % memberTarget : base;
}

function stringHex32(value: string): `0x${string}` {
  return keccak256(stringToHex(value));
}

async function faucetUntil(ctx: SimulationContext, accountIndex: number, required: bigint) {
  const wallet = ctx.wallets[accountIndex];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const balance = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[accountIndex]])) as bigint;
    if (balance >= required) return;
    if (attempt > 0) await increaseTimeAndMine(ctx.testClient, 3_601n);
    try {
      await sendContract(wallet, ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "faucet");
    } catch {
      // A pre-existing faucet cooldown is handled by the next one-hour retry.
    }
  }
  const finalBalance = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[accountIndex]])) as bigint;
  if (finalBalance < required) throw new Error(`Anvil faucet balance is insufficient for account ${accountIndex}.`);
}

async function createPot(
  ctx: SimulationContext,
  id: string,
  options: { rentAmount?: bigint; depositAmount?: bigint; cycles?: bigint; memberTarget?: bigint; fundAccounts?: number[] } = {},
): Promise<PotInstance> {
  const rentAmount = options.rentAmount ?? RENT;
  const depositAmount = options.depositAmount ?? 0n;
  const cycles = options.cycles ?? 3n;
  const memberTarget = options.memberTarget ?? 4n;
  const memberCount = Number(memberTarget);

  for (let i = 0; i < memberCount; i += 1) {
    const monthlyShare = shareOf(rentAmount, memberTarget, i);
    const depositShare = shareOf(depositAmount, memberTarget, i);
    const requested = monthlyShare * cycles + depositShare;
    if (requested > 0n && options.fundAccounts?.includes(i) !== false) await faucetUntil(ctx, i, requested);
  }

  const now = await latestTimestamp(ctx.publicClient);
  const firstDue = now + PERIOD;
  const joinCode = stringHex32(`sim-${id}-join-secret`);
  const landlordCode = stringHex32(`sim-${id}-landlord-secret`);
  const joinCodeHash = keccak256(encodePacked(["bytes32"], [joinCode]));
  const landlordCodeHash = keccak256(encodePacked(["bytes32"], [landlordCode]));
  const salt = stringHex32(`sim-${id}-landlord-name-salt`);
  const landlordNameHash = keccak256(encodePacked(["string", "bytes32"], ["Demo Landlord", salt]));
  const params = {
    token: ctx.addresses.mockUSDC,
    rentAmount,
    cycles,
    period: PERIOD,
    firstDue,
    grace: GRACE,
    cancelWindow: CANCEL_WINDOW,
    refundAfter: REFUND_AFTER,
    memberTarget,
    joinCodeHash,
    landlordCodeHash,
    landlordNameHash,
    depositAmount,
    mediator: ctx.accounts[5],
    claimWindow: CLAIM_WINDOW,
    disputeWindow: DISPUTE_WINDOW,
    mediatorTimeout: MEDIATOR_TIMEOUT,
  };

  const startBlock = (await ctx.publicClient.getBlockNumber()) as bigint;
  const { receipt } = await sendContract(
    ctx.wallets[0],
    ctx.publicClient,
    ctx.addresses.potFactory,
    ctx.abis.factory,
    "createRentPot",
    [params],
  );
  const created = receipt.logs
    .map((log: any) => eventArgs(log, ctx.abis.factory, "PotCreated"))
    .find((args: any) => args !== undefined);
  if (!created || typeof created.pot !== "string" || typeof created.escrow !== "string") {
    throw new Error("Factory transaction did not emit PotCreated with pot and escrow addresses.");
  }
  const pot = getAddress(created.pot);
  const escrow = getAddress(created.escrow);
  const registeredEscrow = getAddress(await readContract(ctx.publicClient, ctx.addresses.potFactory, ctx.abis.factory, "escrowOf", [pot]));
  if (registeredEscrow !== escrow) throw new Error("Factory escrowOf does not match PotCreated.");

  for (let i = 0; i < memberCount; i += 1) {
    if (options.fundAccounts?.includes(i) === false) continue;
    await sendContract(ctx.wallets[i], ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "approve", [pot, maxUint256]);
    if (depositAmount > 0n) await sendContract(ctx.wallets[i], ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "approve", [escrow, maxUint256]);
  }

  return { pot, escrow, joinCode, landlordCode, firstDue, period: PERIOD, rentAmount, depositAmount, cycles, memberTarget, startBlock, creationReceipt: receipt };
}

async function activate(ctx: SimulationContext, instance: PotInstance) {
  for (let i = 1; i < Number(instance.memberTarget); i += 1) {
    await sendContract(ctx.wallets[i], ctx.publicClient, instance.pot, ctx.abis.rentPot, "join", [instance.joinCode]);
  }
  await sendContract(ctx.wallets[4], ctx.publicClient, instance.pot, ctx.abis.rentPot, "claimLandlord", [instance.landlordCode]);
}

async function contributeShare(ctx: SimulationContext, instance: PotInstance, accountIndex: number, amount?: bigint) {
  const share = amount ?? shareOf(instance.rentAmount, instance.memberTarget, accountIndex);
  await sendContract(ctx.wallets[accountIndex], ctx.publicClient, instance.pot, ctx.abis.rentPot, "contribute", [share]);
  return share;
}

async function depositShare(ctx: SimulationContext, instance: PotInstance, accountIndex: number) {
  return sendContract(ctx.wallets[accountIndex], ctx.publicClient, instance.escrow, ctx.abis.escrow, "deposit");
}

async function allRentReleases(ctx: SimulationContext, instance: PotInstance) {
  return eventValues(ctx.publicClient, instance.pot, ctx.abis.rentPot, "RentReleased", instance.startBlock);
}

async function runKeeperOnce(ctx: SimulationContext) {
  const keeperDir = resolve(ctx.root, "keeper");
  const tsxCli = resolve(keeperDir, "node_modules", "tsx", "dist", "cli.mjs");
  if (!existsSync(tsxCli)) throw new Error("Keeper dependencies are not installed; run pnpm install in keeper/ first.");
  const output = execFileSync(
    process.execPath,
    [tsxCli, "index.ts", "--once", "--rpc", ctx.rpcUrl, "--chain", "anvil"],
    {
      cwd: keeperDir,
      encoding: "utf8",
      env: { ...process.env, POTPAY_REPO_ROOT: ctx.dataRoot },
      timeout: 60_000,
    },
  );
  return output.trim();
}

const s1: Scenario = {
  id: "S1",
  title: "Happy path: 4 roommates, 3 cycles, keeper releases",
  async run(ctx) {
    const instance = await createPot(ctx, "s1");
    await activate(ctx, instance);
    for (let cycle = 0; cycle < Number(instance.cycles); cycle += 1) {
      for (let member = 0; member < Number(instance.memberTarget); member += 1) await contributeShare(ctx, instance, member);
      const dueDate = instance.firstDue + BigInt(cycle) * instance.period;
      await warpTo(ctx.testClient, ctx.publicClient, dueDate);
      const keeperOutput = await runKeeperOnce(ctx);
      if (!keeperOutput.includes("release")) throw new Error(`Keeper did not report release for S1 cycle ${cycle}.`);
    }
    const releases = await allRentReleases(ctx, instance);
    const landlordBalance = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[4]])) as bigint;
    const receipts = releases.map((args: Record<string, unknown>) => String(args.receiptId)).join(",");
    if (releases.length !== 3 || landlordBalance !== instance.rentAmount * 3n || receipts !== "1,2,3") {
      throw new Error(`S1 mismatch: releases=${releases.length}, landlord=${landlordBalance}, receipts=${receipts}.`);
    }
    return { summary: "Three sequential receipts; all releases were triggered by keeper.", numbers: { landlordRent: formatUnits(landlordBalance, 6), receipts, cycles: "3" } };
  },
};

const s2: Scenario = {
  id: "S2",
  title: "One roommate defaults; keeper fails cycle and others recover",
  async run(ctx) {
    const instance = await createPot(ctx, "s2", { cycles: 1n });
    await activate(ctx, instance);
    const paid = [0, 1, 2];
    const before = new Map<number, bigint>();
    for (const member of paid) {
      before.set(member, await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[member]]));
      await contributeShare(ctx, instance, member);
    }
    await warpTo(ctx.testClient, ctx.publicClient, instance.firstDue + REFUND_AFTER + 1n);
    const keeperOutput = await runKeeperOnce(ctx);
    if (!keeperOutput.includes("markFailed")) throw new Error("Keeper did not report markFailed for S2.");
    for (const member of paid) await sendContract(ctx.wallets[member], ctx.publicClient, instance.pot, ctx.abis.rentPot, "claimRefund", [0n]);
    const landlordBalance = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[4]])) as bigint;
    const potBalance = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [instance.pot])) as bigint;
    const recovered = paid.map((member) => before.get(member)!);
    for (let i = 0; i < paid.length; i += 1) {
      const actual = await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[paid[i]]]);
      if (actual !== recovered[i]) {
        throw new Error(`S2 refund mismatch for member ${paid[i]}: before=${before.get(paid[i])}, actual=${actual}, expected=${recovered[i]}, share=${shareOf(instance.rentAmount, instance.memberTarget, paid[i])}.`);
      }
    }
    if (landlordBalance !== 0n || potBalance !== 0n) throw new Error(`S2 residual balances: landlord=${landlordBalance}, pot=${potBalance}.`);
    const failed = await eventValues(ctx.publicClient, instance.pot, ctx.abis.rentPot, "CycleFailed", instance.startBlock);
    const refunds = await eventValues(ctx.publicClient, instance.pot, ctx.abis.rentPot, "Refunded", instance.startBlock);
    if (failed.length !== 1 || refunds.length !== 3) throw new Error(`S2 event mismatch: failed=${failed.length}, refunds=${refunds.length}.`);
    return { summary: "Keeper failed the underfunded cycle; the three payers pulled exact refunds.", numbers: { cycleTotal: formatUnits(BigInt(failed[0].cycleTotal as bigint), 6), landlord: "0", recoveredMembers: "3", refundEvents: String(refunds.length) } };
  },
};

const s3: Scenario = {
  id: "S3",
  title: "Cancel in window; withdrawal closes at deadline",
  async run(ctx) {
    const instance = await createPot(ctx, "s3", { cycles: 1n });
    await activate(ctx, instance);
    await contributeShare(ctx, instance, 1);
    const deadline = instance.firstDue - CANCEL_WINDOW;
    // The next automined transaction gets a timestamp one second later.
    await warpTo(ctx.testClient, ctx.publicClient, deadline - 2n);
    const before = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[1]])) as bigint;
    await sendContract(ctx.wallets[1], ctx.publicClient, instance.pot, ctx.abis.rentPot, "withdraw", [25n * USD]);
    const afterWithdrawal = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[1]])) as bigint;
    if (afterWithdrawal !== before + 25n * USD) throw new Error("S3 withdrawal amount mismatch.");
    await warpTo(ctx.testClient, ctx.publicClient, deadline - 1n);
    await expectRevert(() => sendContract(ctx.wallets[1], ctx.publicClient, instance.pot, ctx.abis.rentPot, "withdraw", [75n * USD]), "withdraw at cancel deadline");
    const withdrawn = await eventValues(ctx.publicClient, instance.pot, ctx.abis.rentPot, "Withdrawn", instance.startBlock);
    const cycleTotal = (await readContract(ctx.publicClient, instance.pot, ctx.abis.rentPot, "cycleTotal", [0n])) as bigint;
    if (withdrawn.length !== 1 || cycleTotal !== 75n * USD) throw new Error("S3 ledger or event mismatch.");
    return { summary: "A partial withdrawal worked one second before the deadline; withdrawal reverted at it.", numbers: { withdrawn: formatUnits(25n * USD, 6), remaining: formatUnits(cycleTotal, 6), withdrawEvents: String(withdrawn.length) } };
  },
};

const s4: Scenario = {
  id: "S4",
  title: "Late but complete rent release",
  async run(ctx) {
    const instance = await createPot(ctx, "s4", { cycles: 1n });
    await activate(ctx, instance);
    for (let member = 0; member < 3; member += 1) await contributeShare(ctx, instance, member);
    const fundedAt = instance.firstDue + GRACE + 1n;
    await warpTo(ctx.testClient, ctx.publicClient, fundedAt);
    await contributeShare(ctx, instance, 3);
    await sendContract(ctx.wallets[5], ctx.publicClient, instance.pot, ctx.abis.rentPot, "release", [0n]);
    const releases = await allRentReleases(ctx, instance);
    const landlordBalance = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[4]])) as bigint;
    if (releases.length !== 1 || releases[0].late !== true || landlordBalance !== instance.rentAmount) {
      throw new Error("S4 expected one late receipt and exact rent payment.");
    }
    return { summary: "Late funding still released rent and produced a late receipt.", numbers: { fundedAt: String(fundedAt), late: String(releases[0].late), landlordRent: formatUnits(landlordBalance, 6) } };
  },
};

const s5: Scenario = {
  id: "S5",
  title: "Clean deposit: full refund",
  async run(ctx) {
    const instance = await createPot(ctx, "s5", { cycles: 1n, depositAmount: DEPOSIT });
    await activate(ctx, instance);
    const before = new Map<number, bigint>();
    for (let member = 0; member < 4; member += 1) {
      before.set(member, await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[member]]));
      await depositShare(ctx, instance, member);
    }
    const leaseEnd = instance.firstDue + instance.cycles * instance.period;
    await warpTo(ctx.testClient, ctx.publicClient, leaseEnd + CLAIM_WINDOW + 1n);
    await sendContract(ctx.wallets[1], ctx.publicClient, instance.escrow, ctx.abis.escrow, "claimFullRefund");
    let entitlementTotal = 0n;
    for (let member = 0; member < 4; member += 1) {
      const entitlement = (await readContract(ctx.publicClient, instance.escrow, ctx.abis.escrow, "refundEntitlement", [ctx.accounts[member]])) as bigint;
      entitlementTotal += entitlement;
      await sendContract(ctx.wallets[member], ctx.publicClient, instance.escrow, ctx.abis.escrow, "claimRefund");
      const after = await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[member]]);
      if (after !== before.get(member)! ) throw new Error(`S5 full refund mismatch for member ${member}.`);
    }
    const settled = await eventValues(ctx.publicClient, instance.escrow, ctx.abis.escrow, "FullRefundSettled", instance.startBlock);
    const refundEvents = await eventValues(ctx.publicClient, instance.escrow, ctx.abis.escrow, "RefundClaimed", instance.startBlock);
    if (entitlementTotal !== DEPOSIT || settled.length !== 1 || refundEvents.length !== 4) throw new Error("S5 refund or event totals do not match deposits.");
    return { summary: "No deduction was proposed; all tenant deposits were returned via claims.", numbers: { deposited: formatUnits(DEPOSIT, 6), refunded: formatUnits(entitlementTotal, 6), claims: String(refundEvents.length) } };
  },
};

const s6: Scenario = {
  id: "S6",
  title: "Deduction, no dispute, finalize after dispute window",
  async run(ctx) {
    const instance = await createPot(ctx, "s6", { cycles: 1n, depositAmount: DEPOSIT });
    await activate(ctx, instance);
    for (let member = 0; member < 4; member += 1) await depositShare(ctx, instance, member);
    const leaseEnd = instance.firstDue + instance.cycles * instance.period;
    await warpTo(ctx.testClient, ctx.publicClient, leaseEnd + 1n);
    const deduction = 17n * USD + 1n;
    const reasonHash = keccak256(stringToHex("Move-out repair note"));
    await sendContract(ctx.wallets[4], ctx.publicClient, instance.escrow, ctx.abis.escrow, "proposeDeduction", [deduction, reasonHash]);
    const proposedAt = (await readContract(ctx.publicClient, instance.escrow, ctx.abis.escrow, "proposedAt")) as bigint;
    await warpTo(ctx.testClient, ctx.publicClient, proposedAt + DISPUTE_WINDOW + 1n);
    const landlordBefore = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[4]])) as bigint;
    await sendContract(ctx.wallets[5], ctx.publicClient, instance.escrow, ctx.abis.escrow, "finalize");
    const landlordAfter = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[4]])) as bigint;
    const refundTotal = (await readContract(ctx.publicClient, instance.escrow, ctx.abis.escrow, "totalRefundEntitlement")) as bigint;
    const finalized = await eventValues(ctx.publicClient, instance.escrow, ctx.abis.escrow, "Finalized", instance.startBlock);
    if (landlordAfter - landlordBefore !== deduction || deduction + refundTotal !== DEPOSIT || finalized.length !== 1) {
      throw new Error("S6 landlord payment, refund total, or event mismatch.");
    }
    return { summary: "Landlord received the deduction after the dispute window; the remainder stayed pull-refundable.", numbers: { deduction: formatUnits(deduction, 6), refundEntitlement: formatUnits(refundTotal, 6), settlementTotal: formatUnits(deduction + refundTotal, 6) } };
  },
};

const s7: Scenario = {
  id: "S7",
  title: "Tenant dispute and mediator resolution",
  async run(ctx) {
    const instance = await createPot(ctx, "s7", { cycles: 1n, depositAmount: DEPOSIT });
    await activate(ctx, instance);
    for (let member = 0; member < 4; member += 1) await depositShare(ctx, instance, member);
    const leaseEnd = instance.firstDue + instance.cycles * instance.period;
    await warpTo(ctx.testClient, ctx.publicClient, leaseEnd + 1n);
    const proposedDeduction = 23n * USD + 2n;
    await sendContract(ctx.wallets[4], ctx.publicClient, instance.escrow, ctx.abis.escrow, "proposeDeduction", [proposedDeduction, keccak256(stringToHex("Disputed damage note"))]);
    await sendContract(ctx.wallets[1], ctx.publicClient, instance.escrow, ctx.abis.escrow, "dispute");
    const disputedAt = (await readContract(ctx.publicClient, instance.escrow, ctx.abis.escrow, "disputedAt")) as bigint;
    // Leave one second before the mediator boundary for the resolution tx itself.
    await warpTo(ctx.testClient, ctx.publicClient, disputedAt + MEDIATOR_TIMEOUT - 2n);
    const landlordBefore = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[4]])) as bigint;
    const resolvedDeduction = 19n * USD + 4n;
    await sendContract(ctx.wallets[5], ctx.publicClient, instance.escrow, ctx.abis.escrow, "resolve", [resolvedDeduction]);
    const landlordAfter = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[4]])) as bigint;
    const refundTotal = (await readContract(ctx.publicClient, instance.escrow, ctx.abis.escrow, "totalRefundEntitlement")) as bigint;
    const disputed = await eventValues(ctx.publicClient, instance.escrow, ctx.abis.escrow, "Disputed", instance.startBlock);
    const resolved = await eventValues(ctx.publicClient, instance.escrow, ctx.abis.escrow, "Resolved", instance.startBlock);
    if (landlordAfter - landlordBefore !== resolvedDeduction || resolvedDeduction + refundTotal !== DEPOSIT || disputed.length !== 1 || resolved.length !== 1) {
      throw new Error("S7 mediator settlement, balances, or events mismatch.");
    }
    return { summary: "Tenant disputed and mediator resolved before timeout; deposits were conserved.", numbers: { landlordPayment: formatUnits(resolvedDeduction, 6), refundEntitlement: formatUnits(refundTotal, 6), mediatorBoundary: String(disputedAt + MEDIATOR_TIMEOUT) } };
  },
};

const s8: Scenario = {
  id: "S8",
  title: "Wrong and reused invite codes",
  async run(ctx) {
    const instance = await createPot(ctx, "s8", { cycles: 1n, fundAccounts: [] });
    const wrongCode = stringHex32("wrong-roommate-invite");
    await expectRevert(() => sendContract(ctx.wallets[1], ctx.publicClient, instance.pot, ctx.abis.rentPot, "join", [wrongCode]), "wrong invite code");
    const successfulJoin = await sendContract(ctx.wallets[1], ctx.publicClient, instance.pot, ctx.abis.rentPot, "join", [instance.joinCode]);
    await expectRevert(() => sendContract(ctx.wallets[1], ctx.publicClient, instance.pot, ctx.abis.rentPot, "join", [instance.joinCode]), "same account reuses invite");
    const memberCount = (await readContract(ctx.publicClient, instance.pot, ctx.abis.rentPot, "memberCount")) as bigint;
    const creatorJoinEvents = instance.creationReceipt.logs.flatMap((log: any) => eventArgs(log, ctx.abis.rentPot, "MemberJoined") ? [eventArgs(log, ctx.abis.rentPot, "MemberJoined")] : []);
    const roommateJoinEvents = successfulJoin.receipt.logs.flatMap((log: any) => eventArgs(log, ctx.abis.rentPot, "MemberJoined") ? [eventArgs(log, ctx.abis.rentPot, "MemberJoined")] : []);
    if (memberCount !== 2n || creatorJoinEvents.length !== 1 || roommateJoinEvents.length !== 1) {
      throw new Error(`S8 invite errors changed state or join events differ: members=${memberCount}, creatorEvents=${creatorJoinEvents.length}, roommateEvents=${roommateJoinEvents.length}.`);
    }
    return { summary: "Wrong code and same-address reuse reverted; constructor and roommate join events were confirmed.", numbers: { memberCount: String(memberCount), joinEvents: String(creatorJoinEvents.length + roommateJoinEvents.length), rejectedClaims: "2" } };
  },
};

const s9: Scenario = {
  id: "S9",
  title: "Non-divisible rent rounding",
  async run(ctx) {
    const rentAmount = 400n * USD + 3n;
    const instance = await createPot(ctx, "s9", { rentAmount, cycles: 1n });
    await activate(ctx, instance);
    const shares = [0, 1, 2, 3].map((member) => shareOf(rentAmount, 4n, member));
    if (shares.reduce((sum, share) => sum + share, 0n) !== rentAmount) throw new Error("S9 shares do not sum exactly to rent.");
    for (let member = 0; member < 4; member += 1) await contributeShare(ctx, instance, member, shares[member]);
    await warpTo(ctx.testClient, ctx.publicClient, instance.firstDue);
    await sendContract(ctx.wallets[5], ctx.publicClient, instance.pot, ctx.abis.rentPot, "release", [0n]);
    const landlordBalance = (await readContract(ctx.publicClient, ctx.addresses.mockUSDC, ctx.abis.token, "balanceOf", [ctx.accounts[4]])) as bigint;
    const releases = await allRentReleases(ctx, instance);
    if (landlordBalance !== rentAmount || releases.length !== 1) throw new Error("S9 exact rent payment or receipt failed.");
    return { summary: "Creator absorbed the 3-unit remainder; all shares summed and rent released exactly.", numbers: { shares: shares.map((share) => String(share)).join(","), shareSum: String(shares.reduce((sum, share) => sum + share, 0n)), landlordPayment: String(landlordBalance), receiptEvents: String(releases.length) } };
  },
};

export const scenarios: Scenario[] = [s1, s2, s3, s4, s5, s6, s7, s8, s9];
