"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/auth/useAuth";
import { usePotStore } from "@/lib/pot-store";
import {
  formatInr,
  formatUsdc,
  inrToUsdc,
  NETWORK_FEE_TEXT,
  splitRentInr,
} from "@/lib/rate";

function JoinContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, signIn, sendTx } = useAuth();
  const { pots, joinPotByCode } = usePotStore();

  const initialCode = searchParams.get("code") || "RM-IND-402";
  const initialRole =
    searchParams.get("role") === "landlord" ? "landlord" : "roommate";
  const potParam = searchParams.get("pot");

  const [inviteCode, setInviteCode] = useState(initialCode);
  const [role, setRole] = useState<"roommate" | "landlord">(initialRole);
  const [emailInput, setEmailInput] = useState(
    initialRole === "landlord" ? "rao.landlord@potpay.example" : ""
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  const matchedPot =
    pots.find((pot) =>
      role === "landlord"
        ? pot.landlordInviteCode.toUpperCase() ===
          inviteCode.trim().toUpperCase()
        : pot.roommateInviteCode.toUpperCase() ===
          inviteCode.trim().toUpperCase()
    ) ??
    pots.find((pot) => pot.id === potParam) ??
    pots[0];

  const { baseShareInr } = splitRentInr(
    matchedPot.rentInr,
    matchedPot.memberTarget
  );

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setIsJoining(true);

    try {
      let actingUser = user;
      if (!actingUser) {
        if (!emailInput.trim() || !emailInput.includes("@")) {
          throw new Error("Sign in with your email first to accept the invite.");
        }
        actingUser = await signIn(emailInput, role);
      }

      await sendTx({
        label:
          role === "landlord"
            ? `Claim landlord slot on ${matchedPot.name}`
            : `Join ${matchedPot.name}`,
      });

      const { pot } = joinPotByCode(inviteCode, role, actingUser);
      router.push(`/pots/${pot.id}`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not join this rent pot."
      );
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
        <span className="pill">
          {role === "landlord" ? "Landlord invite" : "Roommate invite"}
        </span>
      </div>

      <div className="flex flex-col gap-2">
        <h1 className="page-title">
          {role === "landlord"
            ? `Claim landlord slot for ${matchedPot.name}`
            : `Join ${matchedPot.name}`}
        </h1>
        <p className="text-sm text-[var(--color-muted)]">
          {matchedPot.addressLine}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Invite role">
        <button
          type="button"
          onClick={() => {
            setRole("roommate");
            setInviteCode(matchedPot.roommateInviteCode);
            setErrorMsg(null);
          }}
          className={
            role === "roommate" ? "btn btn-primary btn-sm" : "btn btn-sm"
          }
          aria-pressed={role === "roommate"}
        >
          Roommate invite
        </button>
        <button
          type="button"
          onClick={() => {
            setRole("landlord");
            setInviteCode(matchedPot.landlordInviteCode);
            setErrorMsg(null);
          }}
          className={
            role === "landlord" ? "btn btn-primary btn-sm" : "btn btn-sm"
          }
          aria-pressed={role === "landlord"}
        >
          Landlord invite
        </button>
      </div>

      <form onSubmit={handleJoin} className="entry flex flex-col">
        <div className="entry-head flex items-baseline justify-between gap-3">
          <div>
            <span className="text-xs opacity-80 block">
              {role === "landlord" ? "Monthly rent payout" : "Your monthly share"}
            </span>
            <span className="num text-2xl font-semibold">
              {role === "landlord"
                ? formatInr(matchedPot.rentInr)
                : formatInr(baseShareInr)}
            </span>
          </div>
          <span className="num text-xs opacity-85">
            {formatUsdc(
              inrToUsdc(
                role === "landlord" ? matchedPot.rentInr : baseShareInr
              )
            )}
          </span>
        </div>

        <div className="p-5 flex flex-col gap-5">
          <div className="ruled">
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-sm text-[var(--color-muted)]">
                Total pot rent
              </span>
              <span className="num text-sm font-medium">
                {formatInr(matchedPot.rentInr)} ({matchedPot.memberTarget}{" "}
                roommates)
              </span>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-sm text-[var(--color-muted)]">
                Landlord
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                <span>{matchedPot.landlordName}</span>
                {matchedPot.landlordEmailVerified && (
                  <ShieldCheck
                    size={15}
                    className="text-[var(--color-green)]"
                    aria-hidden="true"
                  />
                )}
              </span>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-sm text-[var(--color-muted)]">
                Due date
              </span>
              <span className="num text-sm">{matchedPot.dueDateLabel}</span>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-sm text-[var(--color-muted)]">
                Network fee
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
                All-or-nothing release: {matchedPot.landlordName} receives rent
                only when every share is funded and the due date arrives.
              </li>
              <li className="py-2.5">
                Cancel window: {matchedPot.cancelWindowLabel}. You can withdraw
                your own money before that deadline.
              </li>
              <li className="py-2.5">
                Refund safeguard: if the cycle stays underfunded past the refund
                deadline, pull back 100% of what you put in.
              </li>
            </ul>
          </div>

          <div className="field-wrap">
            <div className="field-box">
              <label htmlFor="invite-code" className="field-label">
                Invite code
              </label>
              <input
                id="invite-code"
                name="inviteCode"
                type="text"
                value={inviteCode}
                onChange={(e) => {
                  setInviteCode(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                className="field-input field-input-mono"
              />
            </div>
            <p className="field-helper">
              Checked against the salted invite hash on-chain.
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
                No seed phrase or wallet pop-up needed.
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
            disabled={isJoining}
            className="btn btn-primary whitespace-nowrap w-full"
          >
            {isJoining ? (
              <>
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                <span>Joining pot</span>
              </>
            ) : role === "landlord" ? (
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
