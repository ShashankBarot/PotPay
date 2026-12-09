"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  FileText,
  Loader2,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { encodeFunctionData } from "viem";
import { rentPotAbi } from "@/lib/abi/RentPot";
import { useAuth } from "@/lib/auth/useAuth";
import {
  formatChainDate,
  formatCountdownSeconds,
  getCycleWindowState,
  useChainTime,
} from "@/lib/chainTime";
import { formatChainError } from "@/lib/errors";
import { usePotStore } from "@/lib/pot-store";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  NETWORK_FEE_TEXT,
} from "@/lib/rate";

export default function LandlordPage() {
  const router = useRouter();
  const { user, address, sendTx } = useAuth();
  const { pots, receipts, refreshPots } = usePotStore();
  const chainTime = useChainTime();

  const [releasingPotId, setReleasingPotId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const landlordPots =
    address && user?.role === "landlord"
      ? pots.filter(
          (p) => p.landlordAddress?.toLowerCase() === address.toLowerCase()
        )
      : pots.filter((p) => p.landlordAddress !== null);

  const landlordReceipts =
    address && user?.role === "landlord"
      ? receipts.filter(
          (r) => r.landlord.toLowerCase() === address.toLowerCase()
        )
      : receipts;

  const totalCollectedBase = landlordReceipts.reduce(
    (sum, r) => sum + r.amount,
    0n
  );

  async function handleRelease(
    potId: string,
    cycleIndex: number,
    potAddr: `0x${string}`,
    nextReceiptCount: number
  ) {
    setErrorMsg(null);
    setReleasingPotId(potId);
    try {
      const data = encodeFunctionData({
        abi: rentPotAbi,
        functionName: "release",
        args: [BigInt(cycleIndex)],
      });
      await sendTx([
        {
          to: potAddr,
          data,
          label: `Release cycle ${cycleIndex + 1} rent`,
        },
      ]);
      await refreshPots();
      router.push(
        `/receipts/${potAddr.toLowerCase()}-c${cycleIndex + 1}-r${nextReceiptCount}`
      );
    } catch (err) {
      setErrorMsg(formatChainError(err));
    } finally {
      setReleasingPotId(null);
    }
  }

  return (
    <section className="py-6 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/dashboard" className="btn btn-sm btn-ghost">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Dashboard</span>
        </Link>
        <span className="pill pill-green">
          <ShieldCheck size={13} aria-hidden="true" />
          <span>Landlord view</span>
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <h1 className="page-title">Incoming rent &amp; deposits</h1>
        <p className="text-sm text-[var(--color-muted)]">
          {user?.role === "landlord"
            ? `Showing properties claimed by ${user.name}`
            : "Showing landlord-claimed pots on-chain (switch to #5 Mr. Rao in Demo panel for landlord actions)."}
        </p>
      </div>

      <div className="entry">
        <div className="entry-head flex items-baseline justify-between gap-3">
          <div>
            <span className="text-xs opacity-80 block">
              Total rent collected
            </span>
            <span className="num text-2xl font-semibold">
              {formatInrFromUsdcBase(totalCollectedBase)}
            </span>
          </div>
          <span className="num text-xs opacity-85">
            {formatUsdcBase(totalCollectedBase)}
          </span>
        </div>

        <div className="p-5 ruled text-sm">
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-[var(--color-muted)]">Active properties</span>
            <span className="num font-medium">{landlordPots.length}</span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-[var(--color-muted)]">Settled receipts</span>
            <span className="num font-medium">{landlordReceipts.length}</span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-[var(--color-muted)]">Demo label</span>
            <span className="num text-[var(--color-green)] font-medium">
              {NETWORK_FEE_TEXT}
            </span>
          </div>
        </div>
      </div>

      {errorMsg && (
        <p
          role="alert"
          className="p-3 rounded-[var(--radius-pill)] text-sm bg-[var(--color-accent-soft)] text-[var(--color-error)]"
        >
          {errorMsg}
        </p>
      )}

      <section className="flex flex-col gap-3" aria-labelledby="incoming-heading">
        <h2 id="incoming-heading" className="section-heading">
          Properties &amp; deposit controls
        </h2>

        {landlordPots.length === 0 ? (
          <p className="text-sm text-[var(--color-muted)] py-2">
            No landlord-claimed pots found for this account yet.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {landlordPots.map((pot) => {
              const activeIdx = Math.min(
                pot.settledCycles,
                Math.max(0, pot.cycles.length - 1)
              );
              const cycle = pot.cycles[activeIdx];
              const funded = cycle?.totalUsdcBase ?? 0n;
              const win = cycle
                ? getCycleWindowState({
                    dueDate: cycle.dueDate,
                    grace: Number(pot.params.grace),
                    cancelWindow: Number(pot.params.cancelWindow),
                    refundAfter: Number(pot.params.refundAfter),
                    fundedAt: cycle.fundedAt,
                    nowChainTime: chainTime,
                  })
                : null;

              const readyToRelease =
                pot.potStatus === "Active" &&
                cycle?.status === "Open" &&
                funded === pot.params.rentAmount &&
                win?.isDue;

              return (
                <article
                  key={pot.id}
                  className="entry p-5 flex flex-col gap-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link
                        href={`/pots/${pot.id}`}
                        className="font-medium text-base text-[var(--color-ink)] hover:underline"
                      >
                        {pot.name}
                      </Link>
                      <p className="text-xs text-[var(--color-muted)] mt-0.5">
                        Landlord: {pot.landlordDisplayName}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={
                          pot.escrow.status === "Settled"
                            ? "pill pill-green"
                            : pot.escrow.status === "Disputed"
                            ? "pill pill-error"
                            : "pill"
                        }
                      >
                        Deposit {pot.escrow.status}
                      </span>
                      {win?.isLate && (
                        <span className="pill pill-error">Late after grace</span>
                      )}
                    </div>
                  </div>

                  <div className="ruled text-xs">
                    <div className="py-2 flex items-center justify-between gap-3">
                      <span className="text-[var(--color-muted)]">
                        Cycle {activeIdx + 1} funding
                      </span>
                      <span className="num font-medium">
                        {formatInrFromUsdcBase(funded)} of{" "}
                        {formatInrFromUsdcBase(pot.params.rentAmount)}
                      </span>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-3">
                      <span className="text-[var(--color-muted)]">
                        Due / Release
                      </span>
                      <span className="num">
                        {pot.potStatus === "Completed"
                          ? "Lease completed"
                          : win?.isDue
                          ? "Due now"
                          : `In ${formatCountdownSeconds(
                              cycle?.dueDate ?? chainTime,
                              chainTime
                            )}`}
                      </span>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-3">
                      <span className="text-[var(--color-muted)]">
                        Escrow held (lease ends{" "}
                        {formatChainDate(pot.escrow.leaseEnd)})
                      </span>
                      <span className="num font-medium">
                        {formatInrFromUsdcBase(pot.escrow.totalDeposited)}
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    {readyToRelease && cycle ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleRelease(
                            pot.id,
                            cycle.cycleIndex,
                            pot.potAddress,
                            pot.receiptCount + 1
                          )
                        }
                        disabled={releasingPotId === pot.id}
                        className="btn btn-primary btn-sm whitespace-nowrap flex-1"
                      >
                        {releasingPotId === pot.id ? (
                          <>
                            <Loader2
                              size={14}
                              className="animate-spin"
                              aria-hidden="true"
                            />
                            <span>Releasing</span>
                          </>
                        ) : (
                          <span>Trigger release</span>
                        )}
                      </button>
                    ) : (
                      <Link
                        href={`/pots/${pot.id}`}
                        className="btn btn-sm flex-1"
                      >
                        Pot ledger
                      </Link>
                    )}

                    <Link
                      href={`/pots/${pot.id}/deposit`}
                      className="btn btn-sm flex-1"
                    >
                      <Wallet size={14} aria-hidden="true" />
                      <span>Deposit controls</span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="history-heading">
        <h2 id="history-heading" className="section-heading">
          Payout history
        </h2>

        <div className="ruled">
          {landlordReceipts.map((receipt) => (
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
                  <div className="text-sm font-medium truncate">
                    {receipt.potName}
                  </div>
                  <div className="num text-xs text-[var(--color-muted)]">
                    Receipt #{String(receipt.receiptId)} (Cycle{" "}
                    {receipt.cycle + 1})
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="num text-sm font-medium">
                  {formatInrFromUsdcBase(receipt.amount)}
                </div>
                <div className="text-xs text-[var(--color-muted)]">
                  {receipt.late ? "Late flag" : "On time"}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </section>
  );
}
