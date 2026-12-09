"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy, Loader2 } from "lucide-react";
import {
  createPublicClient,
  encodeFunctionData,
  http,
  parseEventLogs,
} from "viem";
import { potFactoryAbi } from "@/lib/abi/PotFactory";
import { MEDIATOR_PERSONA } from "@/lib/auth/AuthProvider";
import { useAuth } from "@/lib/auth/useAuth";
import { getActiveChain, getActiveRpcUrl } from "@/lib/chains";
import {
  formatChainDateTime,
  useChainTime,
} from "@/lib/chainTime";
import { getDeploymentConfig } from "@/lib/deployments";
import { formatChainError } from "@/lib/errors";
import {
  buildLandlordInvitePath,
  buildRoommateInvitePath,
  createInviteBundle,
  deterministicBytes32,
  hashInviteSecret,
  hashLandlordName,
  type InviteBundle,
} from "@/lib/invite";
import { usePotStore } from "@/lib/pot-store";
import { saveLocalPotMeta } from "@/lib/pot-types";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  INR_PER_USDC,
  inrToUsdcBase,
  NETWORK_FEE_TEXT,
  splitSharesBaseUnits,
} from "@/lib/rate";
import {
  computeLeaseEnd,
  DEMO_TIMERS_PRESET,
  STANDARD_TIMERS_PRESET,
  validateRentParams,
  type RentParams,
} from "@/lib/rent-params";

type Step = 1 | 2 | 3;

interface CreatedPotSummary {
  potAddress: `0x${string}`;
  escrowAddress: `0x${string}`;
  name: string;
  landlordName: string;
  rentAmount: bigint;
  memberTarget: bigint;
  bundle: InviteBundle;
}

