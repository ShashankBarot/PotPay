import { getActiveChainKey, type SupportedChainKey } from "./chains";
import { getDeploymentConfig } from "./deployments";
import type { RentPotRecord } from "./mock-data";
import { NextAction } from "./rent-params";

export interface PotDiscoveryQuery {
  userAddress: `0x${string}` | null;
  chainKey?: SupportedChainKey;
}

export interface PotMulticallPlan {
  factoryAddress: `0x${string}`;
  deploymentBlock: number;
  factoryCalls: readonly ("allPots" | "potsOf")[];
  perPotCalls: readonly string[];
  escrowResolution: string;
}

export interface PotDiscoveryService {
  readonly mode: "mock" | "chain";
  getMulticallPlan: (chainKey?: SupportedChainKey) => PotMulticallPlan;
  discoverPots: (
    allRecords: RentPotRecord[],
    query: PotDiscoveryQuery
  ) => Promise<RentPotRecord[]>;
}

/**
 * Planned on-chain multicall discovery recipe (wired to ABI in Phase 3).
 * Note: Frozen PotFactory exposes `allPots()` returning `address[]` and `potsOf(address)`
 * (there is no `potAt(uint256)` getter).
 */
export function buildPotMulticallPlan(
  chainKey: SupportedChainKey = getActiveChainKey()
): PotMulticallPlan {
  const deployment = getDeploymentConfig(chainKey);
  return {
    factoryAddress: deployment.potFactory,
    deploymentBlock: deployment.deploymentBlock,
    factoryCalls: ["allPots", "potsOf"],
    perPotCalls: [
      "isMember(address)",
      "landlord()",
      "mediator()",
      "potStatus()",
      "currentCycle()",
      "rentAmount()",
      "depositAmount()",
      "memberCount()",
      "memberTarget()",
      "firstDue()",
      "period()",
      "grace()",
      "cancelWindow()",
      "refundAfter()",
      "landlordNameHash()",
    ],
    escrowResolution:
      "Read PotCreated(creator, pot, escrow) logs from deploymentBlock to pair each pot with its DepositEscrow.",
  };
}

export const mockPotDiscoveryService: PotDiscoveryService = {
  mode: "mock",
  getMulticallPlan: buildPotMulticallPlan,
  async discoverPots(allRecords, { userAddress }) {
    if (!userAddress) {
      return allRecords;
    }
    const lower = userAddress.toLowerCase();
    const matched = allRecords.filter((pot) => {
      const isCreator = pot.creator.toLowerCase() === lower;
      const isMember = pot.members.some(
        (m) => m.address.toLowerCase() === lower
      );
      const isLandlord = pot.landlordAddress?.toLowerCase() === lower;
      const isMediator = pot.params.mediator.toLowerCase() === lower;
      return isCreator || isMember || isLandlord || isMediator;
    });
    // In prototype mode, fall back to full mock sample list if a fresh custom email has no pots yet.
    return matched.length > 0 ? matched : allRecords;
  },
};

/**
 * Mirrors RentPot.nextActionFor(address account) using chainTime (never Date.now()).
 */
export function computeNextActionFor(
  pot: RentPotRecord,
  accountAddress: `0x${string}` | null,
  chainTime: number
): NextAction {
  const addrLower = accountAddress?.toLowerCase() ?? "";
  const member = accountAddress
    ? pot.members.find((m) => m.address.toLowerCase() === addrLower)
    : undefined;
  const joined = Boolean(member);

  if (!joined && pot.potStatus === "Draft") {
    if (pot.members.length < Number(pot.params.memberTarget)) {
      return NextAction.JoinPot;
    }
    if (!pot.landlordAddress) {
      return NextAction.ClaimLandlord;
    }
    return NextAction.Wait;
  }

  const totalCycles = Number(pot.params.cycles);
  if (joined && member && pot.potStatus === "Active" && pot.settledCycles < totalCycles) {
    const cycle = pot.cycles[pot.settledCycles];
    if (cycle && cycle.status === "Open") {
      const memberContribution =
        cycle.contributedByAddress[member.address] ?? 0n;
      const dueDate = cycle.dueDate;
      const refundDeadline = dueDate + Number(pot.params.refundAfter);
      const cancelDeadline = dueDate - Number(pot.params.cancelWindow);

      if (memberContribution < member.shareUsdcBase && chainTime <= refundDeadline) {
        return NextAction.Contribute;
      }
      if (cycle.totalUsdcBase === pot.params.rentAmount && chainTime >= dueDate) {
        return NextAction.TriggerRelease;
      }
      if (memberContribution > 0n && chainTime < cancelDeadline) {
        return NextAction.Withdraw;
      }
    }
  } else if (pot.settledCycles < totalCycles) {
    const cycle = pot.cycles[pot.settledCycles];
    if (
      cycle &&
      cycle.status === "Open" &&
      cycle.totalUsdcBase === pot.params.rentAmount &&
      chainTime >= cycle.dueDate
    ) {
      return NextAction.TriggerRelease;
    }
  }

  if (accountAddress) {
    for (const cycle of pot.cycles) {
      const contributed = cycle.contributedByAddress[accountAddress] ?? 0n;
      const refunded = cycle.refundedByAddress[accountAddress] ?? 0n;
      if (cycle.status === "Failed" && contributed > 0n && refunded === 0n) {
        return NextAction.ClaimRefund;
      }
    }
  }

  if (pot.potStatus === "Completed") {
    return NextAction.None;
  }
  return NextAction.Wait;
}
