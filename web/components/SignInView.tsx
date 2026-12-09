"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { DEMO_PERSONAS } from "@/lib/auth/AuthProvider";
import type { UserRole } from "@/lib/auth/types";
import { useAuth } from "@/lib/auth/useAuth";
import { getSampleInviteUrls } from "@/lib/mock-data";
import { usePotStore } from "@/lib/pot-store";
import { INR_PER_USDC, NETWORK_FEE_TEXT } from "@/lib/rate";

export function SignInView() {
  const { signIn, isLoading } = useAuth();
  const { pots } = usePotStore();
  const sampleInvite = pots[0] ? getSampleInviteUrls(pots[0]) : null;
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await signIn(email);
      router.push("/dashboard");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Enter a valid email address."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickPersona(personaEmail: string, role: UserRole) {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await signIn(personaEmail, role);
      router.push("/dashboard");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not sign in with demo account."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const busy = submitting || isLoading;

  return (
    <section className="py-8 flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h1 className="page-title">Split rent in rupees, pay once.</h1>
        <p className="lead text-[var(--color-ink-2)]">
          Roommates fund one shared pot, the contract pays your landlord on the due date, and every cycle leaves a receipt.
        </p>
      </div>

      <div className="entry">
        <div className="entry-head flex items-center justify-between gap-3">
          <h2 className="font-medium text-base text-[var(--color-paper-2)]">
            Sign in with email
          </h2>
          <span className="num text-xs text-[var(--color-paper)]">
            {NETWORK_FEE_TEXT}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4" noValidate>
          <div className="field-wrap">
            <div
              className="field-box"
              data-invalid={errorMsg ? "true" : "false"}
            >
              <label htmlFor="signin-email" className="field-label">
                Email address
              </label>
              <input
                id="signin-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="arjun@potpay.example"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                aria-invalid={errorMsg ? "true" : "false"}
                aria-describedby="signin-email-helper"
                className="field-input"
              />
            </div>
            <p
              id="signin-email-helper"
              className="field-helper"
              data-error={errorMsg ? "true" : "false"}
            >
              {errorMsg ?? "No seed phrase or wallet setup needed."}
            </p>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="btn btn-primary whitespace-nowrap w-full"
          >
            {submitting ? (
              <>
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                <span>Signing in</span>
              </>
            ) : (
              <span>Continue with email</span>
            )}
          </button>
        </form>

        <div className="px-5 pb-5 pt-3 border-t border-[var(--color-rule)] flex flex-col gap-3">
          <p className="text-xs font-medium text-[var(--color-muted)]">
            Demo accounts (mock session)
          </p>
          <div className="flex flex-wrap gap-2">
            {DEMO_PERSONAS.map((persona) => (
              <button
                key={persona.user.id}
                type="button"
                disabled={busy}
                onClick={() =>
                  handleQuickPersona(persona.user.email, persona.user.role)
                }
                className="btn btn-sm"
              >
                <span>
                  {persona.user.name} ({persona.user.role})
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="ruled text-sm text-[var(--color-muted)]">
        <div className="py-3 flex items-center justify-between gap-4">
          <span>Demo conversion rate</span>
          <span className="num text-[var(--color-ink-2)]">
            ₹{INR_PER_USDC} per USDC
          </span>
        </div>
        <div className="py-3 flex items-center justify-between gap-4">
          <span>Have an invite link?</span>
          <Link
            href={sampleInvite?.roommatePath ?? "/join"}
            className="font-medium text-[var(--color-ink)] underline"
          >
            Preview join screen
          </Link>
        </div>
      </div>
    </section>
  );
}
