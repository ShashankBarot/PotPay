import { getExplorerTxUrl, type SupportedChainKey } from "./chains";
import { getDeploymentConfig } from "./deployments";
import { INITIAL_CHAIN_TIME } from "./chainTime";
import {
  buildLandlordInvitePath,
  buildRoommateInvitePath,
  deterministicBytes32,
  hashInviteSecret,
  hashLandlordName,
} from "./invite";
import { shareOfBaseUnits, USDC_UNIT } from "./rate";
import type { RentParams } from "./rent-params";

export type PotStatus = "Draft" | "Active" | "Completed";
export type CycleStatus = "Open" | "Released" | "Failed";
export type DepositStatus = "Held" | "Proposed" | "Disputed" | "Settled";

export interface PotMember {
  id: string;
  name: string;
  email: string;
  address: `0x${string}`;
  memberIndex: number; // 1-based, creator is 1
  shareUsdcBase: bigint;
  contributedUsdcBase: bigint;
  refundedUsdcBase: bigint;
  paidAtTs?: number;
}

export interface CycleRecord {
  cycleIndex: number; // 0-based on-chain cycle index
  dueDate: number;
  totalUsdcBase: bigint;
  fundedAt: number; // 0 if not yet fully funded
  status: CycleStatus;
  contributedByAddress: Record<string, bigint>;
  refundedByAddress: Record<string, bigint>;
  receiptId?: string;
}

export interface DepositEscrowRecord {
  escrowAddress: `0x${string}`;
  leaseEnd: number;
  status: DepositStatus;
  totalDeposited: bigint;
  depositedByAddress: Record<string, bigint>;
  hasDeposited: Record<string, boolean>;
  proposedAmount: bigint;
  proposedAt: number;
  reasonHash?: `0x${string}`;
  reasonNoteLocal?: string;
  disputedAt: number;
  amountToLandlord: bigint;
  totalRefundEntitlement: bigint;
  refundEntitlementByAddress: Record<string, bigint>;
  refundClaimedByAddress: Record<string, boolean>;
}

export interface RentPotRecord {
  id: string;
  potAddress: `0x${string}`;
  name: string;
  addressLine: string;
  creator: `0x${string}`;
  landlordAddress: `0x${string}` | null;
  landlordDisplayName: string;
  landlordEmailVerified: boolean;
  potStatus: PotStatus;
  settledCycles: number;
  receiptCount: number;
  demoTimers: boolean;
  params: RentParams;
  joinSecret: `0x${string}`;
  landlordSecret: `0x${string}`;
  landlordSalt: `0x${string}`;
  members: PotMember[];
  cycles: CycleRecord[];
  escrow: DepositEscrowRecord;
}

/**
 * Modeled directly from RentPot.RentReleased(
 *   uint256 indexed receiptId,
 *   uint256 indexed cycle,
 *   address indexed landlord,
 *   uint256 amount,
 *   uint256 fundedAt,
 *   bool late
 * )
 */
export interface RentReleasedReceipt {
  id: string;
  receiptId: bigint;
  cycle: number;
  landlord: `0x${string}`;
  amount: bigint; // USDC base units
  fundedAt: number;
  late: boolean;
  // Chain & display context
  potId: string;
  potAddress: `0x${string}`;
  potName: string;
  totalCycles: number;
  dueDate: number;
  landlordDisplayName: string;
  landlordEmailVerified: boolean;
  payers: { name: string; address: `0x${string}`; shareUsdcBase: bigint }[];
  txHash: `0x${string}`;
  blockNumber: number;
  chainKey: SupportedChainKey;
  explorerUrl: string;
}

const ARJUN_ADDR = "0xA1048F29C01E4B9031A6D5E2B790C41288C2410A" as const;
const MEERA_ADDR = "0xC3091B82A4410E229B7144D0182E91C504A17B20" as const;
const KABIR_ADDR = "0xE7124A09F3301C827D44B1095E20F813C4091D88" as const;
const ISHA_ADDR = "0xB8213D44E9102F77C1B8A04511E67D9203F19A4C" as const;
const RAO_ADDR = "0xD4097C18A3229E0154B2C887E3104F6291A07D22" as const;
const KULKARNI_ADDR = "0xE1120A94F8120B7732C4091D88A15E402B71C930" as const;
const DEV_ADDR = "0xF4102C88B2190A4418E332C9910E4B8017D23E11" as const;
const ROHAN_ADDR = "0x8831E4029A1B7703C211D5904E8A12F039B7401C" as const;

