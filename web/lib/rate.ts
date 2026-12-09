/**
 * Demo placeholder exchange rate and USDC 6-decimal integer money math.
 * All split and settlement math operates in USDC base units (1 USDC = 1_000_000n)
 * using integer division with any remainder assigned to creator (member #1),
 * matching RentPot.shareOf and DepositEscrow._settleDeduction.
 * Rupees are computed for display only.
 */
const parsedRate = Number(process.env.NEXT_PUBLIC_DEMO_RATE_INR_PER_USDC);

export const INR_PER_USDC =
  Number.isFinite(parsedRate) && parsedRate > 0 ? Math.round(parsedRate) : 80;

export const INR_PER_USDC_BIGINT = BigInt(INR_PER_USDC);
export const USDC_DECIMALS = 6;
export const USDC_UNIT = 1_000_000n;
export const NETWORK_FEE_INR = 0;
export const NETWORK_FEE_TEXT = "Network fee ₹0";

/**
 * Canonical RentPot.shareOf(account, total):
 * base = total / memberTarget; member #1 (creator) receives base + (total % memberTarget).
 */
export function shareOfBaseUnits(
  totalUsdcBase: bigint,
  memberTarget: number | bigint,
  memberIndex: number | bigint
): bigint {
  const target = BigInt(memberTarget);
  if (target <= 0n) {
    throw new Error("memberTarget must be at least 1");
  }
  const index = BigInt(memberIndex);
  if (index < 1n || index > target) {
    throw new Error("memberIndex out of range");
  }
  const base = totalUsdcBase / target;
  return index === 1n ? base + (totalUsdcBase % target) : base;
}

export function splitSharesBaseUnits(
  totalUsdcBase: bigint,
  memberTarget: number
): {
  baseShare: bigint;
  creatorShare: bigint;
  remainder: bigint;
  shares: bigint[];
} {
  if (memberTarget < 1) {
    throw new Error("memberTarget must be at least 1");
  }
  const target = BigInt(memberTarget);
  const baseShare = totalUsdcBase / target;
  const remainder = totalUsdcBase % target;
  const creatorShare = baseShare + remainder;
  const shares = Array.from({ length: memberTarget }, (_, idx) =>
    idx === 0 ? creatorShare : baseShare
  );
  return { baseShare, creatorShare, remainder, shares };
}

/**
 * Matches DepositEscrow._settleDeduction proportional floor + creator remainder.
 */
export function splitDepositSettlementBaseUnits(
  totalDeposited: bigint,
  amountToLandlord: bigint,
  depositedByMember: bigint[]
): bigint[] {
  const count = depositedByMember.length;
  if (count === 0) return [];
  const boundedLandlord =
    amountToLandlord > totalDeposited ? totalDeposited : amountToLandlord;
  const refundTotal = totalDeposited - boundedLandlord;

  const entitlements = new Array<bigint>(count).fill(0n);
  let assigned = 0n;
  for (let i = 1; i < count; i += 1) {
    const entitlement =
      totalDeposited > 0n
        ? (refundTotal * depositedByMember[i]) / totalDeposited
        : 0n;
    entitlements[i] = entitlement;
    assigned += entitlement;
  }
  entitlements[0] = refundTotal - assigned;
  return entitlements;
}

/**
 * Converts a rupee UI input into 6-decimal USDC base units using integer math.
 * Example at ₹80/USDC: ₹8,000 -> 100_000_000n (100.000000 USDC).
 */
export function inrToUsdcBase(inrAmount: number | string): bigint {
  const numeric = typeof inrAmount === "string" ? Number(inrAmount) : inrAmount;
  if (!Number.isFinite(numeric) || numeric <= 0) return 0n;
  // Scale INR to paise (100ths) first for exact integer division into 6-decimal USDC units.
  const paise = BigInt(Math.round(numeric * 100));
  return (paise * USDC_UNIT) / (INR_PER_USDC_BIGINT * 100n);
}

/**
 * Converts 6-decimal USDC base units into INR for display.
 */
export function usdcBaseToInr(usdcBase: bigint): number {
  const inrTimes100 = (usdcBase * INR_PER_USDC_BIGINT * 100n) / USDC_UNIT;
  return Number(inrTimes100) / 100;
}

export function formatInrFromUsdcBase(usdcBase: bigint): string {
  const inrValue = usdcBaseToInr(usdcBase);
  const hasFractional = Math.abs(inrValue - Math.round(inrValue)) >= 0.005;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: hasFractional ? 2 : 0,
    maximumFractionDigits: hasFractional ? 2 : 0,
  }).format(inrValue);
  return `\u20B9${formatted}`;
}

export function formatInrAmount(inrValue: number): string {
  const hasFractional = Math.abs(inrValue - Math.round(inrValue)) >= 0.005;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: hasFractional ? 2 : 0,
    maximumFractionDigits: hasFractional ? 2 : 0,
  }).format(inrValue);
  return `\u20B9${formatted}`;
}

export function formatUsdcBase(usdcBase: bigint): string {
  const whole = usdcBase / USDC_UNIT;
  const frac = usdcBase % USDC_UNIT;
  if (frac === 0n) {
    return `${whole.toString()} USDC`;
  }
  const fracStr = frac.toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return `${whole.toString()}.${fracStr} USDC`;
}
