"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { bytesToHex } from "viem";
import type { AuthUser } from "./auth/types";
import { getActiveChainKey } from "./chains";
import {
  getChainTime,
  getCycleWindowState,
  resetChainTime,
  useChainTime,
} from "./chainTime";
import { mapContractError } from "./errors";
import {
  hashInviteSecret,
  hashReasonNote,
  verifyLandlordName,
  type InviteBundle,
} from "./invite";
import {
  createInitialMockPots,
  createInitialMockReceipts,
  type PotMember,
  type RentPotRecord,
  type RentReleasedReceipt,
} from "./mock-data";
import {
  shareOfBaseUnits,
  splitDepositSettlementBaseUnits,
  USDC_UNIT,
} from "./rate";
import { buildReceiptFromRentReleasedEvent } from "./receipts";
import { computeLeaseEnd, type RentParams } from "./rent-params";

export const FAUCET_AMOUNT_BASE = 1_000n * USDC_UNIT;
export const FAUCET_COOLDOWN_SECONDS = 3600;

export interface CreatePotStoreInput {
  name: string;
  addressLine: string;
  landlordDisplayName: string;
  demoTimers: boolean;
  params: RentParams;
  inviteBundle: InviteBundle;
  creator: AuthUser;
  creatorAddress: `0x${string}`;
}

interface PotStoreContextValue {
  pots: RentPotRecord[];
  receipts: RentReleasedReceipt[];
  keeperEnabled: boolean;
  setKeeperEnabled: (enabled: boolean) => void;
  getPot: (id: string) => RentPotRecord | undefined;
  getReceipt: (id: string) => RentReleasedReceipt | undefined;
  getFaucetState: (address: `0x${string}` | null) => {
    balanceBase: bigint;
    availableAt: number;
    cooldownRemainingSeconds: number;
  };
  claimFaucet: (address: `0x${string}`) => bigint;
  createPot: (input: CreatePotStoreInput) => RentPotRecord;
  joinPotByCode: (params: {
    potId?: string;
    code: string;
    role: "roommate" | "landlord";
    user: AuthUser;
    userAddress: `0x${string}`;
    landlordName?: string;
    landlordSalt?: string;
  }) => { pot: RentPotRecord; alreadyJoined: boolean };
  contributeToPot: (
    potId: string,
    user: AuthUser,
    userAddress: `0x${string}`,
    amountUsdcBase: bigint
  ) => RentPotRecord;
  withdrawFromPot: (
    potId: string,
    userAddress: `0x${string}`,
    amountUsdcBase?: bigint
  ) => RentPotRecord;
  releasePotCycle: (
    potId: string,
    cycleIndex: number,
    txHash: `0x${string}`
  ) => { pot: RentPotRecord; receipt: RentReleasedReceipt };
  markCycleFailed: (potId: string, cycleIndex: number) => RentPotRecord;
  claimCycleRefund: (
    potId: string,
    cycleIndex: number,
    userAddress: `0x${string}`
  ) => RentPotRecord;
  // DepositEscrow actions
  depositToEscrow: (potId: string, userAddress: `0x${string}`) => RentPotRecord;
  proposeEscrowDeduction: (
    potId: string,
    landlordAddress: `0x${string}`,
    amountUsdcBase: bigint,
    reasonNote: string
  ) => RentPotRecord;
  claimEscrowFullRefund: (
    potId: string,
    tenantAddress: `0x${string}`
  ) => RentPotRecord;
  disputeEscrow: (potId: string, tenantAddress: `0x${string}`) => RentPotRecord;
  finalizeEscrow: (potId: string) => RentPotRecord;
  resolveEscrow: (
    potId: string,
    mediatorAddress: `0x${string}`,
    amountToLandlord: bigint
  ) => RentPotRecord;
  claimEscrowTimeoutRefund: (potId: string) => RentPotRecord;
  claimEscrowRefund: (
    potId: string,
    tenantAddress: `0x${string}`
  ) => RentPotRecord;
  resetDemo: () => void;
}

const PotStoreContext = createContext<PotStoreContextValue | null>(null);

function makeSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28);
  const suffix = Math.floor(100 + Math.random() * 900);
  return `${base || "rent-pot"}-${suffix}`;
}

function makeSyntheticAddress(seed: number): `0x${string}` {
  const tail = seed.toString(16).padStart(8, "0");
  return `0x33330000000000000000000000000000${tail}` as `0x${string}`;
}