export function createInitialMockPots(): RentPotRecord[] {
  const dep = getDeploymentConfig("anvil");
  const now = INITIAL_CHAIN_TIME;

  // Pot 1: Indiranagar 4BHK — Active, cycle 1 (index 1) Open with 3 of 4 paid, cancel window open
  const indJoinSecret = deterministicBytes32("potpay-ind-join-v1");
  const indLandlordSecret = deterministicBytes32("potpay-ind-landlord-v1");
  const indLandlordSalt = deterministicBytes32("potpay-ind-salt-v1");
  const indRent = 400n * USDC_UNIT; // ₹32,000
  const indDeposit = 800n * USDC_UNIT; // ₹64,000
  const indShare = shareOfBaseUnits(indRent, 4, 1); // 100 USDC = ₹8,000
  const indDepShare = shareOfBaseUnits(indDeposit, 4, 1); // 200 USDC = ₹16,000
  const indPeriod = 120n;
  const indFirstDue = BigInt(now - 60); // cycle 0 released, cycle 1 due at now + 60
  const indCycles = 6n;

  const indPot: RentPotRecord = {
    id: "indiranagar-4bhk",
    potAddress: "0x1111000000000000000000000000000000000101",
    name: "Indiranagar 4BHK",
    addressLine: "12th Main, HAL 2nd Stage, Bengaluru",
    creator: ARJUN_ADDR,
    landlordAddress: RAO_ADDR,
    landlordDisplayName: "Mr. Rao",
    landlordEmailVerified: true,
    potStatus: "Active",
    settledCycles: 1,
    receiptCount: 1,
    demoTimers: true,
    params: {
      token: dep.mockUsdc,
      rentAmount: indRent,
      cycles: indCycles,
      period: indPeriod,
      firstDue: indFirstDue,
      grace: 30n,
      cancelWindow: 30n,
      refundAfter: 60n,
      memberTarget: 4n,
      joinCodeHash: hashInviteSecret(indJoinSecret),
      landlordCodeHash: hashInviteSecret(indLandlordSecret),
      landlordNameHash: hashLandlordName("Mr. Rao", indLandlordSalt),
      depositAmount: indDeposit,
      mediator: dep.defaultMediator,
      claimWindow: 60n,
      disputeWindow: 60n,
      mediatorTimeout: 90n,
    },
    joinSecret: indJoinSecret,
    landlordSecret: indLandlordSecret,
    landlordSalt: indLandlordSalt,
    members: [
      {
        id: "arjun",
        name: "Arjun Nair",
        email: "arjun@potpay.example",
        address: ARJUN_ADDR,
        memberIndex: 1,
        shareUsdcBase: indShare,
        contributedUsdcBase: indShare,
        refundedUsdcBase: 0n,
        paidAtTs: now - 45,
      },
      {
        id: "meera",
        name: "Meera Krishnan",
        email: "meera@potpay.example",
        address: MEERA_ADDR,
        memberIndex: 2,
        shareUsdcBase: indShare,
        contributedUsdcBase: indShare,
        refundedUsdcBase: 0n,
        paidAtTs: now - 35,
      },
      {
        id: "kabir",
        name: "Kabir Sen",
        email: "kabir@potpay.example",
        address: KABIR_ADDR,
        memberIndex: 3,
        shareUsdcBase: indShare,
        contributedUsdcBase: indShare,
        refundedUsdcBase: 0n,
        paidAtTs: now - 20,
      },
      {
        id: "isha",
        name: "Isha Patel",
        email: "isha@potpay.example",
        address: ISHA_ADDR,
        memberIndex: 4,
        shareUsdcBase: indShare,
        contributedUsdcBase: 0n,
        refundedUsdcBase: 0n,
      },
    ],
    cycles: Array.from({ length: Number(indCycles) }, (_, idx): CycleRecord => {
      const dueDate = Number(indFirstDue) + idx * Number(indPeriod);
      if (idx === 0) {
        return {
          cycleIndex: 0,
          dueDate,
          totalUsdcBase: indRent,
          fundedAt: dueDate - 15,
          status: "Released",
          contributedByAddress: {
            [ARJUN_ADDR]: indShare,
            [MEERA_ADDR]: indShare,
            [KABIR_ADDR]: indShare,
            [ISHA_ADDR]: indShare,
          },
          refundedByAddress: {},
          receiptId: "rcp-indiranagar-4bhk-c1",
        };
      }
      if (idx === 1) {
        return {
          cycleIndex: 1,
          dueDate,
          totalUsdcBase: 300n * USDC_UNIT,
          fundedAt: 0,
          status: "Open",
          contributedByAddress: {
            [ARJUN_ADDR]: indShare,
            [MEERA_ADDR]: indShare,
            [KABIR_ADDR]: indShare,
          },
          refundedByAddress: {},
        };
      }
      return {
        cycleIndex: idx,
        dueDate,
        totalUsdcBase: 0n,
        fundedAt: 0,
        status: "Open",
        contributedByAddress: {},
        refundedByAddress: {},
      };
    }),
    escrow: {
      escrowAddress: "0x2222000000000000000000000000000000000101",
      leaseEnd: Number(indFirstDue + indCycles * indPeriod),
      status: "Held",
      totalDeposited: indDepShare * 3n,
      depositedByAddress: {
        [ARJUN_ADDR]: indDepShare,
        [MEERA_ADDR]: indDepShare,
        [KABIR_ADDR]: indDepShare,
      },
      hasDeposited: {
        [ARJUN_ADDR]: true,
        [MEERA_ADDR]: true,
        [KABIR_ADDR]: true,
      },
      proposedAmount: 0n,
      proposedAt: 0,
      disputedAt: 0,
      amountToLandlord: 0n,
      totalRefundEntitlement: 0n,
      refundEntitlementByAddress: {},
      refundClaimedByAddress: {},
    },
  };

  // Pot 2: Koramangala 2BHK — Completed, lease ended, DepositEscrow Proposed (deduction proposed by landlord)
  const korJoinSecret = deterministicBytes32("potpay-kor-join-v1");
  const korLandlordSecret = deterministicBytes32("potpay-kor-landlord-v1");
  const korLandlordSalt = deterministicBytes32("potpay-kor-salt-v1");
  const korRent = 225n * USDC_UNIT; // ₹18,000
  const korDeposit = 450n * USDC_UNIT; // ₹36,000
  const korShare = shareOfBaseUnits(korRent, 2, 1); // 112.5 USDC
  const korDepShare = shareOfBaseUnits(korDeposit, 2, 1); // 225 USDC
  const korPeriod = 2_592_000n;
  const korFirstDue = BigInt(now - 2_592_000 * 2 - 120);

  const korPot: RentPotRecord = {
    id: "koramangala-2bhk",
    potAddress: "0x1111000000000000000000000000000000000202",
    name: "Koramangala 2BHK",
    addressLine: "4th Block, Koramangala, Bengaluru",
    creator: ARJUN_ADDR,
    landlordAddress: KULKARNI_ADDR,
    landlordDisplayName: "Mrs. Kulkarni",
    landlordEmailVerified: true,
    potStatus: "Completed",
    settledCycles: 2,
    receiptCount: 2,
    demoTimers: false,
    params: {
      token: dep.mockUsdc,
      rentAmount: korRent,
      cycles: 2n,
      period: korPeriod,
      firstDue: korFirstDue,
      grace: 86_400n,
      cancelWindow: 259_200n,
      refundAfter: 604_800n,
      memberTarget: 2n,
      joinCodeHash: hashInviteSecret(korJoinSecret),
      landlordCodeHash: hashInviteSecret(korLandlordSecret),
      landlordNameHash: hashLandlordName("Mrs. Kulkarni", korLandlordSalt),
      depositAmount: korDeposit,
      mediator: dep.defaultMediator,
      claimWindow: 604_800n,
      disputeWindow: 259_200n,
      mediatorTimeout: 604_800n,
    },
    joinSecret: korJoinSecret,
    landlordSecret: korLandlordSecret,
    landlordSalt: korLandlordSalt,
    members: [
      {
        id: "arjun",
        name: "Arjun Nair",
        email: "arjun@potpay.example",
        address: ARJUN_ADDR,
        memberIndex: 1,
        shareUsdcBase: korShare,
        contributedUsdcBase: korShare,
        refundedUsdcBase: 0n,
        paidAtTs: now - 1000,
      },
      {
        id: "dev",
        name: "Dev Menon",
        email: "dev@potpay.example",
        address: DEV_ADDR,
        memberIndex: 2,
        shareUsdcBase: korShare,
        contributedUsdcBase: korShare,
        refundedUsdcBase: 0n,
        paidAtTs: now - 900,
      },
    ],
    cycles: [0, 1].map((idx): CycleRecord => {
      const dueDate = Number(korFirstDue) + idx * Number(korPeriod);
      return {
        cycleIndex: idx,
        dueDate,
        totalUsdcBase: korRent,
        fundedAt: dueDate - 3600,
        status: "Released",
        contributedByAddress: {
          [ARJUN_ADDR]: korShare,
          [DEV_ADDR]: korShare,
        },
        refundedByAddress: {},
        receiptId: `rcp-koramangala-2bhk-c${idx + 1}`,
      };
    }),
    escrow: {
      escrowAddress: "0x2222000000000000000000000000000000000202",
      leaseEnd: Number(korFirstDue + 2n * korPeriod),
      status: "Proposed",
      totalDeposited: korDeposit,
      depositedByAddress: {
        [ARJUN_ADDR]: korDepShare,
        [DEV_ADDR]: korDepShare,
      },
      hasDeposited: {
        [ARJUN_ADDR]: true,
        [DEV_ADDR]: true,
      },
      proposedAmount: 50n * USDC_UNIT, // ₹4,000 repainting deduction
      proposedAt: now - 60,
      reasonHash: deterministicBytes32("repainting-living-room-wall"),
      reasonNoteLocal: "Living room wall repainting after move-out inspection",
      disputedAt: 0,
      amountToLandlord: 0n,
      totalRefundEntitlement: 0n,
      refundEntitlementByAddress: {},
      refundClaimedByAddress: {},
    },
  };

  // Pot 3: HSR Sector 2 Loft — Active, funded strictly after grace (lateFlag = true), due & ready to release!
  const hsrJoinSecret = deterministicBytes32("potpay-hsr-join-v1");
  const hsrLandlordSecret = deterministicBytes32("potpay-hsr-landlord-v1");
  const hsrLandlordSalt = deterministicBytes32("potpay-hsr-salt-v1");
  const hsrRent = 250n * USDC_UNIT; // ₹20,000 across 3 roommates -> indivisible in USDC base units!
  const hsrDeposit = 500n * USDC_UNIT;
  const hsrPeriod = 120n;
  const hsrFirstDue = BigInt(now - 45); // due 45s ago, grace 30s ended 15s ago!

  const hsrPot: RentPotRecord = {
    id: "hsr-sector-2-loft",
    potAddress: "0x1111000000000000000000000000000000000303",
    name: "HSR Sector 2 Loft",
    addressLine: "27th Main Road, HSR Layout, Bengaluru",
    creator: ARJUN_ADDR,
    landlordAddress: RAO_ADDR,
    landlordDisplayName: "Mr. Rao",
    landlordEmailVerified: true,
    potStatus: "Active",
    settledCycles: 0,
    receiptCount: 0,
    demoTimers: true,
    params: {
      token: dep.mockUsdc,
      rentAmount: hsrRent,
      cycles: 3n,
      period: hsrPeriod,
      firstDue: hsrFirstDue,
      grace: 30n,
      cancelWindow: 30n,
      refundAfter: 60n,
      memberTarget: 3n,
      joinCodeHash: hashInviteSecret(hsrJoinSecret),
      landlordCodeHash: hashInviteSecret(hsrLandlordSecret),
      landlordNameHash: hashLandlordName("Mr. Rao", hsrLandlordSalt),
      depositAmount: hsrDeposit,
      mediator: dep.defaultMediator,
      claimWindow: 60n,
      disputeWindow: 60n,
      mediatorTimeout: 90n,
    },
    joinSecret: hsrJoinSecret,
    landlordSecret: hsrLandlordSecret,
    landlordSalt: hsrLandlordSalt,
    members: [
      {
        id: "arjun",
        name: "Arjun Nair",
        email: "arjun@potpay.example",
        address: ARJUN_ADDR,
        memberIndex: 1,
        shareUsdcBase: shareOfBaseUnits(hsrRent, 3, 1),
        contributedUsdcBase: shareOfBaseUnits(hsrRent, 3, 1),
        refundedUsdcBase: 0n,
        paidAtTs: now - 55,
      },
      {
        id: "isha",
        name: "Isha Patel",
        email: "isha@potpay.example",
        address: ISHA_ADDR,
        memberIndex: 2,
        shareUsdcBase: shareOfBaseUnits(hsrRent, 3, 2),
        contributedUsdcBase: shareOfBaseUnits(hsrRent, 3, 2),
        refundedUsdcBase: 0n,
        paidAtTs: now - 50,
      },
      {
        id: "rohan",
        name: "Rohan Verma",
        email: "rohan@potpay.example",
        address: ROHAN_ADDR,
        memberIndex: 3,
        shareUsdcBase: shareOfBaseUnits(hsrRent, 3, 3),
        contributedUsdcBase: shareOfBaseUnits(hsrRent, 3, 3),
        refundedUsdcBase: 0n,
        paidAtTs: now - 5, // funded AFTER dueDate + 30s grace!
      },
    ],
    cycles: [0, 1, 2].map((idx): CycleRecord => {
      const dueDate = Number(hsrFirstDue) + idx * Number(hsrPeriod);
      if (idx === 0) {
        return {
          cycleIndex: 0,
          dueDate,
          totalUsdcBase: hsrRent,
          fundedAt: now - 5, // strictly > dueDate + 30
          status: "Open",
          contributedByAddress: {
            [ARJUN_ADDR]: shareOfBaseUnits(hsrRent, 3, 1),
            [ISHA_ADDR]: shareOfBaseUnits(hsrRent, 3, 2),
            [ROHAN_ADDR]: shareOfBaseUnits(hsrRent, 3, 3),
          },
          refundedByAddress: {},
        };
      }
      return {
        cycleIndex: idx,
        dueDate,
        totalUsdcBase: 0n,
        fundedAt: 0,
        status: "Open",
        contributedByAddress: {},
        refundedByAddress: {},
      };
    }),
    escrow: {
      escrowAddress: "0x2222000000000000000000000000000000000303",
      leaseEnd: Number(hsrFirstDue + 3n * hsrPeriod),
      status: "Held",
      totalDeposited: hsrDeposit,
      depositedByAddress: {
        [ARJUN_ADDR]: shareOfBaseUnits(hsrDeposit, 3, 1),
        [ISHA_ADDR]: shareOfBaseUnits(hsrDeposit, 3, 2),
        [ROHAN_ADDR]: shareOfBaseUnits(hsrDeposit, 3, 3),
      },
      hasDeposited: {
        [ARJUN_ADDR]: true,
        [ISHA_ADDR]: true,
        [ROHAN_ADDR]: true,
      },
      proposedAmount: 0n,
      proposedAt: 0,
      disputedAt: 0,
      amountToLandlord: 0n,
      totalRefundEntitlement: 0n,
      refundEntitlementByAddress: {},
      refundClaimedByAddress: {},
    },
  };

  return [indPot, korPot, hsrPot];
}

