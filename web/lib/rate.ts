/**
 * Demo placeholder exchange rate (architecture section 2.4).
 * Testnet and synthetic data only; not a live market FX rate.
 */
const configuredRate = Number(process.env.NEXT_PUBLIC_DEMO_RATE_INR_PER_USDC);

export const INR_PER_USDC =
  Number.isFinite(configuredRate) && configuredRate > 0 ? configuredRate : 80;

export const NETWORK_FEE_INR = 0;
export const NETWORK_FEE_TEXT = "Network fee ₹0";

export function usdcToInr(usdcAmount: number): number {
  return Math.round(usdcAmount * INR_PER_USDC);
}

export function inrToUsdc(inrAmount: number): number {
  return Number((inrAmount / INR_PER_USDC).toFixed(2));
}

export function formatInr(inrAmount: number): string {
  const formatted = new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0,
  }).format(Math.round(inrAmount));
  return `\u20B9${formatted}`;
}

export function formatUsdc(usdcAmount: number): string {
  const rounded = Number(usdcAmount.toFixed(2));
  return `${rounded} USDC`;
}

/**
 * Splits monthly rent across roommates using the contract's remainder rule:
 * base share = floor(rent / count), with any odd rupee remainder added to creator.
 */
export function splitRentInr(
  rentInr: number,
  memberCount: number
): { baseShareInr: number; creatorShareInr: number; remainderInr: number } {
  const safeCount = Math.max(1, Math.floor(memberCount));
  const safeRent = Math.max(0, Math.round(rentInr));
  const baseShareInr = Math.floor(safeRent / safeCount);
  const remainderInr = safeRent - baseShareInr * safeCount;
  return {
    baseShareInr,
    creatorShareInr: baseShareInr + remainderInr,
    remainderInr,
  };
}
