"use client";

import React, { useState } from "react";
import { CheckCircle2, Loader2, ShieldCheck, X } from "lucide-react";
import { useAuth } from "@/lib/auth/useAuth";
import { mapContractError } from "@/lib/errors";
import type { RentPotMock } from "@/lib/mock-data";
import { usePotStore } from "@/lib/pot-store";
import {
  formatInr,
  formatUsdc,
  INR_PER_USDC,
  inrToUsdc,
  NETWORK_FEE_TEXT,
} from "@/lib/rate";

interface PaySheetContentProps {
  pot: RentPotMock;
  onClose?: () => void;
  onSuccess?: (txRef: string, paidInr: number) => void;
}

export function PaySheetContent({
  pot,
  onClose,
  onSuccess,
}: PaySheetContentProps) {
  const { user, signIn, sendTx } = useAuth();
  const { contributeToPot } = usePotStore();

  const currentMember = user
    ? pot.members.find(
        (m) =>
          m.email.toLowerCase() === user.email.toLowerCase() || m.id === user.id
      )
    : pot.members.find((m) => m.contributedInr < m.shareInr);

  const fallbackSlot = pot.members.find((m) => m.contributedInr < m.shareInr);
  const activeMember = currentMember ?? fallbackSlot ?? pot.members[0];
  const remainingShareInr = Math.max(
    0,
    activeMember.shareInr - activeMember.contributedInr
  );

  const [amountInput, setAmountInput] = useState(
    String(remainingShareInr > 0 ? remainingShareInr : activeMember.shareInr)
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paidResult, setPaidResult] = useState<{
    txRef: string;
    amountInr: number;
  } | null>(null);

  const parsedAmount = Number(amountInput);
  const isValidAmount =
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    parsedAmount <= remainingShareInr;

  function handleAmountChange(value: string) {
    setAmountInput(value);
    const num = Number(value);
    if (!value.trim()) {
      setErrorMsg("Enter an amount in rupees.");
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setErrorMsg("Enter a positive amount in rupees.");
      return;
    }
    if (num > remainingShareInr) {
      setErrorMsg(
        mapContractError("ShareExceeded", { shareInr: remainingShareInr })
      );
      return;
    }
    setErrorMsg(null);
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg("Enter a positive amount in rupees.");
      return;
    }
    if (parsedAmount > remainingShareInr) {
      setErrorMsg(
        mapContractError("ShareExceeded", { shareInr: remainingShareInr })
      );
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);

    try {
      const actingUser =
        user ?? (await signIn("isha@potpay.example", "roommate"));
      const txResult = await sendTx({
        label: `Contribute ${formatInr(parsedAmount)} to ${pot.name}`,
        amountInr: parsedAmount,
      });
      contributeToPot(pot.id, actingUser, parsedAmount);
      setPaidResult({ txRef: txResult.txRef, amountInr: parsedAmount });
      onSuccess?.(txResult.txRef, parsedAmount);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not process contribution.";
      setErrorMsg(msg);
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
              {formatInr(paidResult.amountInr)}
            </span>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">Network fee</span>
            <span className="num text-sm">{formatInr(0)}</span>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">Reference</span>
            <span className="num text-xs text-[var(--color-ink-2)]">
              {paidResult.txRef}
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
            {pot.name}, Cycle {pot.cycleNumber} of {pot.totalCycles}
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
        {remainingShareInr === 0 ? (
          <div className="ruled">
            <div className="py-3 text-sm text-[var(--color-ink-2)]">
              Your full share of{" "}
              <span className="num font-medium">
                {formatInr(activeMember.shareInr)}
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
                Amount in rupees (remaining {formatInr(remainingShareInr)})
              </label>
              <input
                id="pay-amount-inr"
                name="amountInr"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={amountInput}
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
                : `Settles as ${formatUsdc(
                    inrToUsdc(Number.isFinite(parsedAmount) ? parsedAmount : 0)
                  )} (demo rate ₹${INR_PER_USDC} per USDC).`}
            </p>
          </div>
        )}

        <div className="ruled">
          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">Landlord</span>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-ink)]">
              <span>{pot.landlordName}</span>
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
              Contribution
            </span>
            <span className="num text-sm">
              {formatInr(Number.isFinite(parsedAmount) ? parsedAmount : 0)}
            </span>
          </div>

          <div className="py-3 flex items-center justify-between gap-4">
            <span className="text-sm text-[var(--color-muted)]">
              Network fee
            </span>
            <span className="num text-sm font-medium text-[var(--color-green)]">
              {NETWORK_FEE_TEXT}
            </span>
          </div>

          <div className="py-3 flex items-center justify-between gap-4 ruled-total">
            <span className="text-sm font-medium text-[var(--color-ink)]">
              Total charged today
            </span>
            <span className="num text-lg font-medium text-[var(--color-ink)]">
              {formatInr(Number.isFinite(parsedAmount) ? parsedAmount : 0)}
            </span>
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting || remainingShareInr === 0 || !isValidAmount}
          className="btn btn-primary whitespace-nowrap w-full"
        >
          {isSubmitting ? (
            <>
              <Loader2 size={18} className="animate-spin" aria-hidden="true" />
              <span>Confirming payment</span>
            </>
          ) : (
            <span>
              Confirm and pay{" "}
              {formatInr(Number.isFinite(parsedAmount) ? parsedAmount : 0)}
            </span>
          )}
        </button>
      </div>
    </form>
  );
}