export default function CreatePotPage() {
  const { user, address, signIn, sendTx } = useAuth();
  const { contractsDeployed, refreshPots } = usePotStore();
  const chainTime = useChainTime();
  const deployment = getDeploymentConfig();

  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState("Indiranagar 4BHK");
  const [addressLine, setAddressLine] = useState("12th Main, Bengaluru");
  const [rentInput, setRentInput] = useState("32000");
  const [cyclesInput, setCyclesInput] = useState("3");
  const [demoTimers, setDemoTimers] = useState(true);
  const [firstDueOffsetSeconds, setFirstDueOffsetSeconds] = useState("120");

  const [periodInput, setPeriodInput] = useState(
    String(DEMO_TIMERS_PRESET.period)
  );
  const [graceInput, setGraceInput] = useState(
    String(DEMO_TIMERS_PRESET.grace)
  );
  const [cancelWindowInput, setCancelWindowInput] = useState(
    String(DEMO_TIMERS_PRESET.cancelWindow)
  );
  const [refundAfterInput, setRefundAfterInput] = useState(
    String(DEMO_TIMERS_PRESET.refundAfter)
  );

  const [memberTarget, setMemberTarget] = useState(4);

  const [landlordName, setLandlordName] = useState("Mr. Rao");
  const [depositInput, setDepositInput] = useState("64000");
  const [mediatorInput, setMediatorInput] = useState<string>(
    MEDIATOR_PERSONA.address
  );

  const [stepError, setStepError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createdPot, setCreatedPot] = useState<CreatedPotSummary | null>(null);
  const [copiedRole, setCopiedRole] = useState<"roommate" | "landlord" | null>(
    null
  );

  function applyTimerPreset(useDemo: boolean) {
    setDemoTimers(useDemo);
    const preset = useDemo ? DEMO_TIMERS_PRESET : STANDARD_TIMERS_PRESET;
    setPeriodInput(String(preset.period));
    setGraceInput(String(preset.grace));
    setCancelWindowInput(String(preset.cancelWindow));
    setRefundAfterInput(String(preset.refundAfter));
    setFirstDueOffsetSeconds(useDemo ? "120" : "2592000");
  }

  const rentUsdcBase = inrToUsdcBase(rentInput);
  const depositUsdcBase = inrToUsdcBase(depositInput);
  const split = useMemo(
    () => splitSharesBaseUnits(rentUsdcBase, Math.max(2, memberTarget)),
    [rentUsdcBase, memberTarget]
  );

  const firstDueSeconds = BigInt(
    chainTime + Math.max(0, Math.floor(Number(firstDueOffsetSeconds) || 0))
  );
  const cyclesBig = BigInt(Math.max(0, Math.floor(Number(cyclesInput) || 0)));
  const periodBig = BigInt(Math.max(0, Math.floor(Number(periodInput) || 0)));
  const graceBig = BigInt(Math.max(0, Math.floor(Number(graceInput) || 0)));
  const cancelBig = BigInt(
    Math.max(0, Math.floor(Number(cancelWindowInput) || 0))
  );
  const refundAfterBig = BigInt(
    Math.max(0, Math.floor(Number(refundAfterInput) || 0))
  );
  const preset = demoTimers ? DEMO_TIMERS_PRESET : STANDARD_TIMERS_PRESET;
  const leaseEnd = computeLeaseEnd(firstDueSeconds, cyclesBig, periodBig);

  const previewParams: RentParams = useMemo(() => {
    const sampleSalt = deterministicBytes32("preview-salt");
    return {
      token: deployment.mockUsdc,
      rentAmount: rentUsdcBase,
      cycles: cyclesBig,
      period: periodBig,
      firstDue: firstDueSeconds,
      grace: graceBig,
      cancelWindow: cancelBig,
      refundAfter: refundAfterBig,
      memberTarget: BigInt(memberTarget),
      joinCodeHash: hashInviteSecret(deterministicBytes32("preview-join")),
      landlordCodeHash: hashInviteSecret(deterministicBytes32("preview-ll")),
      landlordNameHash: hashLandlordName(
        landlordName || "Landlord",
        sampleSalt
      ),
      depositAmount: depositUsdcBase,
      mediator: (mediatorInput.trim() || MEDIATOR_PERSONA.address) as `0x${string}`,
      claimWindow: preset.claimWindow,
      disputeWindow: preset.disputeWindow,
      mediatorTimeout: preset.mediatorTimeout,
    };
  }, [
    deployment.mockUsdc,
    rentUsdcBase,
    cyclesBig,
    periodBig,
    firstDueSeconds,
    graceBig,
    cancelBig,
    refundAfterBig,
    memberTarget,
    landlordName,
    depositUsdcBase,
    mediatorInput,
    preset.claimWindow,
    preset.disputeWindow,
    preset.mediatorTimeout,
  ]);

  const validation = useMemo(
    () =>
      validateRentParams(
        previewParams,
        chainTime,
        address ?? "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
      ),
    [previewParams, chainTime, address]
  );

  function goToStep2() {
    if (!name.trim()) {
      setStepError("Enter a name for the flat or pot.");
      return;
    }
    if (validation.fieldErrors.rentAmount) {
      setStepError(validation.fieldErrors.rentAmount);
      return;
    }
    if (validation.fieldErrors.cycles) {
      setStepError(validation.fieldErrors.cycles);
      return;
    }
    if (validation.fieldErrors.period) {
      setStepError(validation.fieldErrors.period);
      return;
    }
    if (validation.fieldErrors.firstDue) {
      setStepError(validation.fieldErrors.firstDue);
      return;
    }
    if (validation.fieldErrors.refundAfter) {
      setStepError(validation.fieldErrors.refundAfter);
      return;
    }
    if (validation.fieldErrors.cancelWindow) {
      setStepError(validation.fieldErrors.cancelWindow);
      return;
    }
    setStepError(null);
    setStep(2);
  }

  function goToStep3() {
    if (memberTarget < 2) {
      setStepError("Select at least 2 roommates.");
      return;
    }
    setStepError(null);
    setStep(3);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!landlordName.trim()) {
      setStepError("Enter the landlord's display name.");
      return;
    }
    if (!validation.valid) {
      setStepError(
        validation.summaryError ?? "Check the pot parameters before creating."
      );
      return;
    }

    setStepError(null);
    setIsCreating(true);
    try {
      let actingAddr = address;
      if (!user || !actingAddr) {
        await signIn("arjun@potpay.example", "roommate");
        actingAddr = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
      }

      const bundle = createInviteBundle(landlordName);
      const finalParams: RentParams = {
        ...previewParams,
        joinCodeHash: bundle.joinCodeHash,
        landlordCodeHash: bundle.landlordCodeHash,
        landlordNameHash: bundle.landlordNameHash,
      };

      const finalCheck = validateRentParams(
        finalParams,
        chainTime,
        actingAddr
      );
      if (!finalCheck.valid) {
        throw new Error(finalCheck.summaryError ?? "Invalid RentParams.");
      }

      const calldata = encodeFunctionData({
        abi: potFactoryAbi,
        functionName: "createRentPot",
        args: [finalParams],
      });

      const txHash = await sendTx([
        {
          to: deployment.potFactory,
          data: calldata,
          label: `Deploy ${name.trim()} RentPot`,
        },
      ]);

      const publicClient = createPublicClient({
        chain: getActiveChain(),
        transport: http(getActiveRpcUrl()),
      });
      const receipt = await publicClient.getTransactionReceipt({ hash: txHash });
      const events = parseEventLogs({
        abi: potFactoryAbi,
        logs: receipt.logs,
        eventName: "PotCreated",
      });

      const createdEvent = events[0];
      if (!createdEvent?.args?.pot || !createdEvent?.args?.escrow) {
        throw new Error("PotCreated event missing from transaction receipt.");
      }

      const potAddress = createdEvent.args.pot;
      const escrowAddress = createdEvent.args.escrow;

      saveLocalPotMeta(potAddress, {
        name: name.trim(),
        addressLine: addressLine.trim() || "Bengaluru",
        landlordDisplayName: landlordName.trim(),
      });

      await refreshPots();

      setCreatedPot({
        potAddress,
        escrowAddress,
        name: name.trim(),
        landlordName: landlordName.trim(),
        rentAmount: finalParams.rentAmount,
        memberTarget: finalParams.memberTarget,
        bundle,
      });
    } catch (err) {
      setStepError(formatChainError(err));
    } finally {
      setIsCreating(false);
    }
  }

  async function handleCopy(
    pot: CreatedPotSummary,
    role: "roommate" | "landlord"
  ) {
    const path =
      role === "landlord"
        ? buildLandlordInvitePath({
            potId: pot.potAddress.toLowerCase(),
            landlordSecret: pot.bundle.landlordSecret,
            landlordName: pot.landlordName,
            landlordSalt: pot.bundle.landlordSalt,
          })
        : buildRoommateInvitePath(
            pot.potAddress.toLowerCase(),
            pot.bundle.joinSecret
          );

    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "http://localhost:3000";
    try {
      await navigator.clipboard.writeText(`${origin}${path}`);
      setCopiedRole(role);
      setTimeout(() => setCopiedRole(null), 1800);
    } catch {
      setCopiedRole(role);
    }
  }

  if (createdPot) {
    const roommatePath = buildRoommateInvitePath(
      createdPot.potAddress.toLowerCase(),
      createdPot.bundle.joinSecret
    );
    const landlordPath = buildLandlordInvitePath({
      potId: createdPot.potAddress.toLowerCase(),
      landlordSecret: createdPot.bundle.landlordSecret,
      landlordName: createdPot.landlordName,
      landlordSalt: createdPot.bundle.landlordSalt,
    });

    return (
      <section className="py-6 flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <span className="pill pill-green self-start">Deployed on-chain</span>
          <h1 className="page-title">Share your two invite links</h1>
          <p className="text-sm text-[var(--color-muted)]">
            You joined automatically as roommate 1 of{" "}
            {String(createdPot.memberTarget)}. Names stay off-chain; the
            landlord link carries the salted name checked against{" "}
            <span className="num">landlordNameHash</span>.
          </p>
        </div>

        <div className="entry">
          <div className="entry-head flex items-center justify-between gap-3">
            <span className="font-medium text-base">{createdPot.name}</span>
            <span className="num text-sm">
              {formatInrFromUsdcBase(createdPot.rentAmount)} / mo
            </span>
          </div>

          <div className="p-5 flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-[var(--color-ink)]">
                  Roommate invite link
                </span>
                <span className="num text-xs text-[var(--color-muted)]">
                  {Number(createdPot.memberTarget) - 1} slots open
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
                  Includes name + salt for {createdPot.landlordName}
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
          <Link
            href={`/pots/${createdPot.potAddress.toLowerCase()}`}
            className="btn btn-primary w-full"
          >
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
            "Set monthly rent in rupees and configure on-chain cycle timers."}
          {step === 2 &&
            "Choose how many roommates split the pot (creator absorbs integer remainder)."}
          {step === 3 &&
            "Hash the landlord name off-chain and deploy via PotFactory.createRentPot."}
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
                />
              </div>
              <p className="field-helper">Off-chain display label only.</p>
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
                />
              </div>
              <p className="field-helper">Never stored on-chain.</p>
            </div>

            <div className="field-wrap">
              <div
                className="field-box"
                data-invalid={
                  validation.fieldErrors.rentAmount ? "true" : "false"
                }
              >
                <label htmlFor="pot-rent" className="field-label">
                  Monthly rent in rupees (₹)
                </label>
                <input
                  id="pot-rent"
                  name="rentInr"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={rentInput}
                  onChange={(e) => setRentInput(e.target.value)}
                  className="field-input field-input-mono"
                />
              </div>
              <p
                className="field-helper"
                data-error={
                  validation.fieldErrors.rentAmount ? "true" : "false"
                }
              >
                {validation.fieldErrors.rentAmount ??
                  `Converts to ${formatUsdcBase(rentUsdcBase)} at ₹${INR_PER_USDC} per USDC.`}
              </p>
            </div>

            <label className="flex items-start gap-3 p-3 rounded-[var(--radius-pill)] bg-[var(--color-paper)] border border-[var(--color-rule)] cursor-pointer">
              <input
                type="checkbox"
                checked={demoTimers}
                onChange={(e) => applyTimerPreset(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--color-accent)]"
              />
              <span className="text-sm text-[var(--color-ink)]">
                <span className="font-medium block">
                  Demo timers (120s cycle)
                </span>
                <span className="text-xs text-[var(--color-muted)] block mt-0.5">
                  Sets period 120s, grace 30s, cancelWindow 30s, refundAfter
                  60s, plus short deposit windows (60s/60s/90s).
                </span>
              </span>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <div className="field-wrap">
                <div
                  className="field-box"
                  data-invalid={
                    validation.fieldErrors.firstDue ? "true" : "false"
                  }
                >
                  <label htmlFor="first-due-offset" className="field-label">
                    First due in (seconds)
                  </label>
                  <input
                    id="first-due-offset"
                    name="firstDueOffset"
                    type="number"
                    inputMode="numeric"
                    value={firstDueOffsetSeconds}
                    onChange={(e) => setFirstDueOffsetSeconds(e.target.value)}
                    className="field-input field-input-mono"
                  />
                </div>
                <p
                  className="field-helper"
                  data-error={
                    validation.fieldErrors.firstDue ? "true" : "false"
                  }
                >
                  {validation.fieldErrors.firstDue ??
                    formatChainDateTime(Number(firstDueSeconds))}
                </p>
              </div>

              <div className="field-wrap">
                <div
                  className="field-box"
                  data-invalid={validation.fieldErrors.cycles ? "true" : "false"}
                >
                  <label htmlFor="pot-cycles" className="field-label">
                    Cycles
                  </label>
                  <input
                    id="pot-cycles"
                    name="cycles"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={cyclesInput}
                    onChange={(e) => setCyclesInput(e.target.value)}
                    className="field-input field-input-mono"
                  />
                </div>
                <p className="field-helper">
                  Lease ends {formatChainDateTime(Number(leaseEnd))}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="field-wrap">
                <div
                  className="field-box"
                  data-invalid={validation.fieldErrors.period ? "true" : "false"}
                >
                  <label htmlFor="timer-period" className="field-label">
                    Period (s)
                  </label>
                  <input
                    id="timer-period"
                    type="number"
                    inputMode="numeric"
                    value={periodInput}
                    onChange={(e) => setPeriodInput(e.target.value)}
                    className="field-input field-input-mono"
                  />
                </div>
              </div>

              <div className="field-wrap">
                <div
                  className="field-box"
                  data-invalid={
                    validation.fieldErrors.cancelWindow ? "true" : "false"
                  }
                >
                  <label htmlFor="timer-cancel" className="field-label">
                    Cancel window (s)
                  </label>
                  <input
                    id="timer-cancel"
                    type="number"
                    inputMode="numeric"
                    value={cancelWindowInput}
                    onChange={(e) => setCancelWindowInput(e.target.value)}
                    className="field-input field-input-mono"
                  />
                </div>
              </div>

              <div className="field-wrap">
                <div className="field-box">
                  <label htmlFor="timer-grace" className="field-label">
                    Grace (s)
                  </label>
                  <input
                    id="timer-grace"
                    type="number"
                    inputMode="numeric"
                    value={graceInput}
                    onChange={(e) => setGraceInput(e.target.value)}
                    className="field-input field-input-mono"
                  />
                </div>
              </div>

              <div className="field-wrap">
                <div
                  className="field-box"
                  data-invalid={
                    validation.fieldErrors.refundAfter ? "true" : "false"
                  }
                >
                  <label htmlFor="timer-refund" className="field-label">
                    Refund after (s)
                  </label>
                  <input
                    id="timer-refund"
                    type="number"
                    inputMode="numeric"
                    value={refundAfterInput}
                    onChange={(e) => setRefundAfterInput(e.target.value)}
                    className="field-input field-input-mono"
                  />
                </div>
              </div>
            </div>

            {stepError && (
              <p role="alert" className="text-xs text-[var(--color-error)]">
                {stepError}
              </p>
            )}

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
                Total roommates (memberTarget &gt;= 2)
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
                  {formatInrFromUsdcBase(rentUsdcBase)} (
                  {formatUsdcBase(rentUsdcBase)})
                </span>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-muted)]">
                  Member share (2..{memberTarget})
                </span>
                <span className="num text-base font-medium text-[var(--color-ink)]">
                  {formatInrFromUsdcBase(split.baseShare)}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-muted)]">
                  Creator share (member #1)
                </span>
                <span className="num text-sm font-medium">
                  {formatInrFromUsdcBase(split.creatorShare)} (
                  {formatUsdcBase(split.creatorShare)})
                </span>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-muted)]">
                  Base-unit remainder
                </span>
                <span className="num text-xs text-[var(--color-muted)]">
                  {String(split.remainder)} micro-USDC to creator
                </span>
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
              <div className="field-box">
                <label htmlFor="landlord-name" className="field-label">
                  Landlord display name (hashed off-chain)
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
                />
              </div>
              <p className="field-helper">
                Stored on-chain only as keccak256(encodePacked([&apos;string&apos;,&apos;bytes32&apos;],[name,salt])).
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
                Equals {formatUsdcBase(depositUsdcBase)} held in DepositEscrow.
              </p>
            </div>

            <div className="field-wrap">
              <div
                className="field-box"
                data-invalid={
                  validation.fieldErrors.mediator ? "true" : "false"
                }
              >
                <label htmlFor="mediator-address" className="field-label">
                  Mediator persona address (Anvil #6)
                </label>
                <input
                  id="mediator-address"
                  name="mediator"
                  type="text"
                  value={mediatorInput}
                  onChange={(e) => setMediatorInput(e.target.value)}
                  className="field-input field-input-mono text-xs"
                />
              </div>
              <p
                className="field-helper"
                data-error={validation.fieldErrors.mediator ? "true" : "false"}
              >
                {validation.fieldErrors.mediator ??
                  "Must be nonzero and distinct from creator."}
              </p>
            </div>

            <details className="p-3 rounded-[var(--radius-pill)] bg-[var(--color-paper)] border border-[var(--color-rule)] text-xs">
              <summary className="font-medium cursor-pointer text-[var(--color-ink)]">
                Review 17-field RentParams struct
              </summary>
              <dl className="ruled mt-3">
                <div className="py-1.5 flex justify-between gap-2">
                  <dt className="text-[var(--color-muted)]">token</dt>
                  <dd className="num truncate max-w-[200px]">
                    {previewParams.token}
                  </dd>
                </div>
                <div className="py-1.5 flex justify-between gap-2">
                  <dt className="text-[var(--color-muted)]">rentAmount</dt>
                  <dd className="num">{String(previewParams.rentAmount)}</dd>
                </div>
                <div className="py-1.5 flex justify-between gap-2">
                  <dt className="text-[var(--color-muted)]">cycles / period</dt>
                  <dd className="num">
                    {String(previewParams.cycles)} /{" "}
                    {String(previewParams.period)}s
                  </dd>
                </div>
                <div className="py-1.5 flex justify-between gap-2">
                  <dt className="text-[var(--color-muted)]">
                    firstDue / leaseEnd
                  </dt>
                  <dd className="num">
                    {String(previewParams.firstDue)} / {String(leaseEnd)}
                  </dd>
                </div>
                <div className="py-1.5 flex justify-between gap-2">
                  <dt className="text-[var(--color-muted)]">
                    grace / cancel / refund
                  </dt>
                  <dd className="num">
                    {String(previewParams.grace)}s /{" "}
                    {String(previewParams.cancelWindow)}s /{" "}
                    {String(previewParams.refundAfter)}s
                  </dd>
                </div>
                <div className="py-1.5 flex justify-between gap-2">
                  <dt className="text-[var(--color-muted)]">
                    claim / dispute / timeout
                  </dt>
                  <dd className="num">
                    {String(previewParams.claimWindow)}s /{" "}
                    {String(previewParams.disputeWindow)}s /{" "}
                    {String(previewParams.mediatorTimeout)}s
                  </dd>
                </div>
                <div className="py-1.5 flex justify-between gap-2">
                  <dt className="text-[var(--color-muted)]">depositAmount</dt>
                  <dd className="num">{String(previewParams.depositAmount)}</dd>
                </div>
              </dl>
            </details>

            <div className="ruled">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-sm text-[var(--color-muted)]">
                  Demo label
                </span>
                <span className="num text-sm font-medium text-[var(--color-green)]">
                  {NETWORK_FEE_TEXT}
                </span>
              </div>
            </div>

            {stepError && (
              <p role="alert" className="text-xs text-[var(--color-error)]">
                {stepError}
              </p>
            )}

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
                disabled={isCreating || !validation.valid || !contractsDeployed}
                className="btn btn-primary whitespace-nowrap flex-1"
              >
                {isCreating ? (
                  <>
                    <Loader2
                      size={18}
                      className="animate-spin"
                      aria-hidden="true"
                    />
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