export function createInitialMockReceipts(
  pots: RentPotRecord[]
): RentReleasedReceipt[] {
  const dep = getDeploymentConfig("anvil");
  const receipts: RentReleasedReceipt[] = [];

  for (const pot of pots) {
    for (const cycle of pot.cycles) {
      if (cycle.status === "Released" && cycle.receiptId && pot.landlordAddress) {
        const txHash = deterministicBytes32(`tx-${cycle.receiptId}`);
        receipts.push({
          id: cycle.receiptId,
          receiptId: BigInt(cycle.cycleIndex + 1),
          cycle: cycle.cycleIndex,
          landlord: pot.landlordAddress,
          amount: pot.params.rentAmount,
          fundedAt: cycle.fundedAt,
          late: cycle.fundedAt > cycle.dueDate + Number(pot.params.grace),
          potId: pot.id,
          potAddress: pot.potAddress,
          potName: pot.name,
          totalCycles: Number(pot.params.cycles),
          dueDate: cycle.dueDate,
          landlordDisplayName: pot.landlordDisplayName,
          landlordEmailVerified: pot.landlordEmailVerified,
          payers: pot.members.map((m) => ({
            name: m.name,
            address: m.address,
            shareUsdcBase: m.shareUsdcBase,
          })),
          txHash,
          blockNumber: dep.deploymentBlock + cycle.cycleIndex + 4,
          chainKey: "anvil",
          explorerUrl: getExplorerTxUrl(txHash, "anvil"),
        });
      }
    }
  }

  return receipts;
}

export function getSampleInviteUrls(pot: RentPotRecord) {
  return {
    roommatePath: buildRoommateInvitePath(pot.id, pot.joinSecret),
    landlordPath: buildLandlordInvitePath({
      potId: pot.id,
      landlordSecret: pot.landlordSecret,
      landlordName: pot.landlordDisplayName,
      landlordSalt: pot.landlordSalt,
    }),
  };
}
