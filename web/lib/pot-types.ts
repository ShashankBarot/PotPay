import type { SupportedChainKey } from "./chains";
import type { NextAction, RentParams } from "./rent-params";

export type PotStatus = "Draft" | "Active" | "Completed";
export type CycleStatus = "Open" | "Released" | "Failed";
export type DepositStatus = "Held" | "Proposed" | "Disputed" | "Settled";

export interface PotMember {
  id: string;
  name: string;
  address: `0x${string}`;
  memberIndex: number; // 1-based, creator is 1
  shareUsdcBase: bigint;
  contributedUsdcBase: bigint;
  refundedUsdcBase: bigint;
}

export interface CycleRecord {
  cycleIndex: number;
  dueDate: number;
  totalUsdcBase: bigint;
  fundedAt: number;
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
  id: string; // lowercased potAddress
  potAddress: `0x${string}`;
  name: string;
  addressLine: string;
  creator: `0x${string}`;
  landlordAddress: `0x${string}` | null;
  landlordDisplayName: string;
  potStatus: PotStatus;
  settledCycles: number;
  currentCycle: number;
  receiptCount: number;
  nextAction: NextAction;
  isUserMember: boolean;
  params: RentParams;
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
  amount: bigint;
  fundedAt: number;
  late: boolean;
  potId: string;
  potAddress: `0x${string}`;
  potName: string;
  totalCycles: number;
  dueDate: number;
  landlordDisplayName: string;
  payers: { name: string; address: `0x${string}`; shareUsdcBase: bigint }[];
  txHash: `0x${string}`;
  blockNumber: number;
  chainKey: SupportedChainKey;
  explorerUrl: string;
}

export interface LocalPotMetadata {
  name?: string;
  addressLine?: string;
  landlordDisplayName?: string;
  reasonNotes?: Record<string, string>;
}

const META_STORAGE_KEY = "potpay.offchain.meta.v1";

export function readAllLocalPotMeta(): Record<string, LocalPotMetadata> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(META_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, LocalPotMetadata>) : {};
  } catch {
    return {};
  }
}

export function saveLocalPotMeta(
  potAddress: `0x${string}`,
  patch: Partial<LocalPotMetadata>
) {
  if (typeof window === "undefined") return;
  try {
    const all = readAllLocalPotMeta();
    const key = potAddress.toLowerCase();
    const prev = all[key] ?? {};
    all[key] = {
      ...prev,
      ...patch,
      reasonNotes: {
        ...(prev.reasonNotes ?? {}),
        ...(patch.reasonNotes ?? {}),
      },
    };
    window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage write errors
  }
}
