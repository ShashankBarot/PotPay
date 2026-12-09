"use client";

import React, { useState } from "react";
import { CheckCircle2, Loader2, ShieldCheck, X } from "lucide-react";
import { encodeFunctionData, parseAbi } from "viem";
import { useAuth } from "@/lib/auth/useAuth";
import { getDeploymentConfig } from "@/lib/deployments";
import { mapContractError } from "@/lib/errors";
import type { RentPotRecord } from "@/lib/mock-data";
import { usePotStore } from "@/lib/pot-store";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  INR_PER_USDC,
  inrToUsdcBase,
  NETWORK_FEE_TEXT,
  usdcBaseToInr,
} from "@/lib/rate";
import { FaucetButton } from "./FaucetButton";

const BATCH_SIGS = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function contribute(uint256 amount)",
]);

interface PaySheetContentProps {
  pot: RentPotRecord;
  onClose?: () => void;
  onSuccess?: (txHash: `0x${string}`, paidUsdcBase: bigint) => void;
}

export function PaySheetContent({
  pot,
  onClose,
  onSuccess,
}: PaySheetContentProps) {
  const { user, address, signIn, sendTx } = useAuth();
  const { contributeToPot } = usePotStore();

  const currentCycle = pot.cycles[pot.settledCycles] ?? pot.cycles[0];
  const currentMember = address
    ? pot.members.find((m) => m.address.toLowerCase() === address.toLowerCase())
    : pot.members.find(
        (m) =>
          (currentCycle?.contributedByAddress[m.address] ?? 0n) <
          m.shareUsdcBase
      );

  const activeMember =
    currentMember ??
    pot.members.find(
      (m) =>
        (currentCycle?.contributedByAddress[m.address] ?? 0n) < m.shareUsdcBase
    ) ??
    pot.members[0];

  const alreadyContributedBase =
    currentCycle?.contributedByAddress[activeMember.address] ?? 0n;
  const remainingShareBase =
    activeMember.shareUsdcBase > alreadyContributedBase
      ? activeMember.shareUsdcBase - alreadyContributedBase
      : 0n;

  const [amountInrInput, setAmountInrInput] = useState(() =>
    remainingShareBase > 0n
      ? String(Math.round(usdcBaseToInr(remainingShareBase)))
      : "0"
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paidResult, setPaidResult] = useState<{
    txHash: `0x${string}`;
    amountUsdcBase: bigint;
  } | null>(null);

  const parsedInr = Number(amountInrInput);
  // If the input matches the rounded full remaining INR, send exact remainingShareBase to avoid losing dust.
  const fullRemainingInr = Math.round(usdcBaseToInr(remainingShareBase));
  const amountUsdcBase =
    parsedInr === fullRemainingInr && remainingShareBase > 0n
      ? remainingShareBase
      : inrToUsdcBase(amountInrInput);

  const isValidAmount =
    amountUsdcBase > 0n && amountUsdcBase <= remainingShareBase;

  function handleAmountChange(value: string) {
    setAmountInrInput(value);
    const num = Number(value);
    if (!value.trim()) {
      setErrorMsg("Enter an amount in rupees.");
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setErrorMsg("Enter a positive amount in rupees.");
      return;
    }
    const candidateBase =
      num === fullRemainingInr && remainingShareBase > 0n
        ? remainingShareBase
        : inrToUsdcBase(num);
    if (candidateBase > remainingShareBase) {
      setErrorMsg(
        mapContractError("ShareExceeded", { shareUsdcBase: remainingShareBase })
      );
      return;
    }
    setErrorMsg(null);
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (amountUsdcBase <= 0n) {
      setErrorMsg("Enter a positive amount in rupees.");
      return;
    }
    if (amountUsdcBase > remainingShareBase) {
      setErrorMsg(
        mapContractError("ShareExceeded", { shareUsdcBase: remainingShareBase })
      );
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      let actingUser = user;
      let actingAddr = address;
      if (!actingUser || !actingAddr) {
        actingUser = await signIn(activeMember.email, "roommate");
        actingAddr = activeMember.address;
      }

      const deployment = getDeploymentConfig();
      const approveData = encodeFunctionData({
        abi: BATCH_SIGS,
        functionName: "approve",
        args: [pot.potAddress, amountUsdcBase],
      });
      const contributeData = encodeFunctionData({
        abi: BATCH_SIGS,
        functionName: "contribute",
        args: [amountUsdcBase],
      });

      // Single batched confirmation: approve mUSDC + contribute
      const txHash = await sendTx([
        {
          to: deployment.mockUsdc,
          data: approveData,
          label: "Approve mUSDC spend",
        },
        {
          to: pot.potAddress,
          data: contributeData,
          label: `Contribute ${formatInrFromUsdcBase(amountUsdcBase)}`,
        },
      ]);

      contributeToPot(pot.id, actingUser, actingAddr, amountUsdcBase);
      setPaidResult({ txHash, amountUsdcBase });
      onSuccess?.(txHash, amountUsdcBase);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not process contribution."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (paidResult) {
    return (
      <div className="p-6 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-[var(--color-green)]">
            <CheckCircle2 size={22} aria-hidden="true" />
            <h2 className="section-heading">Contribution recorded</h2>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="btn btn-sm btn-ghost"
              aria-label="Close pay sheet"
            >
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="ruled">
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">Amount added</span>
            <span className="num text-base font-medium">
              {formatInrFromUsdcBase(paidResult.amountUsdcBase)}
            </span>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">Batched calls</span>
            <span className="text-xs text-[var(--color-ink-2)]">
              approve + contribute (1 confirm)
            </span>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">Network fee</span>
            <span className="num text-sm text-[var(--color-green)]">
              {NETWORK_FEE_TEXT}
            </span>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">Tx hash</span>
            <span className="num text-xs text-[var(--color-ink-2)] truncate max-w-[180px]">
              {paidResult.txHash}
            </span>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="btn btn-primary w-full"
          >
            Back to pot
          </button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleConfirm} className="flex flex-col">
      <div className="entry-head flex items-start justify-between gap-3">
        <div>
          <h2 id="pay-sheet-title" className="section-heading text-[var(--color-paper-2)]">
            Pay rent share
          </h2>
          <p className="text-sm opacity-85 mt-1">
            {pot.name}, Cycle {pot.settledCycles + 1} of {String(pot.params.cycles)}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="btn btn-sm"
            aria-label="Close pay sheet"
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="p-6 flex flex-col gap-5">
        <div className="p-3 rounded-[var(--radius-pill)] bg-[var(--color-paper)] border border-[var(--color-rule)]">
          <FaucetButton compact />
        </div>

        {remainingShareBase === 0n ? (
          <div className="ruled">
            <div className="py-3 text-sm text-[var(--color-ink-2)]">
              Your full share of{" "}
              <span className="num font-medium">
                {formatInrFromUsdcBase(activeMember.shareUsdcBase)}
              </span>{" "}
              is already funded for this cycle.
            </div>
          </div>
        ) : (
          <div className="field-wrap">
            <div
              className="field-box"
              data-invalid={errorMsg ? "true" : "false"}
            >
              <label htmlFor="pay-amount-inr" className="field-label">
                Amount in rupees (remaining{" "}
                {formatInrFromUsdcBase(remainingShareBase)})
              </label>
              <input
                id="pay-amount-inr"
                name="amountInr"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={amountInrInput}
                onChange={(e) => handleAmountChange(e.target.value)}
                aria-invalid={errorMsg ? "true" : "false"}
                aria-describedby="pay-amount-helper"
                className="field-input field-input-mono"
              />
            </div>
            <p
              id="pay-amount-helper"
              className="field-helper"
              data-error={errorMsg ? "true" : "false"}
            >
              {errorMsg
                ? errorMsg
                : `Settles ${formatUsdcBase(amountUsdcBase)} at ₹${INR_PER_USDC} per USDC.`}
            </p>
          </div>
        )}

        <div className="ruled">
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">Landlord</span>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-ink)]">
              <span>{pot.landlordDisplayName}</span>
              {pot.landlordEmailVerified && (
                <span
                  className="pill pill-green"
                  title="Verified by email sign-in in prototype (not KYC)"
                >
                  <ShieldCheck size={13} aria-hidden="true" />
                  <span>Email verified</span>
                </span>
              )}
            </span>
          </div>

          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">
              Batched action
            </span>
            <span className="text-xs text-[var(--color-ink-2)]">
              Approve mUSDC + Contribute
            </span>
          </div>

          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">
              {NETWORK_FEE_TEXT}
            </span>
            <span className="num text-sm font-medium text-[var(--color-green)]">
              ₹0 (Sponsored)
            </span>
          </div>

          <div className="py-3 flex items-center justify-between gap-4 ruled-total">
            <span className="text-sm font-medium text-[var(--color-ink)]">
              Total charged today
            </span>
            <span className="num text-lg font-medium text-[var(--color-ink)]">
              {formatInrFromUsdcBase(amountUsdcBase)}
            </span>
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting || remainingShareBase === 0n || !isValidAmount}
          className="btn btn-primary whitespace-nowrap w-full"
        >
          {isSubmitting ? (
            <>
              <Loader2 size={18} className="animate-spin" aria-hidden="true" />
              <span>Confirming batched payment</span>
            </>
          ) : (
            <span>
              Confirm and pay {formatInrFromUsdcBase(amountUsdcBase)}
            </span>
          )}
        </button>
      </div>
    </form>
  );
}