function makeKeeperTxHash(): `0x${string}` {
  const bytes = new Uint8Array(32);
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 32; i += 1) {
      bytes[i] = (i * 17 + 7) % 256;
    }
  }
  return bytesToHex(bytes);
}

export function PotStoreProvider({ children }: { children: React.ReactNode }) {
  const [pots, setPots] = useState<RentPotRecord[]>(() => createInitialMockPots());
  const [receipts, setReceipts] = useState<RentReleasedReceipt[]>(() =>
    createInitialMockReceipts(createInitialMockPots())
  );
  const [keeperEnabled, setKeeperEnabled] = useState(true);
  const [faucetBalances, setFaucetBalances] = useState<Record<string, bigint>>({});
  const [faucetAvailableAt, setFaucetAvailableAt] = useState<Record<string, number>>({});

  const chainTime = useChainTime();

  const getPot = useCallback(
    (id: string) => pots.find((pot) => pot.id === id),
    [pots]
  );

  const getReceipt = useCallback(
    (id: string) => receipts.find((receipt) => receipt.id === id),
    [receipts]
  );

  const getFaucetState = useCallback(
    (address: `0x${string}` | null) => {
      const key = address?.toLowerCase() ?? "guest";
      const balanceBase = faucetBalances[key] ?? 2_000n * USDC_UNIT;
      const availableAt = faucetAvailableAt[key] ?? 0;
      const cooldownRemainingSeconds = Math.max(0, availableAt - chainTime);
      return { balanceBase, availableAt, cooldownRemainingSeconds };
    },
    [faucetBalances, faucetAvailableAt, chainTime]
  );

  const claimFaucet = useCallback((address: `0x${string}`) => {
    const now = getChainTime();
    const key = address.toLowerCase();
    const availableAt = faucetAvailableAt[key] ?? 0;
    if (now < availableAt) {
      throw new Error(
        mapContractError("FaucetCooldownActive", { availableAtTs: availableAt })
      );
    }
    const nextBalance = (faucetBalances[key] ?? 2_000n * USDC_UNIT) + FAUCET_AMOUNT_BASE;
    setFaucetBalances((prev) => ({ ...prev, [key]: nextBalance }));
    setFaucetAvailableAt((prev) => ({
      ...prev,
      [key]: now + FAUCET_COOLDOWN_SECONDS,
    }));
    return nextBalance;
  }, [faucetAvailableAt, faucetBalances]);

  const createPot = useCallback((input: CreatePotStoreInput): RentPotRecord => {
    const { params, inviteBundle, creator, creatorAddress } = input;
    const creatorShare = shareOfBaseUnits(
      params.rentAmount,
      params.memberTarget,
      1
    );

    const creatorMember: PotMember = {
      id: creator.id,
      name: creator.name,
      email: creator.email,
      address: creatorAddress,
      memberIndex: 1,
      shareUsdcBase: creatorShare,
      contributedUsdcBase: 0n,
      refundedUsdcBase: 0n,
    };

    const id = makeSlug(input.name);
    const seedNum = Math.floor(1000 + Math.random() * 8999);
    const cyclesCount = Number(params.cycles);
    const firstDueNum = Number(params.firstDue);
    const periodNum = Number(params.period);
    const leaseEnd = Number(
      computeLeaseEnd(params.firstDue, params.cycles, params.period)
    );

    const newPot: RentPotRecord = {
      id,
      potAddress: makeSyntheticAddress(seedNum),
      name: input.name.trim(),
      addressLine: input.addressLine.trim() || "Bengaluru",
      creator: creatorAddress,
      landlordAddress: null,
      landlordDisplayName: input.landlordDisplayName.trim(),
      landlordEmailVerified: false,
      potStatus: "Draft",
      settledCycles: 0,
      receiptCount: 0,
      demoTimers: input.demoTimers,
      params,
      joinSecret: inviteBundle.joinSecret,
      landlordSecret: inviteBundle.landlordSecret,
      landlordSalt: inviteBundle.landlordSalt,
      members: [creatorMember],
      cycles: Array.from({ length: cyclesCount }, (_, idx) => ({
        cycleIndex: idx,
        dueDate: firstDueNum + idx * periodNum,
        totalUsdcBase: 0n,
        fundedAt: 0,
        status: "Open",
        contributedByAddress: {},
        refundedByAddress: {},
      })),
      escrow: {
        escrowAddress: makeSyntheticAddress(seedNum + 1),
        leaseEnd,
        status: "Held",
        totalDeposited: 0n,
        depositedByAddress: {},
        hasDeposited: {},
        proposedAmount: 0n,
        proposedAt: 0,
        disputedAt: 0,
        amountToLandlord: 0n,
        totalRefundEntitlement: 0n,
        refundEntitlementByAddress: {},
        refundClaimedByAddress: {},
      },
    };

    setPots((prev) => [newPot, ...prev]);
    return newPot;
  }, []);

  const joinPotByCode = useCallback(
    ({
      potId,
      code,
      role,
      user,
      userAddress,
      landlordName,
      landlordSalt,
    }: {
      potId?: string;
      code: string;
      role: "roommate" | "landlord";
      user: AuthUser;
      userAddress: `0x${string}`;
      landlordName?: string;
      landlordSalt?: string;
    }) => {
      const normalizedCode = code.trim();
      if (!/^0x[0-9a-fA-F]{64}$/.test(normalizedCode)) {
        throw new Error(mapContractError("InvalidInviteCode"));
      }
      const presentedHash = hashInviteSecret(normalizedCode as `0x${string}`).toLowerCase();

      const targetPot = pots.find((pot) => {
        if (potId && pot.id !== potId) return false;
        return role === "landlord"
          ? pot.params.landlordCodeHash.toLowerCase() === presentedHash
          : pot.params.joinCodeHash.toLowerCase() === presentedHash;
      });

      if (!targetPot) {
        throw new Error(mapContractError("InvalidInviteCode"));
      }
      if (targetPot.potStatus !== "Draft") {
        throw new Error(mapContractError("PotNotDraft"));
      }
      if (userAddress.toLowerCase() === targetPot.params.mediator.toLowerCase()) {
        throw new Error(mapContractError("MediatorCannotClaim"));
      }

      if (role === "landlord") {
        if (targetPot.landlordAddress) {
          throw new Error(mapContractError("LandlordAlreadyClaimed"));
        }
        const isAlreadyMember = targetPot.members.some(
          (m) => m.address.toLowerCase() === userAddress.toLowerCase()
        );
        if (isAlreadyMember) {
          throw new Error(mapContractError("LandlordIsMember"));
        }
        if (landlordName && landlordSalt) {
          const validName = verifyLandlordName(
            landlordName,
            landlordSalt as `0x${string}`,
            targetPot.params.landlordNameHash
          );
          if (!validName) {
            throw new Error(
              "Landlord name and salt in link do not match on-chain landlordNameHash."
            );
          }
        }

        const updated: RentPotRecord = {
          ...targetPot,
          landlordAddress: userAddress,
          landlordDisplayName: landlordName?.trim() || user.name || targetPot.landlordDisplayName,
          landlordEmailVerified: true,
          potStatus:
            targetPot.members.length >= Number(targetPot.params.memberTarget)
              ? "Active"
              : "Draft",
        };
        setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        return { pot: updated, alreadyJoined: false };
      }

      const existing = targetPot.members.find(
        (m) => m.address.toLowerCase() === userAddress.toLowerCase()
      );
      if (existing) {
        return { pot: targetPot, alreadyJoined: true };
      }
      if (targetPot.landlordAddress?.toLowerCase() === userAddress.toLowerCase()) {
        throw new Error(mapContractError("LandlordIsMember"));
      }
      if (targetPot.members.length >= Number(targetPot.params.memberTarget)) {
        throw new Error(mapContractError("MemberLimitReached"));
      }

      const nextIndex = targetPot.members.length + 1;
      const memberShare = shareOfBaseUnits(
        targetPot.params.rentAmount,
        targetPot.params.memberTarget,
        nextIndex
      );
      const nextMembers: PotMember[] = [
        ...targetPot.members,
        {
          id: user.id,
          name: user.name,
          email: user.email,
          address: userAddress,
          memberIndex: nextIndex,
          shareUsdcBase: memberShare,
          contributedUsdcBase: 0n,
          refundedUsdcBase: 0n,
        },
      ];

      const updated: RentPotRecord = {
        ...targetPot,
        members: nextMembers,
        potStatus:
          nextMembers.length >= Number(targetPot.params.memberTarget) &&
          targetPot.landlordAddress !== null
            ? "Active"
            : "Draft",
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return { pot: updated, alreadyJoined: false };
    },
    [pots]
  );

  const contributeToPot = useCallback(
    (
      potId: string,
      user: AuthUser,
      userAddress: `0x${string}`,
      amountUsdcBase: bigint
    ): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      if (target.potStatus !== "Active") {
        throw new Error(mapContractError("PotNotActive"));
      }
      if (amountUsdcBase <= 0n) {
        throw new Error(mapContractError("InvalidAmount"));
      }
      const cycleIdx = target.settledCycles;
      const cycle = target.cycles[cycleIdx];
      if (!cycle || cycle.status !== "Open") {
        throw new Error(mapContractError("WrongCycle"));
      }
      if (now > cycle.dueDate + Number(target.params.refundAfter)) {
        throw new Error(mapContractError("CycleExpired"));
      }

      const memberIdx = target.members.findIndex(
        (m) => m.address.toLowerCase() === userAddress.toLowerCase()
      );
      if (memberIdx === -1) {
        throw new Error(mapContractError("NotMember"));
      }

      const member = target.members[memberIdx];
      const already = cycle.contributedByAddress[member.address] ?? 0n;
      const remaining = member.shareUsdcBase - already;
      if (amountUsdcBase > remaining) {
        throw new Error(
          mapContractError("ShareExceeded", { shareUsdcBase: remaining })
        );
      }

      const nextContributed = already + amountUsdcBase;
      const nextCycleTotal = cycle.totalUsdcBase + amountUsdcBase;
      const nextFundedAt =
        nextCycleTotal === target.params.rentAmount ? now : cycle.fundedAt;

      const nextMembers = target.members.map((m, idx) =>
        idx === memberIdx
          ? {
              ...m,
              name: user.name || m.name,
              contributedUsdcBase: nextContributed,
              paidAtTs: now,
            }
          : m
      );

      const nextCycles = target.cycles.map((c, idx) =>
        idx === cycleIdx
          ? {
              ...c,
              totalUsdcBase: nextCycleTotal,
              fundedAt: nextFundedAt,
              contributedByAddress: {
                ...c.contributedByAddress,
                [member.address]: nextContributed,
              },
            }
          : c
      );

      const updated: RentPotRecord = {
        ...target,
        members: nextMembers,
        cycles: nextCycles,
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const withdrawFromPot = useCallback(
    (
      potId: string,
      userAddress: `0x${string}`,
      amountUsdcBase?: bigint
    ): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      if (target.potStatus !== "Active") {
        throw new Error(mapContractError("PotNotActive"));
      }
      const cycleIdx = target.settledCycles;
      const cycle = target.cycles[cycleIdx];
      if (!cycle || cycle.status !== "Open") {
        throw new Error(mapContractError("WrongCycle"));
      }
      const cancelDeadline = cycle.dueDate - Number(target.params.cancelWindow);
      if (now >= cancelDeadline) {
        throw new Error(
          mapContractError("WithdrawalWindowClosed", {
            cancelDeadlineTs: cancelDeadline,
          })
        );
      }

      const memberIdx = target.members.findIndex(
        (m) => m.address.toLowerCase() === userAddress.toLowerCase()
      );
      if (memberIdx === -1) {
        throw new Error(mapContractError("NotMember"));
      }
      const member = target.members[memberIdx];
      const currentContribution = cycle.contributedByAddress[member.address] ?? 0n;
      const withdrawAmount = amountUsdcBase ?? currentContribution;
      if (withdrawAmount <= 0n || withdrawAmount > currentContribution) {
        throw new Error(mapContractError("NothingToWithdraw"));
      }

      const nextContributed = currentContribution - withdrawAmount;
      const nextCycleTotal = cycle.totalUsdcBase - withdrawAmount;
      const nextFundedAt =
        nextCycleTotal < target.params.rentAmount ? 0 : cycle.fundedAt;

      const nextMembers = target.members.map((m, idx) =>
        idx === memberIdx
          ? {
              ...m,
              contributedUsdcBase: nextContributed,
              paidAtTs: nextContributed > 0n ? m.paidAtTs : undefined,
            }
          : m
      );

      const nextCycles = target.cycles.map((c, idx) =>
        idx === cycleIdx
          ? {
              ...c,
              totalUsdcBase: nextCycleTotal,
              fundedAt: nextFundedAt,
              contributedByAddress: {
                ...c.contributedByAddress,
                [member.address]: nextContributed,
              },
            }
          : c
      );

      const updated: RentPotRecord = {
        ...target,
        members: nextMembers,
        cycles: nextCycles,
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const releasePotCycle = useCallback(
    (potId: string, cycleIndex: number, txHash: `0x${string}`) => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      const cycle = target.cycles[cycleIndex];
      if (!cycle) throw new Error(mapContractError("InvalidCycle"));
      if (cycle.status !== "Open") {
        throw new Error(mapContractError("CycleAlreadySettled"));
      }
      if (cycleIndex !== target.settledCycles) {
        throw new Error(mapContractError("WrongCycle"));
      }
      if (now < cycle.dueDate) {
        throw new Error(mapContractError("CycleNotDue"));
      }
      if (cycle.totalUsdcBase !== target.params.rentAmount) {
        throw new Error(mapContractError("CycleNotFunded"));
      }
      if (!target.landlordAddress) {
        throw new Error(mapContractError("PotNotActive"));
      }

      const nextReceiptId = BigInt(target.receiptCount + 1);
      const nextSettled = target.settledCycles + 1;
      const completed = nextSettled === Number(target.params.cycles);
      const late = cycle.fundedAt > cycle.dueDate + Number(target.params.grace);

      const receipt = buildReceiptFromRentReleasedEvent({
        pot: target,
        receiptId: nextReceiptId,
        cycle: cycleIndex,
        landlord: target.landlordAddress,
        amount: target.params.rentAmount,
        fundedAt: cycle.fundedAt,
        late,
        txHash,
        chainKey: getActiveChainKey(),
      });

      const nextCycles = target.cycles.map((c, idx) =>
        idx === cycleIndex
          ? { ...c, status: "Released" as const, receiptId: receipt.id }
          : c
      );

      const nextMembers = target.members.map((m) => ({
        ...m,
        contributedUsdcBase: 0n,
        paidAtTs: undefined,
      }));

      const updated: RentPotRecord = {
        ...target,
        settledCycles: nextSettled,
        receiptCount: Number(nextReceiptId),
        potStatus: completed ? "Completed" : "Active",
        cycles: nextCycles,
        members: nextMembers,
      };

      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setReceipts((prev) => [receipt, ...prev]);
      return { pot: updated, receipt };
    },
    [pots]
  );

  const markCycleFailed = useCallback(
    (potId: string, cycleIndex: number): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      const cycle = target.cycles[cycleIndex];
      if (!cycle) throw new Error(mapContractError("InvalidCycle"));
      if (cycle.status !== "Open") {
        throw new Error(mapContractError("CycleAlreadySettled"));
      }
      if (cycleIndex !== target.settledCycles) {
        throw new Error(mapContractError("WrongCycle"));
      }
      if (now <= cycle.dueDate + Number(target.params.refundAfter)) {
        throw new Error(mapContractError("RefundNotReady"));
      }
      if (cycle.totalUsdcBase >= target.params.rentAmount) {
        throw new Error(mapContractError("CycleFullyFunded"));
      }

      const nextSettled = target.settledCycles + 1;
      const completed = nextSettled === Number(target.params.cycles);

      const nextCycles = target.cycles.map((c, idx) =>
        idx === cycleIndex ? { ...c, status: "Failed" as const } : c
      );
      const nextMembers = target.members.map((m) => ({
        ...m,
        contributedUsdcBase: 0n,
        paidAtTs: undefined,
      }));

      const updated: RentPotRecord = {
        ...target,
        settledCycles: nextSettled,
        potStatus: completed ? "Completed" : "Active",
        cycles: nextCycles,
        members: nextMembers,
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const claimCycleRefund = useCallback(
    (
      potId: string,
      cycleIndex: number,
      userAddress: `0x${string}`
    ): RentPotRecord => {
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      const cycle = target.cycles[cycleIndex];
      if (!cycle) throw new Error(mapContractError("InvalidCycle"));
      if (cycle.status !== "Failed") {
        throw new Error(mapContractError("CycleNotFailed"));
      }
      const member = target.members.find(
        (m) => m.address.toLowerCase() === userAddress.toLowerCase()
      );
      if (!member) throw new Error(mapContractError("NotMember"));

      const contributed = cycle.contributedByAddress[member.address] ?? 0n;
      if (contributed <= 0n) {
        throw new Error(mapContractError("NothingToRefund"));
      }

      const prevRefunded = cycle.refundedByAddress[member.address] ?? 0n;
      const nextCycles = target.cycles.map((c, idx) =>
        idx === cycleIndex
          ? {
              ...c,
              contributedByAddress: {
                ...c.contributedByAddress,
                [member.address]: 0n,
              },
              refundedByAddress: {
                ...c.refundedByAddress,
                [member.address]: prevRefunded + contributed,
              },
            }
          : c
      );

      const nextMembers = target.members.map((m) =>
        m.address === member.address
          ? { ...m, refundedUsdcBase: m.refundedUsdcBase + contributed }
          : m
      );

      const updated: RentPotRecord = {
        ...target,
        cycles: nextCycles,
        members: nextMembers,
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  // DepositEscrow actions
  const depositToEscrow = useCallback(
    (potId: string, userAddress: `0x${string}`): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      const member = target.members.find(
        (m) => m.address.toLowerCase() === userAddress.toLowerCase()
      );
      if (!member) throw new Error(mapContractError("NotMember"));
      if (now > target.escrow.leaseEnd) {
        throw new Error(mapContractError("DepositWindowClosed"));
      }
      if (target.escrow.hasDeposited[member.address]) {
        throw new Error(mapContractError("AlreadyDeposited"));
      }

      const share = shareOfBaseUnits(
        target.params.depositAmount,
        target.params.memberTarget,
        member.memberIndex
      );

      const updated: RentPotRecord = {
        ...target,
        escrow: {
          ...target.escrow,
          totalDeposited: target.escrow.totalDeposited + share,
          depositedByAddress: {
            ...target.escrow.depositedByAddress,
            [member.address]: share,
          },
          hasDeposited: {
            ...target.escrow.hasDeposited,
            [member.address]: true,
          },
        },
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const proposeEscrowDeduction = useCallback(
    (
      potId: string,
      landlordAddress: `0x${string}`,
      amountUsdcBase: bigint,
      reasonNote: string
    ): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      if (
        !target.landlordAddress ||
        target.landlordAddress.toLowerCase() !== landlordAddress.toLowerCase()
      ) {
        throw new Error(mapContractError("Unauthorized"));
      }
      if (target.escrow.status !== "Held") {
        throw new Error(mapContractError("InvalidStatus"));
      }
      if (now <= target.escrow.leaseEnd) {
        throw new Error(mapContractError("LeaseNotEnded"));
      }
      if (now > target.escrow.leaseEnd + Number(target.params.claimWindow)) {
        throw new Error(mapContractError("ClaimWindowExpired"));
      }
      const allDeposited =
        target.members.length === Number(target.params.memberTarget) &&
        target.escrow.totalDeposited === target.params.depositAmount &&
        target.members.every((m) => Boolean(target.escrow.hasDeposited[m.address]));
      if (!allDeposited) {
        throw new Error(mapContractError("IncompleteTenantDeposits"));
      }
      if (amountUsdcBase > target.escrow.totalDeposited) {
        throw new Error(mapContractError("InvalidAmount"));
      }

      const reasonHash = hashReasonNote(reasonNote || "Move-out inspection");
      const updated: RentPotRecord = {
        ...target,
        escrow: {
          ...target.escrow,
          status: "Proposed",
          proposedAmount: amountUsdcBase,
          proposedAt: now,
          reasonHash,
          reasonNoteLocal: reasonNote.trim() || undefined,
        },
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const claimEscrowFullRefund = useCallback(
    (potId: string, tenantAddress: `0x${string}`): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      const isMember = target.members.some(
        (m) => m.address.toLowerCase() === tenantAddress.toLowerCase()
      );
      if (!isMember) throw new Error(mapContractError("NotMember"));
      if (target.escrow.status !== "Held") {
        throw new Error(mapContractError("InvalidStatus"));
      }
      if (now <= target.escrow.leaseEnd + Number(target.params.claimWindow)) {
        throw new Error(mapContractError("ClaimWindowActive"));
      }

      const entitlements: Record<string, bigint> = {};
      for (const m of target.members) {
        entitlements[m.address] = target.escrow.depositedByAddress[m.address] ?? 0n;
      }

      const updated: RentPotRecord = {
        ...target,
        escrow: {
          ...target.escrow,
          status: "Settled",
          amountToLandlord: 0n,
          totalRefundEntitlement: target.escrow.totalDeposited,
          refundEntitlementByAddress: entitlements,
        },
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const disputeEscrow = useCallback(
    (potId: string, tenantAddress: `0x${string}`): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      const isMember = target.members.some(
        (m) => m.address.toLowerCase() === tenantAddress.toLowerCase()
      );
      if (!isMember) throw new Error(mapContractError("NotMember"));
      if (target.escrow.status !== "Proposed") {
        throw new Error(mapContractError("InvalidStatus"));
      }
      if (now > target.escrow.proposedAt + Number(target.params.disputeWindow)) {
        throw new Error(mapContractError("DisputeWindowExpired"));
      }

      const updated: RentPotRecord = {
        ...target,
        escrow: {
          ...target.escrow,
          status: "Disputed",
          disputedAt: now,
        },
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const finalizeEscrow = useCallback(
    (potId: string): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      if (target.escrow.status !== "Proposed") {
        throw new Error(mapContractError("InvalidStatus"));
      }
      if (now <= target.escrow.proposedAt + Number(target.params.disputeWindow)) {
        throw new Error(mapContractError("DisputeWindowActive"));
      }

      const depositedArray = target.members.map(
        (m) => target.escrow.depositedByAddress[m.address] ?? 0n
      );
      const settledRefunds = splitDepositSettlementBaseUnits(
        target.escrow.totalDeposited,
        target.escrow.proposedAmount,
        depositedArray
      );
      const entitlements: Record<string, bigint> = {};
      target.members.forEach((m, idx) => {
        entitlements[m.address] = settledRefunds[idx] ?? 0n;
      });

      const updated: RentPotRecord = {
        ...target,
        escrow: {
          ...target.escrow,
          status: "Settled",
          amountToLandlord: target.escrow.proposedAmount,
          totalRefundEntitlement:
            target.escrow.totalDeposited - target.escrow.proposedAmount,
          refundEntitlementByAddress: entitlements,
        },
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const resolveEscrow = useCallback(
    (
      potId: string,
      mediatorAddress: `0x${string}`,
      amountToLandlord: bigint
    ): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      if (target.params.mediator.toLowerCase() !== mediatorAddress.toLowerCase()) {
        throw new Error(mapContractError("Unauthorized"));
      }
      if (target.escrow.status !== "Disputed") {
        throw new Error(mapContractError("InvalidStatus"));
      }
      if (now >= target.escrow.disputedAt + Number(target.params.mediatorTimeout)) {
        throw new Error(mapContractError("MediatorTimeoutExpired"));
      }
      if (amountToLandlord > target.escrow.totalDeposited) {
        throw new Error(mapContractError("InvalidAmount"));
      }

      const depositedArray = target.members.map(
        (m) => target.escrow.depositedByAddress[m.address] ?? 0n
      );
      const settledRefunds = splitDepositSettlementBaseUnits(
        target.escrow.totalDeposited,
        amountToLandlord,
        depositedArray
      );
      const entitlements: Record<string, bigint> = {};
      target.members.forEach((m, idx) => {
        entitlements[m.address] = settledRefunds[idx] ?? 0n;
      });

      const updated: RentPotRecord = {
        ...target,
        escrow: {
          ...target.escrow,
          status: "Settled",
          amountToLandlord,
          totalRefundEntitlement: target.escrow.totalDeposited - amountToLandlord,
          refundEntitlementByAddress: entitlements,
        },
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const claimEscrowTimeoutRefund = useCallback(
    (potId: string): RentPotRecord => {
      const now = getChainTime();
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      if (target.escrow.status !== "Disputed") {
        throw new Error(mapContractError("InvalidStatus"));
      }
      if (now < target.escrow.disputedAt + Number(target.params.mediatorTimeout)) {
        throw new Error(mapContractError("MediatorTimeoutNotReached"));
      }

      const entitlements: Record<string, bigint> = {};
      for (const m of target.members) {
        entitlements[m.address] = target.escrow.depositedByAddress[m.address] ?? 0n;
      }

      const updated: RentPotRecord = {
        ...target,
        escrow: {
          ...target.escrow,
          status: "Settled",
          amountToLandlord: 0n,
          totalRefundEntitlement: target.escrow.totalDeposited,
          refundEntitlementByAddress: entitlements,
        },
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  const claimEscrowRefund = useCallback(
    (potId: string, tenantAddress: `0x${string}`): RentPotRecord => {
      const target = pots.find((p) => p.id === potId);
      if (!target) throw new Error("Pot not found.");
      const member = target.members.find(
        (m) => m.address.toLowerCase() === tenantAddress.toLowerCase()
      );
      if (!member) throw new Error(mapContractError("NotMember"));
      if (target.escrow.status !== "Settled") {
        throw new Error(mapContractError("InvalidStatus"));
      }
      if (target.escrow.refundClaimedByAddress[member.address]) {
        throw new Error(mapContractError("RefundAlreadyClaimed"));
      }

      const updated: RentPotRecord = {
        ...target,
        escrow: {
          ...target.escrow,
          refundClaimedByAddress: {
            ...target.escrow.refundClaimedByAddress,
            [member.address]: true,
          },
        },
      };
      setPots((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return updated;
    },
    [pots]
  );

  // Automatic keeper sweep when keeperEnabled is true and chainTime advances
  useEffect(() => {
    if (!keeperEnabled) return;
    const duePotsToRelease: { potId: string; cycleIndex: number }[] = [];
    const expiredPotsToFail: { potId: string; cycleIndex: number }[] = [];

    for (const pot of pots) {
      if (pot.potStatus !== "Active") continue;
      const cycleIdx = pot.settledCycles;
      const cycle = pot.cycles[cycleIdx];
      if (!cycle || cycle.status !== "Open") continue;
      const win = getCycleWindowState({
        dueDate: cycle.dueDate,
        grace: Number(pot.params.grace),
        cancelWindow: Number(pot.params.cancelWindow),
        refundAfter: Number(pot.params.refundAfter),
        fundedAt: cycle.fundedAt,
        nowChainTime: chainTime,
      });
      if (win.isDue && cycle.totalUsdcBase === pot.params.rentAmount && pot.landlordAddress) {
        duePotsToRelease.push({ potId: pot.id, cycleIndex: cycleIdx });
      } else if (win.isRefundReady && cycle.totalUsdcBase < pot.params.rentAmount) {
        expiredPotsToFail.push({ potId: pot.id, cycleIndex: cycleIdx });
      }
    }

    if (duePotsToRelease.length === 0 && expiredPotsToFail.length === 0) {
      return;
    }

    const timer = setTimeout(() => {
      for (const item of duePotsToRelease) {
        try {
          releasePotCycle(item.potId, item.cycleIndex, makeKeeperTxHash());
        } catch {
          // Ignore race if state already changed.
        }
      }
      for (const item of expiredPotsToFail) {
        try {
          markCycleFailed(item.potId, item.cycleIndex);
        } catch {
          // Ignore race if state already changed.
        }
      }
    }, 0);

    return () => clearTimeout(timer);
  }, [keeperEnabled, chainTime, pots, releasePotCycle, markCycleFailed]);

  const resetDemo = useCallback(() => {
    resetChainTime();
    const freshPots = createInitialMockPots();
    setPots(freshPots);
    setReceipts(createInitialMockReceipts(freshPots));
    setFaucetBalances({});
    setFaucetAvailableAt({});
    setKeeperEnabled(true);
  }, []);

  const value = useMemo<PotStoreContextValue>(
    () => ({
      pots,
      receipts,
      keeperEnabled,
      setKeeperEnabled,
      getPot,
      getReceipt,
      getFaucetState,
      claimFaucet,
      createPot,
      joinPotByCode,
      contributeToPot,
      withdrawFromPot,
      releasePotCycle,
      markCycleFailed,
      claimCycleRefund,
      depositToEscrow,
      proposeEscrowDeduction,
      claimEscrowFullRefund,
      disputeEscrow,
      finalizeEscrow,
      resolveEscrow,
      claimEscrowTimeoutRefund,
      claimEscrowRefund,
      resetDemo,
    }),
    [
      pots,
      receipts,
      keeperEnabled,
      getPot,
      getReceipt,
      getFaucetState,
      claimFaucet,
      createPot,
      joinPotByCode,
      contributeToPot,
      withdrawFromPot,
      releasePotCycle,
      markCycleFailed,
      claimCycleRefund,
      depositToEscrow,
      proposeEscrowDeduction,
      claimEscrowFullRefund,
      disputeEscrow,
      finalizeEscrow,
      resolveEscrow,
      claimEscrowTimeoutRefund,
      claimEscrowRefund,
      resetDemo,
    ]
  );

  return (
    <PotStoreContext.Provider value={value}>
      {children}
    </PotStoreContext.Provider>
  );
}

export function usePotStore(): PotStoreContextValue {
  const ctx = useContext(PotStoreContext);
  if (!ctx) {
    throw new Error("usePotStore must be used inside PotStoreProvider");
  }
  return ctx;
}
