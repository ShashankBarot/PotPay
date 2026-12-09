"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Plus } from "lucide-react";
import { useAuth } from "@/lib/auth/useAuth";
import { getActiveChainKey } from "@/lib/chains";

export function TopBar() {
  const { user, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const chainKey = getActiveChainKey();
  const chainLabel = chainKey === "base-sepolia" ? "Base Sepolia" : "Anvil";

  async function handleSignOut() {
    await signOut();
    router.push("/signin");
  }

  return (
    <header className="app-header no-print">
      <div className="app-header-inner">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={user ? "/dashboard" : "/"}
            className="wordmark"
            aria-label="PotPay home"
          >
            PotPay
          </Link>
          <span className="pill">{chainLabel}</span>
        </div>

        <nav className="flex items-center gap-2" aria-label="Primary">
          {user ? (
            <>
              {pathname !== "/pots/new" && (
                <Link
                  href="/pots/new"
                  className="btn btn-sm"
                  aria-label="Create new pot"
                >
                  <Plus size={16} aria-hidden="true" />
                  <span>New pot</span>
                </Link>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="btn btn-sm btn-ghost"
                aria-label={`Sign out ${user.name}`}
              >
                <span className="truncate max-w-[96px]">
                  {user.name.split(" ")[0]}
                </span>
                <LogOut size={15} aria-hidden="true" />
              </button>
            </>
          ) : (
            pathname !== "/signin" &&
            pathname !== "/" && (
              <Link href="/signin" className="btn btn-sm">
                Sign in
              </Link>
            )
          )}
        </nav>
      </div>
    </header>
  );
}
