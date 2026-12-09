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
import { PaySheetContent } from "@/components/PaySheetContent";
import { useAuth } from "@/lib/auth/useAuth";
import { getActiveChainKey } from "@/lib/chains";
import { usePotStore } from "@/lib/pot-store";
import {
  formatInr,
  formatUsdc,
  inrToUsdc,
  NETWORK_FEE_TEXT,
} from "@/lib/rate";

export default function PotDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const { user, signIn, sendTx } = useAuth();
  const { getPot, withdrawFromPot, releasePotCycle } = usePotStore();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [isReleasing, setIsReleasing] = useState(false);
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

  const totalFunded = pot.members.reduce((sum, m) => sum + m.contributedInr, 0);
  const pct = Math.min(
    100,
    Math.round((totalFunded / Math.max(1, pot.rentInr)) * 100)
  );
  const isFullyFunded = totalFunded >= pot.rentInr;

  const currentMember = user
    ? pot.members.find(
        (m) =>
          m.email.toLowerCase() === user.email.toLowerCase() || m.id === user.id
      )
    : undefined;

  const hasContribution = Boolean(
    currentMember && currentMember.contributedInr > 0
  );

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
    if (!pot) return;
    setActionError(null);
    setIsWithdrawing(true);
    try {
      const actingUser =
        user ?? (await signIn("arjun@potpay.example", "roommate"));
      await sendTx({
        label: `Withdraw contribution from ${pot.name}`,
      });
      withdrawFromPot(pot.id, actingUser);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not withdraw funds."
      );
    } finally {
      setIsWithdrawing(false);
    }
  }

  async function handleRelease() {
    if (!pot) return;
    setActionError(null);
    setIsReleasing(true);
    try {
      const tx = await sendTx({
        label: `Release rent for ${pot.name}`,
        amountInr: pot.rentInr,
      });
      const chainLabel =
        getActiveChainKey() === "base-sepolia" ? "Base Sepolia" : "Anvil (Local)";
      const { receipt } = releasePotCycle(
        pot.id,
        tx.txRef,
        tx.explorerUrl,
        chainLabel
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

  async function copyInvite(role: "roommate" | "landlord") {
    if (!pot) return;
    const code =
      role === "landlord" ? pot.landlordInviteCode : pot.roommateInviteCode;
    const path = `/join?pot=${encodeURIComponent(pot.id)}&role=${role}&code=${encodeURIComponent(code)}`;
    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
    try {
      await navigator.clipboard.writeText(`${origin}${path}`);
      setCopiedType(role);
      setTimeout(() => setCopiedType(null), 1800);
    } catch {
      setCopiedType(role);
    }
  }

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
              pot.cycleStatus === "Released" || pot.cycleStatus === "Funded"
                ? "pill pill-green"
                : "pill pill-accent"
            }
          >
            {pot.cycleStatus === "Open" ? "Funding" : pot.cycleStatus}
          </span>
          {pot.lateFlag && (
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
              Cycle {pot.cycleNumber} of {pot.totalCycles}
            </span>
            <span className="num text-2xl font-semibold">
              {formatInr(totalFunded)} of {formatInr(pot.rentInr)}
            </span>
          </div>
          <span className="num text-xs opacity-85">
            {formatUsdc(inrToUsdc(totalFunded))} of{" "}
            {formatUsdc(inrToUsdc(pot.rentInr))}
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
                <span>{pot.countdownLabel}</span>
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Cancel window</span>
              <span className="num text-[var(--color-ink-2)]">
                {pot.cancelWindowLabel}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Landlord</span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span>{pot.landlordName}</span>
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
              <span className="num">{formatInr(pot.depositInr)} held</span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-3">
              <span className="text-[var(--color-muted)]">Fee policy</span>
              <span className="num font-medium text-[var(--color-green)]">
                {NETWORK_FEE_TEXT}
              </span>
            </div>
          </div>

          {pot.lateFlag && (
            <div className="p-3 rounded-[var(--radius-pill)] bg-[var(--color-accent-soft)] flex items-start gap-2.5 text-sm text-[var(--color-ink)]">
              <AlertTriangle
                size={16}
                className="shrink-0 mt-0.5 text-[var(--color-error)]"
                aria-hidden="true"
              />
              <span>
                Last share landed after the grace period ({pot.graceLabel}). The cycle receipt carries the late flag.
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
            {pot.cycleStatus !== "Released" && !isFullyFunded && (
              <button
                type="button"
                onClick={openPaySheet}
                className="btn btn-primary w-full"
              >
                Pay share
              </button>
            )}

            {isFullyFunded && pot.cycleStatus !== "Released" && (
              <button
                type="button"
                onClick={handleRelease}
                disabled={isReleasing}
                className="btn btn-primary whitespace-nowrap w-full"
              >
                {isReleasing ? (
                  <>
                    <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                    <span>Releasing rent</span>
                  </>
                ) : (
                  <span>Trigger release to {pot.landlordName}</span>
                )}
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              {pot.cycleStatus !== "Released" ? (
                <button
                  type="button"
                  onClick={handleWithdraw}
                  disabled={!pot.cancelOpen || !hasContribution || isWithdrawing}
                  className="btn btn-sm"
                  title={
                    !pot.cancelOpen
                      ? "Cancel window closed for this cycle"
                      : !hasContribution
                      ? "No active contribution to withdraw"
                      : "Withdraw your own contribution"
                  }
                >
                  {isWithdrawing ? "Withdrawing" : "Cancel share"}
                </button>
              ) : (
                <Link href={`/pots/${pot.id}/pay`} className="btn btn-sm">
                  Pay sheet
                </Link>
              )}

              {pot.latestReceiptId ? (
                <Link
                  href={`/receipts/${pot.latestReceiptId}`}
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
            {pot.members.length} of {pot.memberTarget} joined
          </span>
        </div>

        <div className="ruled">
          {pot.members.map((member) => {
            const isYou =
              user &&
              (member.email.toLowerCase() === user.email.toLowerCase() ||
                member.id === user.id);

            const memberPillClass =
              member.status === "Paid"
                ? "pill pill-green"
                : member.status === "Partial"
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
                  </div>
                  <div className="text-xs text-[var(--color-muted)] mt-0.5">
                    {member.paidAtLabel
                      ? `Funded ${member.paidAtLabel}`
                      : "Awaiting payment"}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <div className="num text-sm font-medium text-[var(--color-ink)]">
                      {formatInr(member.contributedInr)}
                    </div>
                    <div className="num text-xs text-[var(--color-muted)]">
                      of {formatInr(member.shareInr)}
                    </div>
                  </div>
                  <span className={memberPillClass}>{member.status}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <details className="entry p-4">
        <summary className="text-sm font-medium cursor-pointer text-[var(--color-ink)]">
          Invite codes and links
        </summary>
        <div className="mt-4 flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-medium text-[var(--color-ink)]">
                Roommate code
              </div>
              <div className="num text-[var(--color-muted)]">
                {pot.roommateInviteCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyInvite("roommate")}
              className="btn btn-sm"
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
            <div>
              <div className="font-medium text-[var(--color-ink)]">
                Landlord code
              </div>
              <div className="num text-[var(--color-muted)]">
                {pot.landlordInviteCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyInvite("landlord")}
              className="btn btn-sm"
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
