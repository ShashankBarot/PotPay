"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Clock,
  FileText,
  Link2,
  Plus,
  RefreshCw,
} from "lucide-react";
import { FaucetButton } from "@/components/FaucetButton";
import { useAuth } from "@/lib/auth/useAuth";
import {
  formatCountdownSeconds,
  getCycleWindowState,
  useChainTime,
} from "@/lib/chainTime";
import { getDeploymentConfig } from "@/lib/deployments";
import { usePotStore } from "@/lib/pot-store";
import type { RentPotRecord } from "@/lib/pot-types";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  NETWORK_FEE_TEXT,
} from "@/lib/rate";
import { NextAction } from "@/lib/rent-params";

function getActionCta(pot: RentPotRecord, userAddress: `0x${string}` | null) {
  const hint = pot.nextAction;
  const currentCycle = pot.cycles[pot.settledCycles];
  const latestReleased = [...pot.cycles]
    .reverse()
    .find((c) => c.status === "Released" && c.receiptId);

  if (hint === NextAction.Contribute) {
    const member = userAddress
      ? pot.members.find(
          (m) => m.address.toLowerCase() === userAddress.toLowerCase()
        )
      : undefined;
    const paid = member
      ? currentCycle?.contributedByAddress[member.address] ?? 0n
      : 0n;
    const owed =
      member && member.shareUsdcBase > paid ? member.shareUsdcBase - paid : 0n;
    return {
      label: owed > 0n ? `Pay ${formatInrFromUsdcBase(owed)}` : "Pay share",
      href: `/pots/${pot.id}/pay`,
      primary: true,
    };
  }
  if (hint === NextAction.TriggerRelease) {
    return {
      label: "Trigger release",
      href: `/pots/${pot.id}`,
      primary: true,
    };
  }
  if (hint === NextAction.ClaimRefund) {
    return {
      label: "Claim refund",
      href: `/pots/${pot.id}`,
      primary: true,
    };
  }
  if (latestReleased?.receiptId) {
    return {
      label: "View receipt",
      href: `/receipts/${latestReleased.receiptId}`,
      primary: false,
    };
  }
  return {
    label: "Open pot",
    href: `/pots/${pot.id}`,
    primary: false,
  };
}

