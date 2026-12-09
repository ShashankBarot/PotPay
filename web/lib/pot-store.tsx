"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import {
  INITIAL_MOCK_POTS,
  INITIAL_MOCK_RECEIPTS,
  type PotMember,
  type PotReceipt,
  type RentPotMock,
} from "./mock-data";
import type { AuthUser } from "./auth/types";
import { mapContractError } from "./errors";
import { splitRentInr } from "./rate";
import { buildReceiptFromPot } from "./receipts";

export interface CreatePotInput {
  name: string;
  addressLine: string;
  rentInr: number;
  depositInr: number;
  dueDateLabel: string;
  totalCycles: number;
  memberTarget: number;
  landlordName: string;
  demoTimers: boolean;
  creator: AuthUser;
}

interface PotStoreContextValue {
  pots: RentPotMock[];
  receipts: PotReceipt[];
  getPot: (id: string) => RentPotMock | undefined;
  getReceipt: (id: string) => PotReceipt | undefined;
  createPot: (input: CreatePotInput) => RentPotMock;
  joinPotByCode: (
    code: string,
    role: "roommate" | "landlord",
    user: AuthUser
  ) => { pot: RentPotMock; alreadyJoined: boolean };
  contributeToPot: (
    potId: string,
    user: AuthUser,
    amountInr: number
  ) => RentPotMock;
  withdrawFromPot: (potId: string, user: AuthUser) => RentPotMock;
  releasePotCycle: (
    potId: string,
    txRef: string,
    explorerUrl: string,
    chainName: string
  ) => { pot: RentPotMock; receipt: PotReceipt };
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

function makeInviteCode(prefix: string): string {
  const num = Math.floor(100 + Math.random() * 900);
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const c1 = chars[Math.floor(Math.random() * chars.length)];
  const c2 = chars[Math.floor(Math.random() * chars.length)];
  return `${prefix}-${c1}${c2}-${num}`;
}

export function PotStoreProvider({ children }: { children: React.ReactNode }) {
  const [pots, setPots] = useState<RentPotMock[]>(INITIAL_MOCK_POTS);
  const [receipts, setReceipts] = useState<PotReceipt[]>(INITIAL_MOCK_RECEIPTS);

  const getPot = useCallback(
    (id: string) => pots.find((pot) => pot.id === id),
    [pots]
  );

  const getReceipt = useCallback(
    (id: string) => receipts.find((receipt) => receipt.id === id),
    [receipts]
  );

  const createPot = useCallback((input: CreatePotInput): RentPotMock => {
    const { baseShareInr, creatorShareInr } = splitRentInr(
      input.rentInr,
      input.memberTarget
    );

    const creatorMember: PotMember = {
      id: input.creator.id,
      name: input.creator.name,
      email: input.creator.email,
      shareInr: creatorShareInr,
      contributedInr: 0,
      status: "Pending",
      isCreator: true,
    };

    const newPot: RentPotMock = {
      id: makeSlug(input.name),
      name: input.name.trim(),
      addressLine: input.addressLine.trim() || "Bengaluru",
      status: "Draft",
      cycleNumber: 1,
      totalCycles: input.totalCycles,
      cycleStatus: "Open",
      rentInr: input.rentInr,
      depositInr: input.depositInr,
      dueDateLabel: input.dueDateLabel,
      countdownLabel: input.demoTimers
        ? "Next release in 02:00"
        : "Due in 28 days",
      cancelWindowLabel: input.demoTimers
        ? "Cancel open for 30s"
        : "Cancel open until 3 days before due",
      cancelOpen: true,
      graceLabel: input.demoTimers ? "30s grace (Demo timers)" : "24h grace",
      lateFlag: false,
      demoTimers: input.demoTimers,
      landlordName: input.landlordName.trim(),
      landlordClaimed: false,
      landlordEmailVerified: false,
      memberTarget: input.memberTarget,
      members: [creatorMember],
      roommateInviteCode: makeInviteCode("RM"),
      landlordInviteCode: makeInviteCode("LL"),
    };

    setPots((prev) => [newPot, ...prev]);
    void baseShareInr;
    return newPot;
  }, []);

  const joinPotByCode = useCallback(
    (code: string, role: "roommate" | "landlord", user: AuthUser) => {
      const normalized = code.trim().toUpperCase();
      const targetPot = pots.find((pot) =>
        role === "landlord"
          ? pot.landlordInviteCode.toUpperCase() === normalized
          : pot.roommateInviteCode.toUpperCase() === normalized
      );

      if (!targetPot) {
        throw new Error(mapContractError("BadInviteCode"));
      }

      if (role === "landlord") {
        const isAlreadyMember = targetPot.members.some(
          (m) => m.email.toLowerCase() === user.email.toLowerCase()
        );
        if (isAlreadyMember) {
          throw new Error(mapContractError("SameAsMember"));
        }
        if (targetPot.landlordClaimed) {
          throw new Error(mapContractError("LandlordAlreadyClaimed"));
        }

        const updated: RentPotMock = {
          ...targetPot,
          landlordName: user.name || targetPot.landlordName,
          landlordClaimed: true,
          landlordEmailVerified: true,
          status:
            targetPot.members.length >= targetPot.memberTarget
              ? "Active"
              : targetPot.status,
        };
        setPots((prev) =>
          prev.map((pot) => (pot.id === updated.id ? updated : pot))
        );
        return { pot: updated, alreadyJoined: false };
      }

      const existing = targetPot.members.find(
        (m) => m.email.toLowerCase() === user.email.toLowerCase()
      );
      if (existing) {
        return { pot: targetPot, alreadyJoined: true };
      }

      if (targetPot.members.length >= targetPot.memberTarget) {
        throw new Error("All roommate slots in this pot are already filled.");
      }

      const { baseShareInr } = splitRentInr(
        targetPot.rentInr,
        targetPot.memberTarget
      );
      const nextMembers: PotMember[] = [
        ...targetPot.members,
        {
          id: user.id,
          name: user.name,
          email: user.email,
          shareInr: baseShareInr,
          contributedInr: 0,
          status: "Pending",
        },
      ];

      const updated: RentPotMock = {
        ...targetPot,
        members: nextMembers,
        status:
          nextMembers.length >= targetPot.memberTarget &&
          targetPot.landlordClaimed
            ? "Active"
            : targetPot.status,
      };

      setPots((prev) =>
        prev.map((pot) => (pot.id === updated.id ? updated : pot))
      );
      return { pot: updated, alreadyJoined: false };
    },
    [pots]
  );

  const contributeToPot = useCallback(
    (potId: string, user: AuthUser, amountInr: number): RentPotMock => {
      const target = pots.find((pot) => pot.id === potId);
      if (!target) {
        throw new Error("Pot not found.");
      }

      const memberIndex = target.members.findIndex(
        (m) =>
          m.email.toLowerCase() === user.email.toLowerCase() ||
          m.id === user.id
      );

      const workingMembers = [...target.members];
      if (memberIndex === -1) {
        const fallbackIndex = workingMembers.findIndex(
          (m) => m.contributedInr < m.shareInr
        );
        if (fallbackIndex === -1) {
          throw new Error("You do not have an unpaid share in this cycle.");
        }
        const slot = workingMembers[fallbackIndex];
        const remaining = slot.shareInr - slot.contributedInr;
        if (amountInr <= 0 || amountInr > remaining) {
          throw new Error(
            mapContractError("ShareExceeded", { shareInr: remaining })
          );
        }
        const nextContributed = slot.contributedInr + amountInr;
        workingMembers[fallbackIndex] = {
          ...slot,
          contributedInr: nextContributed,
          status: nextContributed >= slot.shareInr ? "Paid" : "Partial",
          paidAtLabel: "09 Dec, Just now",
        };
      } else {
        const slot = workingMembers[memberIndex];
        const remaining = slot.shareInr - slot.contributedInr;
        if (amountInr <= 0 || amountInr > remaining) {
          throw new Error(
            mapContractError("ShareExceeded", { shareInr: remaining })
          );
        }
        const nextContributed = slot.contributedInr + amountInr;
        workingMembers[memberIndex] = {
          ...slot,
          contributedInr: nextContributed,
          status: nextContributed >= slot.shareInr ? "Paid" : "Partial",
          paidAtLabel: "09 Dec, Just now",
        };
      }

      const totalFunded = workingMembers.reduce(
        (acc, m) => acc + m.contributedInr,
        0
      );
      const isFullyFunded = totalFunded >= target.rentInr;

      const updated: RentPotMock = {
        ...target,
        members: workingMembers,
        cycleStatus: isFullyFunded ? "Funded" : "Open",
        countdownLabel: isFullyFunded
          ? "Funded · Ready for release"
          : target.countdownLabel,
      };

      setPots((prev) =>
        prev.map((pot) => (pot.id === updated.id ? updated : pot))
      );
      return updated;
    },
    [pots]
  );

  const withdrawFromPot = useCallback(
    (potId: string, user: AuthUser): RentPotMock => {
      const target = pots.find((pot) => pot.id === potId);
      if (!target) {
        throw new Error("Pot not found.");
      }
      if (!target.cancelOpen) {
        throw new Error(
          mapContractError("CancelWindowClosed", {
            cancelDeadlineText: target.dueDateLabel,
          })
        );
      }

      const nextMembers = target.members.map((member) => {
        if (
          member.email.toLowerCase() === user.email.toLowerCase() ||
          member.id === user.id
        ) {
          return {
            ...member,
            contributedInr: 0,
            status: "Withdrawn" as const,
            paidAtLabel: undefined,
          };
        }
        return member;
      });

      const updated: RentPotMock = {
        ...target,
        members: nextMembers,
        cycleStatus: "Open",
      };

      setPots((prev) =>
        prev.map((pot) => (pot.id === updated.id ? updated : pot))
      );
      return updated;
    },
    [pots]
  );

  const releasePotCycle = useCallback(
    (potId: string, txRef: string, explorerUrl: string, chainName: string) => {
      const target = pots.find((pot) => pot.id === potId);
      if (!target) {
        throw new Error("Pot not found.");
      }
      const totalFunded = target.members.reduce(
        (acc, m) => acc + m.contributedInr,
        0
      );
      if (totalFunded < target.rentInr) {
        throw new Error(mapContractError("CycleNotFunded"));
      }

      const receipt = buildReceiptFromPot(target, txRef, explorerUrl, chainName);
      const updated: RentPotMock = {
        ...target,
        cycleStatus: "Released",
        cancelOpen: false,
        cancelWindowLabel: "Cycle settled",
        countdownLabel: target.lateFlag
          ? "Released (after grace)"
          : "Released on time",
        latestReceiptId: receipt.id,
      };

      setPots((prev) =>
        prev.map((pot) => (pot.id === updated.id ? updated : pot))
      );
      setReceipts((prev) => [receipt, ...prev]);
      return { pot: updated, receipt };
    },
    [pots]
  );

  const value = useMemo<PotStoreContextValue>(
    () => ({
      pots,
      receipts,
      getPot,
      getReceipt,
      createPot,
      joinPotByCode,
      contributeToPot,
      withdrawFromPot,
      releasePotCycle,
    }),
    [
      pots,
      receipts,
      getPot,
      getReceipt,
      createPot,
      joinPotByCode,
      contributeToPot,
      withdrawFromPot,
      releasePotCycle,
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
