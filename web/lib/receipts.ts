import {
  INITIAL_MOCK_RECEIPTS,
  type PotReceipt,
  type RentPotMock,
} from "./mock-data";
import { inrToUsdc } from "./rate";

export function getReceiptById(
  receipts: PotReceipt[],
  id: string
): PotReceipt | undefined {
  return receipts.find((receipt) => receipt.id === id);
}

export function buildReceiptFromPot(
  pot: RentPotMock,
  txRef: string,
  explorerUrl: string,
  chainName: string
): PotReceipt {
  const count = INITIAL_MOCK_RECEIPTS.length + pot.cycleNumber + 10;
  return {
    id: `rcp-${pot.id}-c${pot.cycleNumber}`,
    receiptNumber: `RCP-2026-${String(count).padStart(3, "0")}`,
    potId: pot.id,
    potName: pot.name,
    cycleNumber: pot.cycleNumber,
    totalCycles: pot.totalCycles,
    amountInr: pot.rentInr,
    amountUsdc: inrToUsdc(pot.rentInr),
    networkFeeInr: 0,
    landlordName: pot.landlordName,
    landlordEmailVerified: pot.landlordEmailVerified,
    landlordAddress: "0xD4097C18A3229E0154B2C887E3104F6291A07D22",
    payers: pot.members.map((member) => ({
      name: member.name,
      shareInr: member.shareInr,
    })),
    releasedAtLabel: "09 Dec 2026, Just now",
    dueDateLabel: pot.dueDateLabel,
    late: pot.lateFlag,
    txRef,
    chainName,
    explorerUrl,
  };
}
