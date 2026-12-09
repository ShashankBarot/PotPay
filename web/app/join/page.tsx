"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { encodeFunctionData } from "viem";
import { rentPotAbi } from "@/lib/abi/RentPot";
import { useAuth } from "@/lib/auth/useAuth";
import { formatChainDate } from "@/lib/chainTime";
import { formatChainError } from "@/lib/errors";
import { verifyLandlordName } from "@/lib/invite";
import { usePotStore } from "@/lib/pot-store";
import { saveLocalPotMeta } from "@/lib/pot-types";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  NETWORK_FEE_TEXT,
  shareOfBaseUnits,
} from "@/lib/rate";
import { NEXT_ACTION_LABELS } from "@/lib/rent-params";

function JoinContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, address, signIn, sendTx } = useAuth();
  const { pots, refreshPots } = usePotStore();

  const potParam = searchParams.get("pot");
  const matchedPot =
    (potParam
      ? pots.find(
          (p) =>
            p.id.toLowerCase() === potParam.toLowerCase() ||
            p.potAddress.toLowerCase() === potParam.toLowerCase()
        )
      : undefined) ?? pots[0];

  const linkRole =
    searchParams.get("role") === "landlord" ? "landlord" : "roommate";
  const initialCode = searchParams.get("code") ?? "";
  const linkLandlordName = searchParams.get("landlordName") ?? "";
  const linkLandlordSalt = searchParams.get("landlordSalt") ?? "";

  const [inviteCode, setInviteCode] = useState(initialCode);
  const [emailInput, setEmailInput] = useState(
    linkRole === "landlord" ? "rao.landlord@potpay.example" : ""
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  if (!matchedPot) {
    return (
      <section className="py-6 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <Link href="/dashboard" className="btn btn-sm btn-ghost">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Dashboard</span>
          </Link>
        </div>
        <div className="entry p-6 flex flex-col gap-3">
          <h1 className="page-title">No pot found</h1>
          <p className="text-sm text-[var(--color-muted)]">
            Create a pot first or check that Anvil contracts are deployed and
            the pot address in your invite link is valid.
          </p>
          <Link href="/pots/new" className="btn btn-primary self-start">
            Create pot
          </Link>
        </div>
      </section>
    );
  }

  const landlordHashMatches =
    linkRole === "landlord" && linkLandlordName && linkLandlordSalt
      ? verifyLandlordName(
          linkLandlordName,
          linkLandlordSalt as `0x${string}`,
          matchedPot.params.landlordNameHash
        )
      : linkRole === "roommate";

  const baseShare = shareOfBaseUnits(
    matchedPot.params.rentAmount,
    matchedPot.params.memberTarget,
    2
  );
  const firstCycleDueDate =
    matchedPot.cycles[0]?.dueDate ?? Number(matchedPot.params.firstDue);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setIsJoining(true);

    try {
      if (linkRole === "landlord") {
        if (!linkLandlordName || !linkLandlordSalt) {
          throw new Error(
            "Landlord invite link is missing landlordName or landlordSalt."
          );
        }
        if (!landlordHashMatches) {
          throw new Error(
            "Landlord name and salt in this link do not match on-chain landlordNameHash."
          );
        }
      }

      if (!user || !address) {
        if (!emailInput.trim() || !emailInput.includes("@")) {
          throw new Error("Sign in with your email first to accept the invite.");
        }
        await signIn(emailInput, linkRole);
      }

      const trimmedCode = inviteCode.trim();
      if (!/^0x[0-9a-fA-F]{64}$/.test(trimmedCode)) {
        throw new Error("Invite secret must be a 32-byte 0x hex value.");
      }

      const calldata = encodeFunctionData({
        abi: rentPotAbi,
        functionName: linkRole === "landlord" ? "claimLandlord" : "join",
        args: [trimmedCode as `0x${string}`],
      });

      await sendTx([
        {
          to: matchedPot.potAddress,
          data: calldata,
          label:
            linkRole === "landlord"
              ? `Claim landlord slot on ${matchedPot.name}`
              : `Join ${matchedPot.name}`,
        },
      ]);

      if (linkRole === "landlord" && linkLandlordName) {
        saveLocalPotMeta(matchedPot.potAddress, {
          landlordDisplayName: linkLandlordName.trim(),
        });
      }

      await refreshPots();
      router.push(
        linkRole === "landlord" ? "/landlord" : `/pots/${matchedPot.id}`
      );
    } catch (err) {
      setErrorMsg(formatChainError(err));
    } finally {
      setIsJoining(false);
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
          <span className="pill">
            {linkRole === "landlord" ? "Landlord link" : "Roommate link"}
          </span>
          <span className="pill" title="Advisory UI hint from nextActionFor()">
            Hint: {NEXT_ACTION_LABELS[matchedPot.nextAction]}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h1 className="page-title">
          {linkRole === "landlord"
            ? `Claim landlord slot for ${matchedPot.name}`
            : `Join ${matchedPot.name}`}
        </h1>
        <p className="text-sm text-[var(--color-muted)] num">
          {matchedPot.potAddress}
        </p>
      </div>

      <form onSubmit={handleJoin} className="entry flex flex-col">
        <div className="entry-head flex items-baseline justify-between gap-3">
          <div>
            <span className="text-xs opacity-80 block">
              {linkRole === "landlord"
                ? "Monthly rent payout"
                : "Your monthly share"}
            </span>
            <span className="num text-2xl font-semibold">
              {linkRole === "landlord"
                ? formatInrFromUsdcBase(matchedPot.params.rentAmount)
                : formatInrFromUsdcBase(baseShare)}
            </span>
          </div>
          <span className="num text-xs opacity-85">
            {formatUsdcBase(
              linkRole === "landlord"
                ? matchedPot.params.rentAmount
                : baseShare
            )}
          </span>
        </div>

        <div className="p-5 flex flex-col gap-5">
          {linkRole === "landlord" && (
            <div
              className={
                landlordHashMatches
                  ? "p-3 rounded-[var(--radius-pill)] bg-[var(--color-green-soft)] text-sm flex items-start gap-2.5 text-[var(--color-green)]"
                  : "p-3 rounded-[var(--radius-pill)] bg-[var(--color-accent-soft)] text-sm flex items-start gap-2.5 text-[var(--color-error)]"
              }
            >
              {landlordHashMatches ? (
                <ShieldCheck
                  size={16}
                  className="shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              ) : (
                <ShieldAlert
                  size={16}
                  className="shrink-0 mt-0.5"
                  aria-hidden="true"
                />
              )}
              <span>
                {landlordHashMatches
                  ? `Landlord name "${linkLandlordName}" + link salt verified against on-chain landlordNameHash.`
                  : "Landlord name and salt are missing or failed hash verification against landlordNameHash."}
              </span>
            </div>
          )}

          <div className="ruled">
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-sm text-[var(--color-muted)]">
                Total pot rent
              </span>
              <span className="num text-sm font-medium">
                {formatInrFromUsdcBase(matchedPot.params.rentAmount)} (
                {String(matchedPot.params.memberTarget)} roommates)
              </span>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-sm text-[var(--color-muted)]">
                Landlord
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                <span>
                  {linkLandlordName || matchedPot.landlordDisplayName}
                </span>
              </span>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-sm text-[var(--color-muted)]">
                First due date
              </span>
              <span className="num text-sm">
                {formatChainDate(firstCycleDueDate)}
              </span>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-sm text-[var(--color-muted)]">
                Demo label
              </span>
              <span className="num text-sm font-medium text-[var(--color-green)]">
                {NETWORK_FEE_TEXT}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-medium text-[var(--color-ink)]">
              Pot rules in plain language
            </h2>
            <ul className="ruled text-sm text-[var(--color-ink-2)]">
              <li className="py-2.5">
                All-or-nothing release: the landlord receives rent only when
                every share is funded and the due date passes.
              </li>
              <li className="py-2.5">
                Cancel window: {String(matchedPot.params.cancelWindow)}s before
                each due date. Withdrawals close once the window ends.
              </li>
              <li className="py-2.5">
                Refund safeguard: if a cycle misses the refund deadline (
                {String(matchedPot.params.refundAfter)}s after due), pull back
                100% of your contribution.
              </li>
            </ul>
          </div>

          <div className="field-wrap">
            <div className="field-box">
              <label htmlFor="invite-code" className="field-label">
                32-byte invite secret
              </label>
              <input
                id="invite-code"
                name="inviteCode"
                type="text"
                placeholder="0x..."
                value={inviteCode}
                onChange={(e) => {
                  setInviteCode(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                className="field-input field-input-mono text-xs"
              />
            </div>
            <p className="field-helper">
              Hashed with keccak256 over raw 32 bytes on-chain.
            </p>
          </div>

          {!user && (
            <div className="field-wrap">
              <div
                className="field-box"
                data-invalid={errorMsg ? "true" : "false"}
              >
                <label htmlFor="join-email" className="field-label">
                  Sign in with email to accept
                </label>
                <input
                  id="join-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="meera@potpay.example"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  className="field-input"
                />
              </div>
              <p className="field-helper">
                Maps to an unlocked Anvil account.
              </p>
            </div>
          )}

          {errorMsg && (
            <p
              role="alert"
              className="p-3 rounded-[var(--radius-pill)] text-sm bg-[var(--color-accent-soft)] text-[var(--color-error)]"
            >
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={isJoining || (linkRole === "landlord" && !landlordHashMatches)}
            className="btn btn-primary whitespace-nowrap w-full"
          >
            {isJoining ? (
              <>
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                <span>Joining pot</span>
              </>
            ) : linkRole === "landlord" ? (
              <span>Accept and claim landlord slot</span>
            ) : (
              <span>Accept and join pot</span>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}

export default function JoinPage() {
  return (
    <Suspense
      fallback={
        <section className="py-6 flex flex-col gap-4">
          <div className="skeleton-bar h-8 w-56" />
          <div className="skeleton-bar h-64 w-full" />
        </section>
      }
    >
      <JoinContent />
    </Suspense>
  );
}