function DashboardContent() {
  const { user, address } = useAuth();
  const {
    pots,
    receipts,
    contractsDeployed,
    rpcReachable,
    isLoading,
    loadError,
    refreshPots,
  } = usePotStore();
  const chainTime = useChainTime();
  const searchParams = useSearchParams();
  const stateOverride = searchParams.get("state");
  const deployment = getDeploymentConfig();

  if (stateOverride === "loading" || (isLoading && pots.length === 0)) {
    return (
      <section className="py-6 flex flex-col gap-6" aria-busy="true">
        <div className="flex items-center justify-between gap-4">
          <div className="skeleton-bar h-8 w-40" />
          <div className="skeleton-bar h-12 w-32" />
        </div>
        <div className="entry p-5 flex flex-col gap-4">
          <div className="skeleton-bar h-6 w-48" />
          <div className="skeleton-bar h-4 w-64" />
          <div className="skeleton-bar h-3 w-full" />
          <div className="skeleton-bar h-12 w-full" />
        </div>
      </section>
    );
  }

  if (stateOverride === "error" || !rpcReachable || loadError) {
    return (
      <section className="py-6 flex flex-col gap-6">
        <div className="entry p-6 flex flex-col gap-4">
          <div className="flex items-center gap-2 text-[var(--color-error)]">
            <AlertCircle size={20} aria-hidden="true" />
            <h1 className="section-heading">Could not reach Anvil RPC</h1>
          </div>
          <p className="text-sm text-[var(--color-ink-2)]">
            {loadError ??
              "Start a local Anvil node at http://127.0.0.1:8545 and retry."}
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void refreshPots()}
              className="btn btn-primary"
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (!contractsDeployed) {
    return (
      <section className="py-6 flex flex-col gap-6">
        <div className="entry p-6 flex flex-col gap-4">
          <div className="flex items-center gap-2 text-[var(--color-error)]">
            <AlertCircle size={20} aria-hidden="true" />
            <h1 className="section-heading">
              Contracts not deployed on {deployment.chainName}
            </h1>
          </div>
          <p className="text-sm text-[var(--color-ink-2)]">
            No bytecode found at <span className="num">{deployment.potFactory}</span> or{" "}
            <span className="num">{deployment.mockUsdc}</span>. Deploy MockUSDC and
            PotFactory, copy deployments, and reload.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void refreshPots()}
              className="btn btn-primary"
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>Check again</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (stateOverride === "empty" || pots.length === 0) {
    return (
      <section className="py-6 flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="page-title">My rent pots</h1>
          <p className="text-sm text-[var(--color-muted)]">
            No pots deployed on {deployment.chainName} yet. Create a pot or open an invite link.
          </p>
        </div>

        <div className="entry p-4">
          <FaucetButton />
        </div>

        <div className="entry p-6 flex flex-col gap-4">
          <p className="text-sm text-[var(--color-ink-2)]">
            Every pot tracks roommate shares in mUSDC (displayed in rupees), holds rent until the due date, and pays the landlord with {NETWORK_FEE_TEXT}.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/pots/new" className="btn btn-primary">
              <Plus size={16} aria-hidden="true" />
              <span>Create pot</span>
            </Link>
            <Link href="/join" className="btn">
              <Link2 size={16} aria-hidden="true" />
              <span>Join with link</span>
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="py-6 flex flex-col gap-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="page-title">My rent pots</h1>
          <p className="text-sm text-[var(--color-muted)]">
            {user
              ? `Signed in as ${user.name}`
              : "Sign in to act with an Anvil persona"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/join" className="btn btn-sm">
            <Link2 size={15} aria-hidden="true" />
            <span>Join</span>
          </Link>
          <Link href="/pots/new" className="btn btn-primary btn-sm">
            <Plus size={15} aria-hidden="true" />
            <span>Create pot</span>
          </Link>
        </div>
      </div>

      <div className="entry p-4">
        <FaucetButton />
      </div>

      <div className="flex flex-col gap-4">
        {pots.map((pot) => {
          const activeIndex = Math.min(
            pot.settledCycles,
            Math.max(0, pot.cycles.length - 1)
          );
          const activeCycle = pot.cycles[activeIndex];
          const totalFunded = activeCycle?.totalUsdcBase ?? 0n;
          const rentAmount = pot.params.rentAmount;
          const pct =
            rentAmount > 0n
              ? Math.min(100, Number((totalFunded * 100n) / rentAmount))
              : 0;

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

          const isFullyFunded = totalFunded >= rentAmount;
          const nextAction = getActionCta(pot, address);

          const statusLabel =
            pot.potStatus === "Draft"
              ? "Waiting for joins"
              : pot.potStatus === "Completed"
              ? "Completed"
              : activeCycle?.status === "Failed"
              ? "Cycle failed"
              : isFullyFunded
              ? "Funded"
              : "Funding";

          const statusPillClass =
            pot.potStatus === "Completed" || isFullyFunded
              ? "pill pill-green"
              : activeCycle?.status === "Failed"
              ? "pill pill-error"
              : pot.potStatus === "Draft"
              ? "pill"
              : "pill pill-accent";

          const countdownText = activeCycle
            ? activeCycle.status === "Released"
              ? "Released"
              : activeCycle.status === "Failed"
              ? "Refunds open"
              : windowState?.isDue
              ? isFullyFunded
                ? "Due now (release ready)"
                : windowState.isRefundReady
                ? "Past refund deadline"
                : "Due (awaiting funding)"
              : `Next release in ${formatCountdownSeconds(
                  activeCycle.dueDate,
                  chainTime
                )}`
            : "Completed";

          return (
            <article key={pot.id} className="entry">
              <div className="p-5 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      href={`/pots/${pot.id}`}
                      className="font-medium text-lg text-[var(--color-ink)] hover:underline block"
                    >
                      {pot.name}
                    </Link>
                    <p className="text-sm text-[var(--color-muted)] mt-0.5 num">
                      {pot.addressLine}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                    <span className={statusPillClass}>{statusLabel}</span>
                    {windowState?.isLate && (
                      <span className="pill pill-error">Late after grace</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="num text-base font-medium text-[var(--color-ink)]">
                      {formatInrFromUsdcBase(totalFunded)} of{" "}
                      {formatInrFromUsdcBase(rentAmount)}
                    </span>
                    <span className="num text-xs text-[var(--color-muted)]">
                      {formatUsdcBase(totalFunded)} of{" "}
                      {formatUsdcBase(rentAmount)}
                    </span>
                  </div>
                  <div
                    className="h-2 w-full rounded-[var(--radius-pill)] bg-[var(--color-paper-3)] overflow-hidden"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${pot.name} funding progress`}
                  >
                    <div
                      className="h-full w-full transition-transform duration-200"
                      style={{
                        transform: `scaleX(${pct / 100})`,
                        transformOrigin: "left",
                        backgroundColor:
                          pct >= 100
                            ? "var(--color-green)"
                            : "var(--color-accent)",
                      }}
                    />
                  </div>
                </div>

                <div className="ruled text-xs text-[var(--color-muted)]">
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span>
                      Cycle {activeIndex + 1} of {String(pot.params.cycles)}
                    </span>
                    <span className="inline-flex items-center gap-1 num text-[var(--color-ink-2)]">
                      <Clock size={13} aria-hidden="true" />
                      <span>{countdownText}</span>
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span>Landlord: {pot.landlordDisplayName}</span>
                    <span className="num">{NETWORK_FEE_TEXT}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Link
                    href={nextAction.href}
                    className={
                      nextAction.primary
                        ? "btn btn-primary flex-1"
                        : "btn flex-1"
                    }
                  >
                    <span>{nextAction.label}</span>
                  </Link>
                  <Link href={`/pots/${pot.id}`} className="btn">
                    Details
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="receipts-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="receipts-heading" className="section-heading">
            Recent receipts (RentReleased logs)
          </h2>
          <span className="num text-xs text-[var(--color-muted)]">
            {receipts.length} settled
          </span>
        </div>

        {receipts.length === 0 ? (
          <p className="text-sm text-[var(--color-muted)] py-2">
            No RentReleased events emitted from block{" "}
            <span className="num">{deployment.deploymentBlock}</span> yet.
          </p>
        ) : (
          <div className="ruled">
            {receipts.slice(0, 5).map((receipt) => (
              <Link
                key={receipt.id}
                href={`/receipts/${receipt.id}`}
                className="py-3 flex items-center justify-between gap-3 hover:bg-[var(--color-paper-2)] px-2 -mx-2 rounded-[var(--radius-pill)] transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText
                    size={16}
                    className="text-[var(--color-muted)] shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--color-ink)] truncate">
                      {receipt.potName}
                    </div>
                    <div className="text-xs text-[var(--color-muted)]">
                      <span className="num">
                        Receipt #{String(receipt.receiptId)}
                      </span>{" "}
                      <span>Cycle {receipt.cycle + 1}</span>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="num text-sm font-medium text-[var(--color-ink)]">
                    {formatInrFromUsdcBase(receipt.amount)}
                  </div>
                  <div className="text-xs text-[var(--color-muted)]">
                    {receipt.late ? "Late flag" : "On time"}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <section className="py-6 flex flex-col gap-4">
          <div className="skeleton-bar h-8 w-40" />
          <div className="skeleton-bar h-48 w-full" />
        </section>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
