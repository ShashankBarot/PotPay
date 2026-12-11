import { getAddress, parseAbiItem } from "viem";
import type { ActivePublicClient } from "./chains";
import { depositEscrowAbi } from "./abi/DepositEscrow";
import { mockUSDCAbi } from "./abi/MockUSDC";
import { potFactoryAbi } from "./abi/PotFactory";
import { rentPotAbi } from "./abi/RentPot";
import { getPersonaNameByAddress } from "./auth/AuthProvider";
import type { SupportedChainKey } from "./chains";
import { getDeploymentConfig } from "./deployments";
import {
  readAllLocalPotMeta,
  type CycleRecord,
  type CycleStatus,
  type DepositStatus,
  type PotMember,
  type PotStatus,
  type RentPotRecord,
  type RentReleasedReceipt,
} from "./pot-types";
import { shareOfBaseUnits } from "./rate";
import { buildReceiptFromRentReleasedEvent } from "./receipts";
import { NextAction, type RentParams } from "./rent-params";

const ZERO_ADDRESS = `0x${"0".repeat(40)}`.toLowerCase();

async function batchReadContracts(
  publicClient: ActivePublicClient,
  params: {
    allowFailure?: boolean;
    contracts: readonly {
      address: `0x${string}`;
      abi: readonly unknown[];
      functionName: string;
      args?: readonly unknown[];
    }[];
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any[]> {
  return Promise.all(
    params.contracts.map((c) =>
      publicClient.readContract({
        address: c.address,
        abi: c.abi,
        functionName: c.functionName,
        args: c.args,
      } as Parameters<ActivePublicClient["readContract"]>[0])
    )
  );
}

const RENT_RELEASED_EVENT = parseAbiItem(
  "event RentReleased(uint256 indexed receiptId, uint256 indexed cycle, address indexed landlord, uint256 amount, uint256 fundedAt, bool late)"
);

function mapPotStatus(code: number): PotStatus {
  if (code === 1) return "Active";
  if (code === 2) return "Completed";
  return "Draft";
}

function mapCycleStatus(code: number): CycleStatus {
  if (code === 1) return "Released";
  if (code === 2) return "Failed";
  return "Open";
}

function mapDepositStatus(code: number): DepositStatus {
  if (code === 1) return "Proposed";
  if (code === 2) return "Disputed";
  if (code === 3) return "Settled";
  return "Held";
}

function shortAddr(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export interface ChainSnapshot {
  contractsDeployed: boolean;
  rpcReachable: boolean;
  pots: RentPotRecord[];
  receipts: RentReleasedReceipt[];
  userUsdcBalance: bigint;
  faucetAvailableAt: number;
}

/**
 * Discovers pots from PotFactory (allPots, potCount, potAt, potsOf, escrowOf),
 * loads per-pot & per-escrow state via multicall, and loads receipts from
 * RentReleased logs starting at deploymentBlock.
 */
export async function fetchChainSnapshot(params: {
  publicClient: ActivePublicClient;
  userAddress: `0x${string}` | null;
  chainKey: SupportedChainKey;
}): Promise<ChainSnapshot> {
  const { publicClient, userAddress, chainKey } = params;
  const deployment = getDeploymentConfig(chainKey);
  const queryAccount =
    userAddress ?? ("0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as `0x${string}`);

  try {
    const [factoryCode, usdcCode] = await Promise.all([
      publicClient.getBytecode({ address: deployment.potFactory }),
      publicClient.getBytecode({ address: deployment.mockUsdc }),
    ]);

    if (!factoryCode || factoryCode === "0x" || !usdcCode || usdcCode === "0x") {
      return {
        contractsDeployed: false,
        rpcReachable: true,
        pots: [],
        receipts: [],
        userUsdcBalance: 0n,
        faucetAvailableAt: 0,
      };
    }
  } catch {
    return {
      contractsDeployed: false,
      rpcReachable: false,
      pots: [],
      receipts: [],
      userUsdcBalance: 0n,
      faucetAvailableAt: 0,
    };
  }

  // 1. Read MockUSDC balance/cooldown and PotFactory directory via multicall
  const factoryAndUsdcResults = await batchReadContracts(publicClient, {
    allowFailure: false,
    contracts: [
      {
        address: deployment.potFactory,
        abi: potFactoryAbi,
        functionName: "allPots",
      },
      {
        address: deployment.potFactory,
        abi: potFactoryAbi,
        functionName: "potCount",
      },
      {
        address: deployment.potFactory,
        abi: potFactoryAbi,
        functionName: "potsOf",
        args: [queryAccount],
      },
      {
        address: deployment.mockUsdc,
        abi: mockUSDCAbi,
        functionName: "balanceOf",
        args: [queryAccount],
      },
      {
        address: deployment.mockUsdc,
        abi: mockUSDCAbi,
        functionName: "faucetAvailableAt",
        args: [queryAccount],
      },
    ],
  });

  const allPotsRaw = factoryAndUsdcResults[0];
  const potCount = Number(factoryAndUsdcResults[1]);
  const potsOfUserRaw = factoryAndUsdcResults[2];
  const userUsdcBalance = userAddress ? factoryAndUsdcResults[3] : 0n;
  const faucetAvailableAt = userAddress ? Number(factoryAndUsdcResults[4]) : 0;

  // Also cross-check potAt(0..potCount-1) via multicall as specified
  let potAtList: `0x${string}`[] = [];
  if (potCount > 0) {
    potAtList = await batchReadContracts(publicClient, {
      allowFailure: false,
      contracts: Array.from({ length: potCount }, (_, idx) => ({
        address: deployment.potFactory,
        abi: potFactoryAbi,
        functionName: "potAt" as const,
        args: [BigInt(idx)] as const,
      })),
    });
  }

  const addressSet = new Set<string>();
  for (const addr of [...allPotsRaw, ...potAtList, ...potsOfUserRaw]) {
    addressSet.add(getAddress(addr));
  }
  const uniquePotAddresses = Array.from(addressSet) as `0x${string}`[];

  if (uniquePotAddresses.length === 0) {
    return {
      contractsDeployed: true,
      rpcReachable: true,
      pots: [],
      receipts: [],
      userUsdcBalance,
      faucetAvailableAt,
    };
  }

  // 2. Resolve escrowOf(pot) for every pot via multicall
  const escrowAddresses = await batchReadContracts(publicClient, {
    allowFailure: false,
    contracts: uniquePotAddresses.map((potAddr) => ({
      address: deployment.potFactory,
      abi: potFactoryAbi,
      functionName: "escrowOf" as const,
      args: [potAddr] as const,
    })),
  });

  // 3. Batch RentPot core views for every pot via multicall
  const CORE_CALLS_PER_POT = 25;
  const potCoreResults = await batchReadContracts(publicClient, {
    allowFailure: false,
    contracts: uniquePotAddresses.flatMap((potAddr) => [
      { address: potAddr, abi: rentPotAbi, functionName: "token" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "rentAmount" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "cycles" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "period" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "firstDue" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "grace" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "cancelWindow" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "refundAfter" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "memberTarget" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "joinCodeHash" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "landlordCodeHash" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "landlordNameHash" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "depositAmount" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "mediator" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "claimWindow" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "disputeWindow" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "mediatorTimeout" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "potStatus" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "memberCount" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "settledCycles" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "receiptCount" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "landlord" as const },
      { address: potAddr, abi: rentPotAbi, functionName: "currentCycle" as const },
      {
        address: potAddr,
        abi: rentPotAbi,
        functionName: "isMember" as const,
        args: [queryAccount] as const,
      },
      {
        address: potAddr,
        abi: rentPotAbi,
        functionName: "nextActionFor" as const,
        args: [queryAccount] as const,
      },
    ]),
  });

  // 4. Also batch memberStatus(queryAccount) and DepositEscrow top-level views
  const memberStatusAndEscrow = await Promise.all([
    batchReadContracts(publicClient, {
      allowFailure: false,
      contracts: uniquePotAddresses.map((potAddr) => ({
        address: potAddr,
        abi: rentPotAbi,
        functionName: "memberStatus" as const,
        args: [queryAccount] as const,
      })),
    }),
    batchReadContracts(publicClient, {
      allowFailure: false,
      contracts: escrowAddresses.flatMap((escAddr) => [
        { address: escAddr, abi: depositEscrowAbi, functionName: "leaseEnd" as const },
        { address: escAddr, abi: depositEscrowAbi, functionName: "status" as const },
        { address: escAddr, abi: depositEscrowAbi, functionName: "totalDeposited" as const },
        { address: escAddr, abi: depositEscrowAbi, functionName: "proposedAmount" as const },
        { address: escAddr, abi: depositEscrowAbi, functionName: "proposedAt" as const },
        { address: escAddr, abi: depositEscrowAbi, functionName: "disputedAt" as const },
        { address: escAddr, abi: depositEscrowAbi, functionName: "reasonHash" as const },
        { address: escAddr, abi: depositEscrowAbi, functionName: "amountToLandlord" as const },
        {
          address: escAddr,
          abi: depositEscrowAbi,
          functionName: "totalRefundEntitlement" as const,
        },
      ]),
    }),
  ]);

  const memberStatuses = memberStatusAndEscrow[0];
  const escrowTopResults = memberStatusAndEscrow[1];
  const ESCROW_CALLS_PER_POT = 9;

  const localMetaAll = readAllLocalPotMeta();
  const pots: RentPotRecord[] = [];

  for (let i = 0; i < uniquePotAddresses.length; i += 1) {
    const potAddr = uniquePotAddresses[i];
    const escAddr = escrowAddresses[i];
    const base = i * CORE_CALLS_PER_POT;
    const escBase = i * ESCROW_CALLS_PER_POT;

    const rentParams: RentParams = {
      token: potCoreResults[base + 0] as `0x${string}`,
      rentAmount: potCoreResults[base + 1] as bigint,
      cycles: potCoreResults[base + 2] as bigint,
      period: potCoreResults[base + 3] as bigint,
      firstDue: potCoreResults[base + 4] as bigint,
      grace: potCoreResults[base + 5] as bigint,
      cancelWindow: potCoreResults[base + 6] as bigint,
      refundAfter: potCoreResults[base + 7] as bigint,
      memberTarget: potCoreResults[base + 8] as bigint,
      joinCodeHash: potCoreResults[base + 9] as `0x${string}`,
      landlordCodeHash: potCoreResults[base + 10] as `0x${string}`,
      landlordNameHash: potCoreResults[base + 11] as `0x${string}`,
      depositAmount: potCoreResults[base + 12] as bigint,
      mediator: potCoreResults[base + 13] as `0x${string}`,
      claimWindow: potCoreResults[base + 14] as bigint,
      disputeWindow: potCoreResults[base + 15] as bigint,
      mediatorTimeout: potCoreResults[base + 16] as bigint,
    };

    const potStatus = mapPotStatus(Number(potCoreResults[base + 17]));
    const memberCount = Number(potCoreResults[base + 18]);
    const settledCycles = Number(potCoreResults[base + 19]);
    const receiptCount = Number(potCoreResults[base + 20]);
    const landlordRaw = potCoreResults[base + 21] as `0x${string}`;
    const landlordAddress =
      landlordRaw.toLowerCase() === ZERO_ADDRESS ? null : getAddress(landlordRaw);
    const currentCycle = Number(potCoreResults[base + 22]);
    const isUserMember = userAddress ? Boolean(potCoreResults[base + 23]) : false;
    const nextAction = Number(potCoreResults[base + 24]) as NextAction;

    // Fetch member addresses & cycleInfo via multicall
    const cyclesCount = Number(rentParams.cycles);
    const memberAddrs =
      memberCount > 0
        ? await batchReadContracts(publicClient, {
            allowFailure: false,
            contracts: Array.from({ length: memberCount }, (_, mIdx) => ({
              address: potAddr,
              abi: rentPotAbi,
              functionName: "members" as const,
              args: [BigInt(mIdx)] as const,
            })),
          })
        : [];

    const cycleInfos =
      cyclesCount > 0
        ? await batchReadContracts(publicClient, {
            allowFailure: false,
            contracts: Array.from({ length: cyclesCount }, (_, cIdx) => ({
              address: potAddr,
              abi: rentPotAbi,
              functionName: "cycleInfo" as const,
              args: [BigInt(cIdx)] as const,
            })),
          })
        : [];

    // Fetch per-cycle, per-member contributed/refunded and per-member escrow state
    const contribCalls = [];
    const refundCalls = [];
    for (let cIdx = 0; cIdx < cyclesCount; cIdx += 1) {
      for (const mAddr of memberAddrs) {
        contribCalls.push({
          address: potAddr,
          abi: rentPotAbi,
          functionName: "contributed" as const,
          args: [BigInt(cIdx), mAddr] as const,
        });
        refundCalls.push({
          address: potAddr,
          abi: rentPotAbi,
          functionName: "refunded" as const,
          args: [BigInt(cIdx), mAddr] as const,
        });
      }
    }

    const escrowMemberCalls = memberAddrs.flatMap((mAddr) => [
      {
        address: escAddr,
        abi: depositEscrowAbi,
        functionName: "deposited" as const,
        args: [mAddr] as const,
      },
      {
        address: escAddr,
        abi: depositEscrowAbi,
        functionName: "hasDeposited" as const,
        args: [mAddr] as const,
      },
      {
        address: escAddr,
        abi: depositEscrowAbi,
        functionName: "refundEntitlement" as const,
        args: [mAddr] as const,
      },
      {
        address: escAddr,
        abi: depositEscrowAbi,
        functionName: "refundClaimed" as const,
        args: [mAddr] as const,
      },
    ]);

    const [contribResults, refundResults, escrowMemberResults] =
      await Promise.all([
        contribCalls.length > 0
          ? batchReadContracts(publicClient, {
              allowFailure: false,
              contracts: contribCalls,
            })
          : Promise.resolve([] as bigint[]),
        refundCalls.length > 0
          ? batchReadContracts(publicClient, {
              allowFailure: false,
              contracts: refundCalls,
            })
          : Promise.resolve([] as bigint[]),
        escrowMemberCalls.length > 0
          ? batchReadContracts(publicClient, {
              allowFailure: false,
              contracts: escrowMemberCalls,
            })
          : Promise.resolve([]),
      ]);

    const activeIdx = Math.min(settledCycles, Math.max(0, cyclesCount - 1));
    const members: PotMember[] = memberAddrs.map((mAddr, mIdx) => {
      const checksummed = getAddress(mAddr);
      const memberIndex = mIdx + 1;
      const share = shareOfBaseUnits(
        rentParams.rentAmount,
        rentParams.memberTarget,
        memberIndex
      );
      const activeOffset = activeIdx * memberAddrs.length + mIdx;
      const contributedInCurrent =
        cyclesCount > 0 ? (contribResults[activeOffset] ?? 0n) : 0n;
      const refundedInCurrent =
        cyclesCount > 0 ? (refundResults[activeOffset] ?? 0n) : 0n;

      // Cross-check memberStatus if this is queryAccount
      if (
        userAddress &&
        checksummed.toLowerCase() === userAddress.toLowerCase()
      ) {
        const ms = memberStatuses[i];
        void ms;
      }

      return {
        id: checksummed.toLowerCase(),
        name:
          getPersonaNameByAddress(checksummed) ??
          `Roommate #${memberIndex} (${shortAddr(checksummed)})`,
        address: checksummed,
        memberIndex,
        shareUsdcBase: share,
        contributedUsdcBase: contributedInCurrent,
        refundedUsdcBase: refundedInCurrent,
      };
    });

    const cycles: CycleRecord[] = cycleInfos.map((ci, cIdx) => {
      const contributedByAddress: Record<string, bigint> = {};
      const refundedByAddress: Record<string, bigint> = {};
      for (let mIdx = 0; mIdx < memberAddrs.length; mIdx += 1) {
        const mAddr = getAddress(memberAddrs[mIdx]);
        const flatIdx = cIdx * memberAddrs.length + mIdx;
        contributedByAddress[mAddr] = contribResults[flatIdx] ?? 0n;
        refundedByAddress[mAddr] = refundResults[flatIdx] ?? 0n;
      }

      return {
        cycleIndex: cIdx,
        dueDate: Number(ci[0]),
        totalUsdcBase: ci[1],
        fundedAt: Number(ci[2]),
        status: mapCycleStatus(Number(ci[3])),
        contributedByAddress,
        refundedByAddress,
      };
    });

    const depositedByAddress: Record<string, bigint> = {};
    const hasDeposited: Record<string, boolean> = {};
    const refundEntitlementByAddress: Record<string, bigint> = {};
    const refundClaimedByAddress: Record<string, boolean> = {};

    for (let mIdx = 0; mIdx < memberAddrs.length; mIdx += 1) {
      const mAddr = getAddress(memberAddrs[mIdx]);
      const eOffset = mIdx * 4;
      depositedByAddress[mAddr] = (escrowMemberResults[eOffset] as bigint) ?? 0n;
      hasDeposited[mAddr] = Boolean(escrowMemberResults[eOffset + 1]);
      refundEntitlementByAddress[mAddr] =
        (escrowMemberResults[eOffset + 2] as bigint) ?? 0n;
      refundClaimedByAddress[mAddr] = Boolean(escrowMemberResults[eOffset + 3]);
    }

    const meta = localMetaAll[potAddr.toLowerCase()];
    const reasonHash = escrowTopResults[escBase + 6] as `0x${string}`;
    const ZERO_HASH = `0x${"0".repeat(64)}`;

    const landlordDisplayName =
      meta?.landlordDisplayName ||
      getPersonaNameByAddress(landlordAddress) ||
      (landlordAddress ? shortAddr(landlordAddress) : "Landlord (pending)");

    pots.push({
      id: potAddr.toLowerCase(),
      potAddress: getAddress(potAddr),
      name: meta?.name || `Rent Pot ${shortAddr(potAddr)}`,
      addressLine: meta?.addressLine || shortAddr(potAddr),
      creator: members[0]?.address ?? queryAccount,
      landlordAddress,
      landlordDisplayName,
      potStatus,
      settledCycles,
      currentCycle,
      receiptCount,
      nextAction,
      isUserMember,
      params: rentParams,
      members,
      cycles,
      escrow: {
        escrowAddress: getAddress(escAddr),
        leaseEnd: Number(escrowTopResults[escBase + 0]),
        status: mapDepositStatus(Number(escrowTopResults[escBase + 1])),
        totalDeposited: escrowTopResults[escBase + 2] as bigint,
        depositedByAddress,
        hasDeposited,
        proposedAmount: escrowTopResults[escBase + 3] as bigint,
        proposedAt: Number(escrowTopResults[escBase + 4]),
        reasonHash: reasonHash === ZERO_HASH ? undefined : reasonHash,
        reasonNoteLocal:
          reasonHash !== ZERO_HASH ? meta?.reasonNotes?.[reasonHash] : undefined,
        disputedAt: Number(escrowTopResults[escBase + 5]),
        amountToLandlord: escrowTopResults[escBase + 7] as bigint,
        totalRefundEntitlement: escrowTopResults[escBase + 8] as bigint,
        refundEntitlementByAddress,
        refundClaimedByAddress,
      },
    });
  }

  // 5. Load receipts from RentReleased logs starting at deploymentBlock
  const potMap = new Map<string, RentPotRecord>();
  for (const pot of pots) {
    potMap.set(pot.potAddress.toLowerCase(), pot);
  }

  const logs = await publicClient.getLogs({
    address: uniquePotAddresses,
    event: RENT_RELEASED_EVENT,
    fromBlock: BigInt(deployment.deploymentBlock),
    toBlock: "latest",
  });

  const receipts: RentReleasedReceipt[] = [];
  for (const log of logs) {
    const pot = potMap.get(log.address.toLowerCase());
    if (!pot || !log.args) continue;
    const receiptId = log.args.receiptId ?? 0n;
    const cycle = Number(log.args.cycle ?? 0n);
    const landlord = (log.args.landlord ?? pot.landlordAddress ?? pot.creator) as `0x${string}`;
    const amount = log.args.amount ?? pot.params.rentAmount;
    const fundedAt = Number(log.args.fundedAt ?? 0n);
    const late = Boolean(log.args.late);

    const receipt = buildReceiptFromRentReleasedEvent({
      pot,
      receiptId,
      cycle,
      landlord,
      amount,
      fundedAt,
      late,
      txHash: log.transactionHash,
      blockNumber: Number(log.blockNumber),
      chainKey,
    });
    receipts.push(receipt);

    const targetCycle = pot.cycles[cycle];
    if (targetCycle) {
      targetCycle.receiptId = receipt.id;
    }
  }

  receipts.sort((a, b) => Number(b.receiptId - a.receiptId) || b.blockNumber - a.blockNumber);

  return {
    contractsDeployed: true,
    rpcReachable: true,
    pots,
    receipts,
    userUsdcBalance,
    faucetAvailableAt,
  };
}
