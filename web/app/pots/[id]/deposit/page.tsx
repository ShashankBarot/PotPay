"use client";

import React, { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, ShieldAlert } from "lucide-react";
import { encodeFunctionData, parseAbi } from "viem";
import { useAuth } from "@/lib/auth/useAuth";
import {
  formatChainDateTime,
  formatCountdownSeconds,
  useChainTime,
} from "@/lib/chainTime";
import { getDeploymentConfig } from "@/lib/deployments";
import { hashReasonNote } from "@/lib/invite";
import type { DepositStatus } from "@/lib/mock-data";
import { usePotStore } from "@/lib/pot-store";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  inrToUsdcBase,
  shareOfBaseUnits,
  usdcBaseToInr,
} from "@/lib/rate";

const ESCROW_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function deposit()",
  "function proposeDeduction(uint256 amount, bytes32 reasonHash)",
  "function claimFullRefund()",
  "function dispute()",
  "function finalize()",
  "function resolve(uint256 amountToLandlord)",
  "function claimTimeoutRefund()",
  "function claimRefund()",
]);

const STATUS_STAGES: DepositStatus[] = [
  "Held",
  "Proposed",
  "Disputed",
  "Settled",
];

export default function DepositEscrowPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { user, address, sendTx } = useAuth();
  const {
    getPot,
    depositToEscrow,
    proposeEscrowDeduction,
    claimEscrowFullRefund,
    disputeEscrow,
    finalizeEscrow,
    resolveEscrow,
    claimEscrowTimeoutRefund,
    claimEscrowRefund,
  } = usePotStore();
  const chainTime = useChainTime();

  const pot = getPot(id);

  const [deductInrInput, setDeductInrInput] = useState("4000");
  const [reasonNote, setReasonNote] = useState(
    "Hallway repainting after move-out"
  );
  const [resolveInrInput, setResolveInrInput] = useState("2000");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!pot) {
    return (
      <section className="py-8 flex flex-col gap-4">
        <h1 className="page-title">Pot not found</h1>
        <Link href="/dashboard" className="btn btn-primary self-start">
          Back to dashboard
        </Link>
      </section>
    );
  }

  const escrow = pot.escrow;
  const deployment = getDeploymentConfig();
  const isLandlord =
    Boolean(address) &&
    pot.landlordAddress?.toLowerCase() === address?.toLowerCase();
  const isMediator =
    Boolean(address) &&
    pot.params.mediator.toLowerCase() === address?.toLowerCase();
  const member = address
    ? pot.members.find((m) => m.address.toLowerCase() === address.toLowerCase())
    : undefined;

  const memberDepositShare = member
    ? shareOfBaseUnits(
        pot.params.depositAmount,
        pot.params.memberTarget,
        member.memberIndex
      )
    : 0n;
  const memberHasDeposited = member
    ? Boolean(escrow.hasDeposited[member.address])
    : false;
  const memberRefundEntitlement = member
    ? escrow.refundEntitlementByAddress[member.address] ?? 0n
    : 0n;
  const memberRefundClaimed = member
    ? Boolean(escrow.refundClaimedByAddress[member.address])
    : false;

  const allDepositsComplete =
    pot.members.length === Number(pot.params.memberTarget) &&
    escrow.totalDeposited === pot.params.depositAmount &&
    pot.members.every((m) => Boolean(escrow.hasDeposited[m.address]));

  const claimDeadline = escrow.leaseEnd + Number(pot.params.claimWindow);
  const disputeDeadline =
    escrow.proposedAt > 0
      ? escrow.proposedAt + Number(pot.params.disputeWindow)
      : 0;
  const mediatorDeadline =
    escrow.disputedAt > 0
      ? escrow.disputedAt + Number(pot.params.mediatorTimeout)
      : 0;

  // Browser-hashed note preview (only bytes32 goes on-chain)
  const previewReasonHash = hashReasonNote(reasonNote || "Move-out inspection");

  async function runAction(label: string, fn: () => Promise<void>) {
    setErrorMsg(null);
    setBusyAction(label);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeposit() {
    if (!pot || !member || !address) return;
    await runAction("deposit", async () => {
      const approveData = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: "approve",
        args: [escrow.escrowAddress, memberDepositShare],
      });
      const depositData = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: "deposit",
      });
      await sendTx([
        {
          to: deployment.mockUsdc,
          data: approveData,
          label: "Approve deposit share",
        },
        {
          to: escrow.escrowAddress,
          data: depositData,
          label: "Deposit security share",
        },
      ]);
      depositToEscrow(pot.id, address);
    });
  }

  async function handlePropose(e: React.FormEvent) {
    e.preventDefault();
    if (!pot || !address) return;
    await runAction("propose", async () => {
      const amountBase = inrToUsdcBase(deductInrInput);
      const rHash = hashReasonNote(reasonNote || "Move-out inspection");
      const data = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: "proposeDeduction",
        args: [amountBase, rHash],
      });
      await sendTx([
        {
          to: escrow.escrowAddress,
          data,
          label: "Propose deposit deduction",
        },
      ]);
      proposeEscrowDeduction(pot.id, address, amountBase, reasonNote);
    });
  }

  async function handleClaimFullRefund() {
    if (!pot || !address) return;
    await runAction("fullRefund", async () => {
      const data = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: "claimFullRefund",
      });
      await sendTx([
        {
          to: escrow.escrowAddress,
          data,
          label: "Trigger full deposit refund",
        },
      ]);
      claimEscrowFullRefund(pot.id, address);
    });
  }

  async function handleDispute() {
    if (!pot || !address) return;
    await runAction("dispute", async () => {
      const data = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: "dispute",
      });
      await sendTx([
        {
          to: escrow.escrowAddress,
          data,
          label: "Dispute proposed deduction",
        },
      ]);
      disputeEscrow(pot.id, address);
    });
  }

  async function handleFinalize() {
    if (!pot) return;
    await runAction("finalize", async () => {
      const data = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: "finalize",
      });
      await sendTx([
        {
          to: escrow.escrowAddress,
          data,
          label: "Finalize deposit settlement",
        },
      ]);
      finalizeEscrow(pot.id);
    });
  }

  async function handleResolve(e: React.FormEvent) {
    e.preventDefault();
    if (!pot || !address) return;
    await runAction("resolve", async () => {
      const amountBase = inrToUsdcBase(resolveInrInput);
      const data = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: "resolve",
        args: [amountBase],
      });
      await sendTx([
        {
          to: escrow.escrowAddress,
          data,
          label: "Mediator resolve deposit dispute",
        },
      ]);
      resolveEscrow(pot.id, address, amountBase);
    });
  }

  async function handleTimeoutRefund() {
    if (!pot) return;
    await runAction("timeoutRefund", async () => {
      const data = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: "claimTimeoutRefund",
      });
      await sendTx([
        {
          to: escrow.escrowAddress,
          data,
          label: "Claim mediator timeout refund",
        },
      ]);
      claimEscrowTimeoutRefund(pot.id);
    });
  }

  async function handlePullRefund() {
    if (!pot || !address) return;
    await runAction("pullRefund", async () => {
      const data = encodeFunctionData({
        abi: ESCROW_ABI,
        functionName: "claimRefund",
      });
      await sendTx([
        {
          to: escrow.escrowAddress,
          data,
          label: "Pull my deposit refund",
        },
      ]);
      claimEscrowRefund(pot.id, address);
    });
  }

  return (
    <section className="py-6 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <Link href={`/pots/${pot.id}`} className="btn btn-sm btn-ghost">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to pot</span>
        </Link>
        <span
          className={
            escrow.status === "Settled"
              ? "pill pill-green"
              : escrow.status === "Disputed"
              ? "pill pill-error"
              : "pill pill-accent"
          }
        >
          {escrow.status}
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <h1 className="page-title">Deposit escrow</h1>
        <p className="text-sm text-[var(--color-muted)]">
          {pot.name} ({user ? `Acting as ${user.name}` : "Preview mode"})
        </p>
      </div>

      <div
        className="grid grid-cols-4 gap-1.5"
        role="group"
        aria-label="Deposit escrow state machine"
      >
        {STATUS_STAGES.map((stage) => {
          const isCurrent = escrow.status === stage;
          const stageIdx = STATUS_STAGES.indexOf(stage);
          const currentIdx = STATUS_STAGES.indexOf(escrow.status);
          const reached = stageIdx <= currentIdx;
          return (
            <div
              key={stage}
              className="p-2 text-center rounded-[var(--radius-pill)] text-xs font-medium border"
              style={{
                backgroundColor: isCurrent
                  ? "var(--color-accent)"
                  : reached
                  ? "var(--color-green-soft)"
                  : "var(--color-paper-2)",
                color: isCurrent
                  ? "var(--color-accent-ink)"
                  : reached
                  ? "var(--color-green)"
                  : "var(--color-muted)",
                borderColor: "var(--color-rule)",
              }}
            >
              {stage}
            </div>
          );
        })}
      </div>

      <div className="entry">
        <div className="entry-head flex items-baseline justify-between gap-3">
          <div>
            <span className="text-xs opacity-80 block">Total held in escrow</span>
            <span className="num text-2xl font-semibold">
              {formatInrFromUsdcBase(escrow.totalDeposited)} of{" "}
              {formatInrFromUsdcBase(pot.params.depositAmount)}
            </span>
          </div>
          <span className="num text-xs opacity-85">
            {formatUsdcBase(escrow.totalDeposited)}
          </span>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <div className="ruled text-sm">
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Lease end</span>
              <span className="num">
                {formatChainDateTime(escrow.leaseEnd)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">
                Landlord claim window
              </span>
              <span className="num">
                {chainTime <= escrow.leaseEnd
                  ? "Opens after lease end"
                  : chainTime <= claimDeadline
                  ? `Closes in ${formatCountdownSeconds(
                      claimDeadline,
                      chainTime
                    )}`
                  : "Expired"}
              </span>
            </div>
            {escrow.proposedAt > 0 && (
              <>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[var(--color-muted)]">
                    Proposed deduction
                  </span>
                  <span className="num font-medium">
                    {formatInrFromUsdcBase(escrow.proposedAmount)}
                  </span>
                </div>
                <div className="py-2.5 flex flex-col gap-1">
                  <span className="text-[var(--color-muted)]">
                    On-chain reasonHash (note stays off-chain)
                  </span>
                  <span className="num text-xs text-[var(--color-ink-2)] break-all">
                    {escrow.reasonHash}
                  </span>
                  {escrow.reasonNoteLocal && (
                    <span className="text-xs text-[var(--color-muted)]">
                      Local note: {escrow.reasonNoteLocal}
                    </span>
                  )}
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[var(--color-muted)]">
                    Dispute window
                  </span>
                  <span className="num">
                    {chainTime <= disputeDeadline
                      ? `Open (${formatCountdownSeconds(
                          disputeDeadline,
                          chainTime
                        )} left)`
                      : "Closed"}
                  </span>
                </div>
              </>
            )}
            {escrow.disputedAt > 0 && (
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-[var(--color-muted)]">
                  Mediator timeout
                </span>
                <span className="num">
                  {chainTime < mediatorDeadline
                    ? `${formatCountdownSeconds(
                        mediatorDeadline,
                        chainTime
                      )} remaining`
                    : "Timed out (full tenant refund)"}
                </span>
              </div>
            )}
            {escrow.status === "Settled" && (
              <>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[var(--color-muted)]">
                    Settled to landlord
                  </span>
                  <span className="num font-medium">
                    {formatInrFromUsdcBase(escrow.amountToLandlord)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[var(--color-muted)]">
                    Total tenant refund pool
                  </span>
                  <span className="num font-medium text-[var(--color-green)]">
                    {formatInrFromUsdcBase(escrow.totalRefundEntitlement)}
                  </span>
                </div>
              </>
            )}
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="p-3 rounded-[var(--radius-pill)] text-sm bg-[var(--color-accent-soft)] text-[var(--color-error)]"
            >
              {errorMsg}
            </p>
          )}

          {/* Tenant Deposit Action */}
          {member &&
            !memberHasDeposited &&
            chainTime <= escrow.leaseEnd &&
            escrow.status === "Held" && (
              <button
                type="button"
                onClick={handleDeposit}
                disabled={busyAction !== null}
                className="btn btn-primary w-full"
              >
                {busyAction === "deposit" ? (
                  <>
                    <Loader2
                      size={16}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                    <span>Depositing share</span>
                  </>
                ) : (
                  <span>
                    Deposit my share ({formatInrFromUsdcBase(memberDepositShare)}
                    )
                  </span>
                )}
              </button>
            )}

          {/* Landlord Propose Deduction */}
          {isLandlord &&
            escrow.status === "Held" &&
            chainTime > escrow.leaseEnd &&
            chainTime <= claimDeadline && (
              <form
                onSubmit={handlePropose}
                className="pt-4 border-t border-[var(--color-rule)] flex flex-col gap-3"
              >
                <h2 className="text-sm font-medium">
                  Propose move-out deduction
                </h2>
                {!allDepositsComplete && (
                  <p className="text-xs text-[var(--color-error)]">
                    Deduction requires all tenant deposit shares to be complete
                    at lease end.
                  </p>
                )}
                <div className="field-wrap">
                  <div className="field-box">
                    <label htmlFor="deduct-inr" className="field-label">
                      Deduction amount in rupees (max{" "}
                      {Math.round(usdcBaseToInr(escrow.totalDeposited))})
                    </label>
                    <input
                      id="deduct-inr"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={deductInrInput}
                      onChange={(e) => setDeductInrInput(e.target.value)}
                      className="field-input field-input-mono"
                    />
                  </div>
                </div>
                <div className="field-wrap">
                  <div className="field-box">
                    <label htmlFor="reason-note" className="field-label">
                      Reason note (hashed in browser)
                    </label>
                    <input
                      id="reason-note"
                      type="text"
                      value={reasonNote}
                      onChange={(e) => setReasonNote(e.target.value)}
                      className="field-input"
                    />
                  </div>
                  <p className="field-helper num truncate">
                    On-chain reasonHash: {previewReasonHash}
                  </p>
                </div>
                <button
                  type="submit"
                  disabled={busyAction !== null || !allDepositsComplete}
                  className="btn btn-primary w-full"
                >
                  {busyAction === "propose"
                    ? "Submitting proposal"
                    : "Propose deduction"}
                </button>
              </form>
            )}

          {/* Tenant Full Refund Trigger when claim window elapsed with no proposal */}
          {member &&
            escrow.status === "Held" &&
            chainTime > claimDeadline && (
              <button
                type="button"
                onClick={handleClaimFullRefund}
                disabled={busyAction !== null}
                className="btn btn-primary w-full"
              >
                {busyAction === "fullRefund"
                  ? "Settling full refund"
                  : "Settle full deposit refund"}
              </button>
            )}

          {/* Proposed State Actions: Dispute or Finalize */}
          {escrow.status === "Proposed" && (
            <div className="flex flex-col gap-2">
              {member && chainTime <= disputeDeadline && (
                <button
                  type="button"
                  onClick={handleDispute}
                  disabled={busyAction !== null}
                  className="btn btn-primary w-full"
                >
                  <ShieldAlert size={16} aria-hidden="true" />
                  <span>
                    {busyAction === "dispute"
                      ? "Filing dispute"
                      : "Dispute deduction"}
                  </span>
                </button>
              )}
              {chainTime > disputeDeadline && (
                <button
                  type="button"
                  onClick={handleFinalize}
                  disabled={busyAction !== null}
                  className="btn btn-primary w-full"
                >
                  {busyAction === "finalize"
                    ? "Finalizing settlement"
                    : "Finalize deduction"}
                </button>
              )}
            </div>
          )}

          {/* Disputed State Actions: Mediator Resolve or Timeout Refund */}
          {escrow.status === "Disputed" && (
            <div className="flex flex-col gap-3">
              {isMediator && chainTime < mediatorDeadline && (
                <form
                  onSubmit={handleResolve}
                  className="pt-4 border-t border-[var(--color-rule)] flex flex-col gap-3"
                >
                  <h2 className="text-sm font-medium">
                    Mediator resolution (strictly before timeout)
                  </h2>
                  <div className="field-wrap">
                    <div className="field-box">
                      <label htmlFor="resolve-inr" className="field-label">
                        Award to landlord in rupees
                      </label>
                      <input
                        id="resolve-inr"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={resolveInrInput}
                        onChange={(e) => setResolveInrInput(e.target.value)}
                        className="field-input field-input-mono"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="btn btn-primary w-full"
                  >
                    {busyAction === "resolve"
                      ? "Resolving dispute"
                      : "Resolve dispute"}
                  </button>
                </form>
              )}

              {chainTime >= mediatorDeadline && (
                <button
                  type="button"
                  onClick={handleTimeoutRefund}
                  disabled={busyAction !== null}
                  className="btn btn-primary w-full"
                >
                  {busyAction === "timeoutRefund"
                    ? "Triggering timeout refund"
                    : "Claim timeout full refund"}
                </button>
              )}
            </div>
          )}

          {/* Settled State: Each Tenant Pulls Own Refund */}
          {escrow.status === "Settled" && member && (
            <button
              type="button"
              onClick={handlePullRefund}
              disabled={
                busyAction !== null ||
                memberRefundClaimed ||
                memberRefundEntitlement <= 0n
              }
              className="btn btn-primary w-full"
            >
              {memberRefundClaimed
                ? "Your refund has been claimed"
                : busyAction === "pullRefund"
                ? "Claiming refund"
                : `Pull my refund (${formatInrFromUsdcBase(
                    memberRefundEntitlement
                  )})`}
            </button>
          )}
        </div>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="tenant-escrow-heading">
        <h2 id="tenant-escrow-heading" className="section-heading">
          Tenant deposit shares (pull-based)
        </h2>

        <div className="ruled">
          {pot.members.map((m) => {
            const share = shareOfBaseUnits(
              pot.params.depositAmount,
              pot.params.memberTarget,
              m.memberIndex
            );
            const deposited = escrow.depositedByAddress[m.address] ?? 0n;
            const entitlement = escrow.refundEntitlementByAddress[m.address] ?? 0n;
            const claimed = Boolean(escrow.refundClaimedByAddress[m.address]);
            return (
              <div
                key={m.id}
                className="py-3 flex items-center justify-between gap-3 text-sm"
              >
                <div>
                  <span className="font-medium block">{m.name}</span>
                  <span className="num text-xs text-[var(--color-muted)]">
                    Deposited {formatInrFromUsdcBase(deposited)} of{" "}
                    {formatInrFromUsdcBase(share)}
                  </span>
                </div>
                <div className="text-right">
                  {escrow.status === "Settled" ? (
                    <>
                      <span className="num font-medium block">
                        Refund {formatInrFromUsdcBase(entitlement)}
                      </span>
                      <span
                        className={
                          claimed ? "pill pill-green" : "pill pill-accent"
                        }
                      >
                        {claimed ? "Claimed" : "Ready to pull"}
                      </span>
                    </>
                  ) : (
                    <span
                      className={
                        escrow.hasDeposited[m.address]
                          ? "pill pill-green"
                          : "pill"
                      }
                    >
                      {escrow.hasDeposited[m.address] ? "Deposited" : "Pending"}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </section>
  );
}
