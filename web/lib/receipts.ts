import { getExplorerTxUrl, type SupportedChainKey } from "./chains";
import { getDeploymentConfig } from "./deployments";
import type { RentPotRecord, RentReleasedReceipt } from "./mock-data";

export function getReceiptById(
  receipts: RentReleasedReceipt[],
  id: string
): RentReleasedReceipt | undefined {
  return receipts.find((receipt) => receipt.id === id);
}

/**
 * Models a receipt directly from RentPot's emitted RentReleased event:
 * RentReleased(uint256 indexed receiptId, uint256 indexed cycle, address indexed landlord, uint256 amount, uint256 fundedAt, bool late)
 */
export function buildReceiptFromRentReleasedEvent(params: {
  pot: RentPotRecord;
  receiptId: bigint;
  cycle: number;
  landlord: `0x${string}`;
  amount: bigint;
  fundedAt: number;
  late: boolean;
  txHash: `0x${string}`;
  blockNumber?: number;
  chainKey: SupportedChainKey;
}): RentReleasedReceipt {
  const deployment = getDeploymentConfig(params.chainKey);
  const dueDate =
    Number(params.pot.params.firstDue) +
    params.cycle * Number(params.pot.params.period);

  return {
    id: `rcp-${params.pot.id}-c${params.cycle + 1}`,
    receiptId: params.receiptId,
    cycle: params.cycle,
    landlord: params.landlord,
    amount: params.amount,
    fundedAt: params.fundedAt,
    late: params.late,
    potId: params.pot.id,
    potAddress: params.pot.potAddress,
    potName: params.pot.name,
    totalCycles: Number(params.pot.params.cycles),
    dueDate,
    landlordDisplayName: params.pot.landlordDisplayName,
    landlordEmailVerified: params.pot.landlordEmailVerified,
    payers: params.pot.members.map((member) => ({
      name: member.name,
      address: member.address,
      shareUsdcBase: member.shareUsdcBase,
    })),
    txHash: params.txHash,
    blockNumber: params.blockNumber ?? deployment.deploymentBlock + 10,
    chainKey: params.chainKey,
    explorerUrl: getExplorerTxUrl(params.txHash, params.chainKey),
  };
}
