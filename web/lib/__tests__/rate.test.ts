import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  inrToUsdcBase,
  shareOfBaseUnits,
  splitDepositSettlementBaseUnits,
  splitSharesBaseUnits,
  USDC_UNIT,
} from "../rate.ts";

describe("rate.ts USDC 6-decimal integer math", () => {
  it("gives remainder to creator when USDC base units do not divide evenly", () => {
    // 100 USDC (₹8,000) across 3 roommates -> 33_333_334 + 33_333_333 + 33_333_333
    const rent = 100n * USDC_UNIT;
    const split = splitSharesBaseUnits(rent, 3);

    assert.equal(split.baseShare, 33_333_333n);
    assert.equal(split.remainder, 1n);
    assert.equal(split.creatorShare, 33_333_334n);
    assert.deepEqual(split.shares, [33_333_334n, 33_333_333n, 33_333_333n]);
    assert.equal(
      split.shares.reduce((sum, s) => sum + s, 0n),
      rent
    );
  });

  it("handles remainder of 2 across 3 members", () => {
    const rent = 5n; // 0.000005 USDC
    const split = splitSharesBaseUnits(rent, 3);

    assert.equal(split.baseShare, 1n);
    assert.equal(split.remainder, 2n);
    assert.equal(split.creatorShare, 3n);
    assert.equal(shareOfBaseUnits(rent, 3, 1), 3n);
    assert.equal(shareOfBaseUnits(rent, 3, 2), 1n);
    assert.equal(shareOfBaseUnits(rent, 3, 3), 1n);
  });

  it("handles indivisible INR rent such as ₹10,000 across 3 roommates", () => {
    // ₹10,000 at ₹80/USDC = 125 USDC = 125_000_000n base units
    const rent = inrToUsdcBase(10000);
    assert.equal(rent, 125_000_000n);

    const split = splitSharesBaseUnits(rent, 3);
    assert.equal(split.baseShare, 41_666_666n);
    assert.equal(split.creatorShare, 41_666_668n);
    assert.equal(
      split.shares.reduce((sum, s) => sum + s, 0n),
      rent
    );
  });

  it("handles ₹10,000 across 7 roommates with exact sum", () => {
    const rent = inrToUsdcBase(10000);
    const split = splitSharesBaseUnits(rent, 7);

    assert.equal(split.remainder, rent % 7n);
    assert.equal(
      split.shares.reduce((sum, s) => sum + s, 0n),
      rent
    );
    assert.equal(split.creatorShare, split.baseShare + (rent % 7n));
  });

  it("matches DepositEscrow._settleDeduction proportional floor and creator remainder", () => {
    // Total deposit 100 USDC across 3 roommates, landlord deducts 10 USDC -> 90 USDC refund
    const deposits = [33_333_334n, 33_333_333n, 33_333_333n];
    const total = deposits.reduce((a, b) => a + b, 0n);
    const deduction = 10n * USDC_UNIT;

    const refunds = splitDepositSettlementBaseUnits(total, deduction, deposits);
    assert.equal(
      refunds.reduce((a, b) => a + b, 0n),
      total - deduction
    );
    // Creator absorbs any integer division dust so total settled === total - deduction
    assert.ok(refunds[0] >= refunds[1]);
  });

  it("formats USDC and INR cleanly", () => {
    assert.equal(formatUsdcBase(100n * USDC_UNIT), "100 USDC");
    assert.equal(formatUsdcBase(33_333_334n), "33.333334 USDC");
    assert.equal(formatInrFromUsdcBase(100n * USDC_UNIT), "\u20B98,000");
  });
});
