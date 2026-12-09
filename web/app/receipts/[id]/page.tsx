"use client";

import React, { use } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ExternalLink,
  Printer,
  ShieldCheck,
} from "lucide-react";
import { formatChainDate, formatChainDateTime } from "@/lib/chainTime";
import { getDeploymentConfig } from "@/lib/deployments";
import { usePotStore } from "@/lib/pot-store";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  INR_PER_USDC,
  NETWORK_FEE_TEXT,
} from "@/lib/rate";

function shortenAddress(addr: string) {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export default function ReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { getReceipt } = usePotStore();
  const receipt = getReceipt(id);

  if (!receipt) {
    return (
      <section className="py-8 flex flex-col gap-4">
        <h1 className="page-title">Receipt not found</h1>
        <p className="text-sm text-[var(--color-muted)]">
          This receipt is not available in the current mock session.
        </p>
        <Link href="/dashboard" className="btn btn-primary self-start">
          Back to dashboard
        </Link>
      </section>
    );
  }

  const deployment = getDeploymentConfig(receipt.chainKey);

  return (
    <section className="py-6 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3 no-print">
        <Link href={`/pots/${receipt.potId}`} className="btn btn-sm btn-ghost">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to pot</span>
        </Link>
        <span className="num text-xs text-[var(--color-muted)]">
          Receipt #{String(receipt.receiptId)}
        </span>
      </div>

      <article className="sheet">
        <div className="p-6 flex flex-col gap-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="page-title">Rent receipt</h1>
              <p className="num text-xs text-[var(--color-muted)] mt-1">
                RentReleased #{String(receipt.receiptId)} (Cycle{" "}
                {receipt.cycle + 1} of {receipt.totalCycles})
              </p>
            </div>
            <span
              className={receipt.late ? "pill pill-error" : "pill pill-green"}
            >
              {receipt.late ? "Released late" : "Released on time"}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-3 pt-2">
            <div>
              <span className="text-xs text-[var(--color-muted)] block">
                Total paid to landlord
              </span>
              <span className="num text-3xl font-semibold text-[var(--color-ink)]">
                {formatInrFromUsdcBase(receipt.amount)}
              </span>
            </div>
            <div className="text-right">
              <span className="num text-sm text-[var(--color-ink-2)] block">
                {formatUsdcBase(receipt.amount)}
              </span>
              <span className="num text-xs text-[var(--color-muted)]">
                ₹{INR_PER_USDC} per USDC
              </span>
            </div>
          </div>
        </div>

        <div className="sheet-fold px-6 py-5">
          <dl className="ruled text-sm">
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--color-muted)]">Pot</dt>
              <dd className="text-right">
                <span className="font-medium block">{receipt.potName}</span>
                <span className="num text-xs text-[var(--color-muted)]">
                  {shortenAddress(receipt.potAddress)}
                </span>
              </dd>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--color-muted)]">Payee (Landlord)</dt>
              <dd className="text-right">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span>{receipt.landlordDisplayName}</span>
                  {receipt.landlordEmailVerified && (
                    <ShieldCheck
                      size={14}
                      className="text-[var(--color-green)]"
                      aria-hidden="true"
                    />
                  )}
                </span>
                <span className="num text-xs text-[var(--color-muted)] block">
                  {shortenAddress(receipt.landlord)} (email verified)
                </span>
              </dd>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--color-muted)]">Due date</dt>
              <dd className="num">{formatChainDate(receipt.dueDate)}</dd>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--color-muted)]">Funded at (on-chain)</dt>
              <dd className="num">{formatChainDateTime(receipt.fundedAt)}</dd>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--color-muted)]">Network &amp; block</dt>
              <dd className="text-right">
                <span className="block">
                  {deployment.chainName} (block #{receipt.blockNumber}, from{" "}
                  {deployment.deploymentBlock})
                </span>
                <span className="num text-xs text-[var(--color-green)]">
                  {NETWORK_FEE_TEXT}
                </span>
              </dd>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="text-[var(--color-muted)]">Transaction</dt>
              <dd>
                <a
                  href={receipt.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 num text-xs underline"
                >
                  <span>{shortenAddress(receipt.txHash)}</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </dd>
            </div>
          </dl>
        </div>

        <div className="sheet-fold px-6 py-5 flex flex-col gap-3">
          <h2 className="text-sm font-medium text-[var(--color-ink)]">
            Payers breakdown
          </h2>
          <div className="ruled text-sm">
            {receipt.payers.map((payer) => (
              <div
                key={payer.address}
                className="py-2.5 flex items-center justify-between gap-4"
              >
                <span className="text-[var(--color-ink-2)]">{payer.name}</span>
                <span className="num font-medium">
                  {formatInrFromUsdcBase(payer.shareUsdcBase)}
                </span>
              </div>
            ))}
            <div className="py-3 flex items-center justify-between gap-4 ruled-total">
              <span className="font-medium text-[var(--color-ink)]">
                Total settled
              </span>
              <span className="num text-base font-medium text-[var(--color-ink)]">
                {formatInrFromUsdcBase(receipt.amount)}
              </span>
            </div>
          </div>
        </div>
      </article>

      <div className="flex flex-col gap-2.5 no-print">
        <button
          type="button"
          onClick={() => window.print()}
          className="btn btn-primary w-full"
        >
          <Printer size={16} aria-hidden="true" />
          <span>Export PDF</span>
        </button>
        <div className="grid grid-cols-2 gap-2">
          <a
            href={receipt.explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-sm"
          >
            <ExternalLink size={15} aria-hidden="true" />
            <span>Explorer link</span>
          </a>
          <Link href="/dashboard" className="btn btn-sm">
            Dashboard
          </Link>
        </div>
      </div>
    </section>
  );
}
