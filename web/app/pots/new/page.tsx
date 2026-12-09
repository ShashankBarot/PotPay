"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy, Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth/useAuth";
import type { RentPotMock } from "@/lib/mock-data";
import { usePotStore } from "@/lib/pot-store";
import {
  formatInr,
  formatUsdc,
  INR_PER_USDC,
  inrToUsdc,
  NETWORK_FEE_TEXT,
  splitRentInr,
} from "@/lib/rate";

type Step = 1 | 2 | 3;

export default function CreatePotPage() {
  const { user, signIn, sendTx } = useAuth();
  const { createPot } = usePotStore();

  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState("Indiranagar 3BHK");
  const [addressLine, setAddressLine] = useState("100 Feet Road, Bengaluru");
  const [rentInput, setRentInput] = useState("24000");
  const [dueDateLabel, setDueDateLabel] = useState("2026-12-15");
  const [totalCycles, setTotalCycles] = useState("12");
  const [demoTimers, setDemoTimers] = useState(true);

  const [memberTarget, setMemberTarget] = useState(3);

  const [landlordName, setLandlordName] = useState("Mr. Rao");
  const [depositInput, setDepositInput] = useState("48000");

  const [stepError, setStepError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createdPot, setCreatedPot] = useState<RentPotMock | null>(null);
  const [copiedRole, setCopiedRole] = useState<"roommate" | "landlord" | null>(
    null
  );

  const rentInr = Math.max(0, Math.round(Number(rentInput) || 0));
  const depositInr = Math.max(0, Math.round(Number(depositInput) || 0));
  const split = splitRentInr(rentInr, memberTarget);

  function goToStep2() {
    if (!name.trim()) {
      setStepError("Enter a name for the flat or pot.");
      return;
    }
    if (rentInr < 80) {
      setStepError("Monthly rent must be at least ₹80 (1 USDC).");
      return;
    }
    setStepError(null);
    setStep(2);
  }

  function goToStep3() {
    setStepError(null);
    setStep(3);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!landlordName.trim()) {
      setStepError("Enter the landlord's display name.");
      return;
    }

    setStepError(null);
    setIsCreating(true);
    try {
      const actingUser =
        user ?? (await signIn("arjun@potpay.example", "roommate"));
      await sendTx({
        label: `Create rent pot ${name.trim()}`,
        amountInr: rentInr,
      });

      const formattedDate = dueDateLabel
        ? new Date(dueDateLabel).toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : "15 Dec 2026";

      const pot = createPot({
        name,
        addressLine,
        rentInr,
        depositInr,
        dueDateLabel: formattedDate,
        totalCycles: Math.max(1, Number(totalCycles) || 12),
        memberTarget,
        landlordName,
        demoTimers,
        creator: actingUser,
      });
      setCreatedPot(pot);
    } catch (err) {
      setStepError(
        err instanceof Error ? err.message : "Could not create rent pot."
      );
    } finally {
      setIsCreating(false);
    }
  }

  function buildInvitePath(pot: RentPotMock, role: "roommate" | "landlord") {
    const code =
      role === "landlord" ? pot.landlordInviteCode : pot.roommateInviteCode;
    return `/join?pot=${encodeURIComponent(pot.id)}&role=${role}&code=${encodeURIComponent(code)}`;
  }

  async function handleCopy(pot: RentPotMock, role: "roommate" | "landlord") {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
    const fullUrl = `${origin}${buildInvitePath(pot, role)}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedRole(role);
      setTimeout(() => setCopiedRole(null), 1800);
    } catch {
      setCopiedRole(role);
    }
  }

  if (createdPot) {
    const roommatePath = buildInvitePath(createdPot, "roommate");
    const landlordPath = buildInvitePath(createdPot, "landlord");

    return (
      <section className="py-6 flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <span className="pill pill-green self-start">Pot created</span>
          <h1 className="page-title">Share your two invite links</h1>
          <p className="text-sm text-[var(--color-muted)]">
            You joined automatically as roommate 1 of {createdPot.memberTarget}. Send the right link to your roommates and landlord.
          </p>
        </div>

        <div className="entry">
          <div className="entry-head flex items-center justify-between gap-3">
            <span className="font-medium text-base">{createdPot.name}</span>
            <span className="num text-sm">{formatInr(createdPot.rentInr)} / mo</span>
          </div>

          <div className="p-5 flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-[var(--color-ink)]">
                  Roommate invite link
                </span>
                <span className="num text-xs text-[var(--color-muted)]">
                  {createdPot.memberTarget - 1} slots open
                </span>
              </div>
              <div className="p-3 rounded-[var(--radius-pill)] bg-[var(--color-paper)] border border-[var(--color-rule)] num text-xs text-[var(--color-ink-2)] break-all">
                {roommatePath}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(createdPot, "roommate")}
                  className="btn btn-sm whitespace-nowrap flex-1"
                >
                  {copiedRole === "roommate" ? (
                    <>
                      <Check size={15} aria-hidden="true" />
                      <span>Copied roommate link</span>
                    </>
                  ) : (
                    <>
                      <Copy size={15} aria-hidden="true" />
                      <span>Copy roommate link</span>
                    </>
                  )}
                </button>
                <Link href={roommatePath} className="btn btn-sm">
                  Preview
                </Link>
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--color-rule)] flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-[var(--color-ink)]">
                  Landlord invite link
                </span>
                <span className="text-xs text-[var(--color-muted)]">
                  For {createdPot.landlordName}
                </span>
              </div>
              <div className="p-3 rounded-[var(--radius-pill)] bg-[var(--color-paper)] border border-[var(--color-rule)] num text-xs text-[var(--color-ink-2)] break-all">
                {landlordPath}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(createdPot, "landlord")}
                  className="btn btn-sm whitespace-nowrap flex-1"
                >
                  {copiedRole === "landlord" ? (
                    <>
                      <Check size={15} aria-hidden="true" />
                      <span>Copied landlord link</span>
                    </>
                  ) : (
                    <>
                      <Copy size={15} aria-hidden="true" />
                      <span>Copy landlord link</span>
                    </>
                  )}
                </button>
                <Link href={landlordPath} className="btn btn-sm">
                  Preview
                </Link>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <Link href={`/pots/${createdPot.id}`} className="btn btn-primary w-full">
            Open pot ledger
          </Link>
          <Link href="/dashboard" className="btn w-full">
            Back to dashboard
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="py-6 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/dashboard" className="btn btn-sm btn-ghost">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Dashboard</span>
        </Link>
        <span className="num text-xs text-[var(--color-muted)]">
          Step {step} of 3
        </span>
      </div>

      <div className="flex flex-col gap-2">
        <h1 className="page-title">
          {step === 1 && "Rent and due date"}
          {step === 2 && "Number of roommates"}
          {step === 3 && "Landlord and deposit"}
        </h1>
        <p className="text-sm text-[var(--color-muted)]">
          {step === 1 &&
            "Set the monthly pot total in rupees and choose your schedule."}
          {step === 2 &&
            "Choose how many roommates split the monthly rent equally."}
          {step === 3 &&
            "Name your landlord and confirm the deposit escrow amount."}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2" aria-label="Creation steps">
        {[1, 2, 3].map((num) => (
          <div
            key={num}
            className="h-1.5 rounded-[var(--radius-pill)]"
            style={{
              backgroundColor:
                num <= step ? "var(--color-accent)" : "var(--color-rule)",
            }}
          />
        ))}
      </div>

      <form onSubmit={handleCreate} className="entry p-5 flex flex-col gap-5">
        {step === 1 && (
          <>
            <div className="field-wrap">
              <div className="field-box">
                <label htmlFor="pot-name" className="field-label">
                  Pot name
                </label>
                <input
                  id="pot-name"
                  name="name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="field-input"
                  placeholder="Indiranagar 3BHK"
                />
              </div>
              <p className="field-helper">Visible to all roommates and your landlord.</p>
            </div>

            <div className="field-wrap">
              <div className="field-box">
                <label htmlFor="pot-address" className="field-label">
                  Address or area
                </label>
                <input
                  id="pot-address"
                  name="addressLine"
                  type="text"
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                  className="field-input"
                  placeholder="100 Feet Road, Bengaluru"
                />
              </div>
              <p className="field-helper">Kept off-chain in prototype display.</p>
            </div>

            <div className="field-wrap">
              <div
                className="field-box"
                data-invalid={stepError ? "true" : "false"}
              >
                <label htmlFor="pot-rent" className="field-label">
                  Monthly rent in rupees (₹)
                </label>
                <input
                  id="pot-rent"
                  name="rentInr"
                  type="number"
                  inputMode="numeric"
                  min={80}
                  step={1}
                  value={rentInput}
                  onChange={(e) => setRentInput(e.target.value)}
                  className="field-input field-input-mono"
                />
              </div>
              <p
                className="field-helper"
                data-error={stepError ? "true" : "false"}
              >
                {stepError
                  ? stepError
                  : `Equals ${formatUsdc(inrToUsdc(rentInr))} at ₹${INR_PER_USDC} per USDC.`}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="field-wrap">
                <div className="field-box">
                  <label htmlFor="pot-due-date" className="field-label">
                    First due date
                  </label>
                  <input
                    id="pot-due-date"
                    name="dueDate"
                    type="date"
                    value={dueDateLabel}
                    onChange={(e) => setDueDateLabel(e.target.value)}
                    className="field-input field-input-mono"
                  />
                </div>
              </div>

              <div className="field-wrap">
                <div className="field-box">
                  <label htmlFor="pot-cycles" className="field-label">
                    Lease months
                  </label>
                  <input
                    id="pot-cycles"
                    name="totalCycles"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={36}
                    value={totalCycles}
                    onChange={(e) => setTotalCycles(e.target.value)}
                    className="field-input field-input-mono"
                  />
                </div>
              </div>
            </div>

            <label className="flex items-start gap-3 p-3 rounded-[var(--radius-pill)] bg-[var(--color-paper)] border border-[var(--color-rule)] cursor-pointer">
              <input
                type="checkbox"
                checked={demoTimers}
                onChange={(e) => setDemoTimers(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
              />
              <span className="text-sm text-[var(--color-ink)]">
                <span className="font-medium block">
                  Demo timers (2 minute month)
                </span>
                <span className="text-xs text-[var(--color-muted)] block mt-0.5">
                  Uses 120s cycle, 30s grace, 30s cancel window, 60s refund-after for live testnet demos.
                </span>
              </span>
            </label>

            <button
              type="button"
              onClick={goToStep2}
              className="btn btn-primary w-full"
            >
              Continue to roommates
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-[var(--color-ink)]">
                Total roommates (including you)
              </span>
              <div className="grid grid-cols-4 gap-2">
                {[2, 3, 4, 5, 6, 7, 8].map((count) => {
                  const selected = memberTarget === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setMemberTarget(count)}
                      className={
                        selected ? "btn btn-primary btn-sm" : "btn btn-sm"
                      }
                      aria-pressed={selected}
                    >
                      <span className="num">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="ruled">
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-muted)]">
                  Monthly rent
                </span>
                <span className="num text-sm font-medium">
                  {formatInr(rentInr)}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-muted)]">
                  Roommate share (each)
                </span>
                <span className="num text-base font-medium text-[var(--color-ink)]">
                  {formatInr(split.baseShareInr)}
                </span>
              </div>
              {split.remainderInr > 0 && (
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-sm text-[var(--color-muted)]">
                    Creator share (includes ₹{split.remainderInr} rounding)
                  </span>
                  <span className="num text-sm font-medium">
                    {formatInr(split.creatorShareInr)}
                  </span>
                </div>
              )}
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-muted)]">
                  Your slot
                </span>
                <span className="text-sm">Roommate 1 (auto-joined)</span>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="btn flex-1"
              >
                Back
              </button>
              <button
                type="button"
                onClick={goToStep3}
                className="btn btn-primary flex-1"
              >
                Continue to landlord
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div className="field-wrap">
              <div
                className="field-box"
                data-invalid={stepError ? "true" : "false"}
              >
                <label htmlFor="landlord-name" className="field-label">
                  Landlord display name
                </label>
                <input
                  id="landlord-name"
                  name="landlordName"
                  type="text"
                  value={landlordName}
                  onChange={(e) => {
                    setLandlordName(e.target.value);
                    if (stepError) setStepError(null);
                  }}
                  className="field-input"
                  placeholder="Mr. Rao"
                />
              </div>
              <p
                className="field-helper"
                data-error={stepError ? "true" : "false"}
              >
                {stepError ??
                  "Landlord claims their payout slot with a separate invite link."}
              </p>
            </div>

            <div className="field-wrap">
              <div className="field-box">
                <label htmlFor="deposit-inr" className="field-label">
                  Security deposit escrow in rupees (₹)
                </label>
                <input
                  id="deposit-inr"
                  name="depositInr"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={depositInput}
                  onChange={(e) => setDepositInput(e.target.value)}
                  className="field-input field-input-mono"
                />
              </div>
              <p className="field-helper">
                Held in neutral DepositEscrow ({formatUsdc(inrToUsdc(depositInr))}).
              </p>
            </div>

            <div className="ruled">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-muted)]">
                  Pot summary
                </span>
                <span className="num text-sm">
                  {formatInr(rentInr)} across {memberTarget} roommates
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-muted)]">
                  Network fee
                </span>
                <span className="num text-sm font-medium text-[var(--color-green)]">
                  {NETWORK_FEE_TEXT}
                </span>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                disabled={isCreating}
                className="btn flex-1"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={isCreating}
                className="btn btn-primary whitespace-nowrap flex-1"
              >
                {isCreating ? (
                  <>
                    <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                    <span>Creating pot</span>
                  </>
                ) : (
                  <span>Create rent pot</span>
                )}
              </button>
            </div>
          </>
        )}
      </form>
    </section>
  );
}
