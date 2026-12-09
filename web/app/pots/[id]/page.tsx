"use client";

import React, { use, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  FileText,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { encodeFunctionData, parseAbi } from "viem";
import { PaySheetContent } from "@/components/PaySheetContent";
import { useAuth } from "@/lib/auth/useAuth";
import {
  formatChainDateTime,
  formatCountdownSeconds,
  getCycleWindowState,
  useChainTime,
} from "@/lib/chainTime";
import {
  buildLandlordInvitePath,
  buildRoommateInvitePath,
} from "@/lib/invite";
import { usePotStore } from "@/lib/pot-store";
import { computeNextActionFor } from "@/lib/pots";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  NETWORK_FEE_TEXT,
} from "@/lib/rate";
import { NEXT_ACTION_LABELS } from "@/lib/rent-params";

const POT_ACTION_ABI = parseAbi([
  "function withdraw(uint256 amount)",
  "function release(uint256 cycle)",
  "function markFailed(uint256 cycle)",
  "function claimRefund(uint256 cycle)",
]);

export default function PotDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const { user, address, signIn, sendTx } = useAuth();
  const {
    getPot,
    withdrawFromPot,
    releasePotCycle,
    markCycleFailed,
    claimCycleRefund,
  } = usePotStore();
  const chainTime = useChainTime();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [isReleasing, setIsReleasing] = useState(false);
  const [isFailing, setIsFailing] = useState(false);
  const [isClaimingRefund, setIsClaimingRefund] = useState(false);
  const [copiedType, setCopiedType] = useState<"roommate" | "landlord" | null>(
    null
  );

  const pot = getPot(id);

  if (!pot) {
    return (
      <section className="py-8 flex flex-col gap-4">
        <h1 className="page-title">Pot not found</h1>
        <p className="text-sm text-[var(--color-muted)]">
          This rent pot does not exist in the current mock session.
        </p>
        <Link href="/dashboard" className="btn btn-primary self-start">
          Back to dashboard
        </Link>
      </section>
    );
  }

  const activeCycleIdx = Math.min(
    pot.settledCycles,
    Math.max(0, pot.cycles.length - 1)
  );
  const activeCycle = pot.cycles[activeCycleIdx];
  const totalFunded = activeCycle?.totalUsdcBase ?? 0n;
  const rentAmount = pot.params.rentAmount;
  const pct =
    rentAmount > 0n
      ? Math.min(100, Number((totalFunded * 100n) / rentAmount))
      : 0;
  const isFullyFunded = totalFunded >= rentAmount;

  const windowState = activeCycle
    ? getCycleWindowState({
        dueDate: activeCycle.dueDate,
        grace: Number(pot.params.grace),
        cancelWindow: Number(pot.params.cancelWindow),
        refundAfter: Number(pot.params.refundAfter),
        fundedAt: activeCycle.fundedAt,
        nowChainTime: chainTime,
      })
    : null;

  const currentMember = address
    ? pot.members.find(
        (m) => m.address.toLowerCase() === address.toLowerCase()
      )
    : undefined;

  const myContribution = currentMember
    ? activeCycle?.contributedByAddress[currentMember.address] ?? 0n
    : 0n;

  const showCancelButton = Boolean(
    activeCycle?.status === "Open" &&
      windowState?.isCancelOpen &&
      myContribution > 0n
  );

  const failedRefundCycle = address
    ? pot.cycles.find(
        (c) =>
          c.status === "Failed" &&
          (c.contributedByAddress[address] ?? 0n) > 0n
      )
    : undefined;

  const latestReleased = [...pot.cycles]
    .reverse()
    .find((c) => c.status === "Released" && c.receiptId);

  const nextActionHint = computeNextActionFor(pot, address, chainTime);

  function openPaySheet() {
    setActionError(null);
    setIsSheetOpen(true);
    dialogRef.current?.showModal();
  }

  function closePaySheet() {
    dialogRef.current?.close();
    setIsSheetOpen(false);
  }

  async function handleWithdraw() {
    if (!pot || !currentMember || myContribution <= 0n) return;
    setActionError(null);
    setIsWithdrawing(true);
    try {
      let actingAddr = address;
      if (!user || !actingAddr) {
        await signIn(currentMember.email, "roommate");
        actingAddr = currentMember.address;
      }
      const data = encodeFunctionData({
        abi: POT_ACTION_ABI,
        functionName: "withdraw",
        args: [myContribution],
      });
      await sendTx([
        {
          to: pot.potAddress,
          data,
          label: `Withdraw ${formatInrFromUsdcBase(myContribution)}`,
        },
      ]);
      withdrawFromPot(pot.id, actingAddr, myContribution);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not withdraw funds."
      );
    } finally {
      setIsWithdrawing(false);
    }
  }

  async function handleRelease() {
    if (!pot || !activeCycle) return;
    setActionError(null);
    setIsReleasing(true);
    try {
      const data = encodeFunctionData({
        abi: POT_ACTION_ABI,
        functionName: "release",
        args: [BigInt(activeCycle.cycleIndex)],
      });
      const txHash = await sendTx([
        {
          to: pot.potAddress,
          data,
          label: `Release cycle ${activeCycle.cycleIndex + 1} rent`,
        },
      ]);
      const { receipt } = releasePotCycle(
        pot.id,
        activeCycle.cycleIndex,
        txHash
      );
      router.push(`/receipts/${receipt.id}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not release cycle."
      );
    } finally {
      setIsReleasing(false);
    }
  }

  async function handleMarkFailed() {
    if (!pot || !activeCycle) return;
    setActionError(null);
    setIsFailing(true);
    try {
      const data = encodeFunctionData({
        abi: POT_ACTION_ABI,
        functionName: "markFailed",
        args: [BigInt(activeCycle.cycleIndex)],
      });
      await sendTx([
        {
          to: pot.potAddress,
          data,
          label: `Mark cycle ${activeCycle.cycleIndex + 1} failed`,
        },
      ]);
      markCycleFailed(pot.id, activeCycle.cycleIndex);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not mark cycle failed."
      );
    } finally {
      setIsFailing(false);
    }
  }

  async function handleClaimRefund() {
    if (!pot || !failedRefundCycle || !address) return;
    setActionError(null);
    setIsClaimingRefund(true);
    try {
      const data = encodeFunctionData({
        abi: POT_ACTION_ABI,
        functionName: "claimRefund",
        args: [BigInt(failedRefundCycle.cycleIndex)],
      });
      await sendTx([
        {
          to: pot.potAddress,
          data,
          label: `Claim refund for cycle ${failedRefundCycle.cycleIndex + 1}`,
        },
      ]);
      claimCycleRefund(pot.id, failedRefundCycle.cycleIndex, address);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not claim refund."
      );
    } finally {
      setIsClaimingRefund(false);
    }
  }

  async function copyInvite(role: "roommate" | "landlord") {
    if (!pot) return;
    const path =
      role === "landlord"
        ? buildLandlordInvitePath({
            potId: pot.id,
            landlordSecret: pot.landlordSecret,
            landlordName: pot.landlordDisplayName,
            landlordSalt: pot.landlordSalt,
          })
        : buildRoommateInvitePath(pot.id, pot.joinSecret);
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "http://localhost:3000";
    try {
      await navigator.clipboard.writeText(`${origin}${path}`);
      setCopiedType(role);
      setTimeout(() => setCopiedType(null), 1800);
    } catch {
      setCopiedType(role);
    }
  }

  const releaseStatusLabel =
    pot.potStatus === "Completed"
      ? "Completed"
      : activeCycle?.status === "Failed"
      ? "Cycle failed"
      : windowState?.isDue
      ? isFullyFunded
        ? "Due now (ready to release)"
        : windowState.isRefundReady
        ? "Refund deadline passed"
        : "Due (waiting for shares)"
      : `Next release in ${formatCountdownSeconds(
          activeCycle?.dueDate ?? chainTime,
          chainTime
        )}`;

  const cancelStatusLabel = !windowState
    ? "Settled"
    : windowState.isCancelOpen
    ? `Open (${formatCountdownSeconds(
        windowState.cancelDeadline,
        chainTime
      )} left)`
    : `Closed at ${formatChainDateTime(windowState.cancelDeadline)}`;

  return (
    <section className="py-6 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/dashboard" className="btn btn-sm btn-ghost">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Dashboard</span>
        </Link>
        <div className="flex items-center gap-1.5">
          <span
            className={
              pot.potStatus === "Completed" || isFullyFunded
                ? "pill pill-green"
                : activeCycle?.status === "Failed"
                ? "pill pill-error"
                : "pill pill-accent"
            }
          >
            {pot.potStatus === "Draft"
              ? "Draft"
              : activeCycle?.status === "Failed"
              ? "Failed"
              : isFullyFunded
              ? "Funded"
              : "Funding"}
          </span>
          {windowState?.isLate && (
            <span className="pill pill-error">Late after grace</span>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <h1 className="page-title">{pot.name}</h1>
        <p className="text-sm text-[var(--color-muted)]">{pot.addressLine}</p>
      </div>

      <div className="entry">
        <div className="entry-head flex items-baseline justify-between gap-3">
          <div>
            <span className="text-xs opacity-80 block">
              Cycle {activeCycleIdx + 1} of {String(pot.params.cycles)}
            </span>
            <span className="num text-2xl font-semibold">
              {formatInrFromUsdcBase(totalFunded)} of{" "}
              {formatInrFromUsdcBase(rentAmount)}
            </span>
          </div>
          <span className="num text-xs opacity-85">
            {formatUsdcBase(totalFunded)} of {formatUsdcBase(rentAmount)}
          </span>
        </div>

        <div className="p-5 flex flex-col gap-4">
          <div
            className="h-2.5 w-full rounded-[var(--radius-pill)] bg-[var(--color-paper-3)] overflow-hidden"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Cycle funding progress"
          >
            <div
              className="h-full w-full transition-transform duration-200"
              style={{
                transform: `scaleX(${pct / 100})`,
                transformOrigin: "left",
                backgroundColor:
                  pct >= 100 ? "var(--color-green)" : "var(--color-accent)",
              }}
            />
          </div>

          <div className="ruled text-sm">
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Release timer</span>
              <span className="inline-flex items-center gap-1.5 num font-medium">
                <Clock size={14} aria-hidden="true" />
                <span>{releaseStatusLabel}</span>
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Cancel window</span>
              <span className="num text-[var(--color-ink-2)]">
                {cancelStatusLabel}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Landlord</span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span>{pot.landlordDisplayName}</span>
                {pot.landlordEmailVerified && (
                  <ShieldCheck
                    size={15}
                    className="text-[var(--color-green)]"
                    aria-hidden="true"
                  />
                )}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Deposit escrow</span>
              <Link
                href={`/pots/${pot.id}/deposit`}
                className="num underline font-medium"
              >
                {formatInrFromUsdcBase(pot.params.depositAmount)} ({pot.escrow.status})
              </Link>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Next action hint</span>
              <span className="pill">{NEXT_ACTION_LABELS[nextActionHint]}</span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Fee policy</span>
              <span className="num font-medium text-[var(--color-green)]">
                {NETWORK_FEE_TEXT}
              </span>
            </div>
          </div>

          {windowState?.isLate && (
            <div className="p-3 rounded-[var(--radius-pill)] bg-[var(--color-accent-soft)] flex items-start gap-2.5 text-sm text-[var(--color-ink)]">
              <AlertTriangle
                size={16}
                className="shrink-0 mt-0.5 text-[var(--color-error)]"
                aria-hidden="true"
              />
              <span>
                Cycle funded strictly after the grace deadline (
                {formatChainDateTime(windowState.graceDeadline)}). Its release
                receipt carries the late flag.
              </span>
            </div>
          )}

          {actionError && (
            <p
              role="alert"
              className="p-3 rounded-[var(--radius-pill)] text-sm bg-[var(--color-accent-soft)] text-[var(--color-error)]"
            >
              {actionError}
            </p>
          )}

          <div className="flex flex-col gap-2.5">
            {pot.potStatus === "Active" &&
              activeCycle?.status === "Open" &&
              !isFullyFunded &&
              !windowState?.isContributionExpired && (
                <button
                  type="button"
                  onClick={openPaySheet}
                  className="btn btn-primary w-full"
                >
                  Pay share
                </button>
              )}

            {pot.potStatus === "Active" &&
              activeCycle?.status === "Open" &&
              isFullyFunded &&
              windowState?.isDue && (
                <button
                  type="button"
                  onClick={handleRelease}
                  disabled={isReleasing}
                  className="btn btn-primary whitespace-nowrap w-full"
                >
                  {isReleasing ? (
                    <>
                      <Loader2
                        size={18}
                        className="animate-spin"
                        aria-hidden="true"
                      />
                      <span>Releasing rent</span>
                    </>
                  ) : (
                    <span>Trigger release to {pot.landlordDisplayName}</span>
                  )}
                </button>
              )}

            {pot.potStatus === "Active" &&
              activeCycle?.status === "Open" &&
              !isFullyFunded &&
              windowState?.isRefundReady && (
                <button
                  type="button"
                  onClick={handleMarkFailed}
                  disabled={isFailing}
                  className="btn btn-primary whitespace-nowrap w-full"
                >
                  {isFailing ? "Marking failed" : "Mark cycle failed"}
                </button>
              )}

            {failedRefundCycle && (
              <button
                type="button"
                onClick={handleClaimRefund}
                disabled={isClaimingRefund}
                className="btn btn-primary whitespace-nowrap w-full"
              >
                {isClaimingRefund
                  ? "Claiming refund"
                  : `Claim cycle ${failedRefundCycle.cycleIndex + 1} refund`}
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              {showCancelButton ? (
                <button
                  type="button"
                  onClick={handleWithdraw}
                  disabled={isWithdrawing}
                  className="btn btn-sm"
                >
                  {isWithdrawing ? "Withdrawing" : "Cancel share"}
                </button>
              ) : (
                <Link href={`/pots/${pot.id}/deposit`} className="btn btn-sm">
                  Deposit escrow
                </Link>
              )}

              {latestReleased?.receiptId ? (
                <Link
                  href={`/receipts/${latestReleased.receiptId}`}
                  className="btn btn-sm"
                >
                  <FileText size={15} aria-hidden="true" />
                  <span>Receipt</span>
                </Link>
              ) : (
                <Link href={`/pots/${pot.id}/pay`} className="btn btn-sm">
                  Open pay page
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="members-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="members-heading" className="section-heading">
            Roommate ledger
          </h2>
          <span className="num text-xs text-[var(--color-muted)]">
            {pot.members.length} of {String(pot.params.memberTarget)} joined
          </span>
        </div>

        <div className="ruled">
          {pot.members.map((member) => {
            const isYou =
              address &&
              member.address.toLowerCase() === address.toLowerCase();
            const memberPaid =
              activeCycle?.contributedByAddress[member.address] ?? 0n;
            const statusText =
              activeCycle?.status === "Failed"
                ? (activeCycle.refundedByAddress[member.address] ?? 0n) > 0n
                  ? "Refunded"
                  : memberPaid > 0n
                  ? "Refundable"
                  : "Unpaid"
                : memberPaid >= member.shareUsdcBase
                ? "Paid"
                : memberPaid > 0n
                ? "Partial"
                : "Pending";

            const memberPillClass =
              statusText === "Paid" || statusText === "Refunded"
                ? "pill pill-green"
                : statusText === "Partial" || statusText === "Refundable"
                ? "pill pill-accent"
                : "pill";

            return (
              <div
                key={member.id}
                className="py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-[var(--color-ink)] truncate">
                      {member.name}
                    </span>
                    {isYou && <span className="pill">You</span>}
                    {member.memberIndex === 1 && (
                      <span className="pill">Creator</span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--color-muted)] mt-0.5 num">
                    {member.paidAtTs
                      ? `Funded ${formatChainDateTime(member.paidAtTs)}`
                      : "Awaiting payment"}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <div className="num text-sm font-medium text-[var(--color-ink)]">
                      {formatInrFromUsdcBase(memberPaid)}
                    </div>
                    <div className="num text-xs text-[var(--color-muted)]">
                      of {formatInrFromUsdcBase(member.shareUsdcBase)}
                    </div>
                  </div>
                  <span className={memberPillClass}>{statusText}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <details className="entry p-4">
        <summary className="text-sm font-medium cursor-pointer text-[var(--color-ink)]">
          Invite links and on-chain hashes
        </summary>
        <div className="mt-4 flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-medium text-[var(--color-ink)]">
                Roommate invite hash
              </div>
              <div className="num text-[var(--color-muted)] truncate max-w-[240px]">
                {pot.params.joinCodeHash}
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyInvite("roommate")}
              className="btn btn-sm shrink-0"
            >
              {copiedType === "roommate" ? (
                <>
                  <Check size={14} aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={14} aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>

          <div className="pt-3 border-t border-[var(--color-rule)] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-medium text-[var(--color-ink)]">
                Landlord invite hash
              </div>
              <div className="num text-[var(--color-muted)] truncate max-w-[240px]">
                {pot.params.landlordCodeHash}
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyInvite("landlord")}
              className="btn btn-sm shrink-0"
            >
              {copiedType === "landlord" ? (
                <>
                  <Check size={14} aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={14} aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </details>

      <dialog
        ref={dialogRef}
        className="pay-dialog"
        aria-labelledby="pay-sheet-title"
        onClose={() => setIsSheetOpen(false)}
        onClick={(e) => {
          if (e.target === dialogRef.current) {
            closePaySheet();
          }
        }}
      >
        {isSheetOpen && (
          <PaySheetContent pot={pot} onClose={closePaySheet} />
        )}
      </dialog>
    </section>
  );
}
