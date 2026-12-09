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
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href={user ? "/dashboard" : "/"}
            className="wordmark"
            aria-label="PotPay home"
          >
            PotPay
          </Link>
          <span className="pill">{chainLabel}</span>
        </div>

        <nav className="flex items-center gap-1.5" aria-label="Primary">
          {user ? (
            <>
              <Link
                href={user.role === "landlord" ? "/landlord" : "/dashboard"}
                className="btn btn-sm btn-ghost"
              >
                {user.role === "landlord" ? "Landlord" : "Pots"}
              </Link>
              {user.role !== "landlord" && pathname !== "/landlord" && (
                <Link href="/landlord" className="btn btn-sm btn-ghost">
                  Landlord
                </Link>
              )}
              {pathname !== "/pots/new" && (
                <Link
                  href="/pots/new"
                  className="btn btn-sm"
                  aria-label="Create new pot"
                >
                  <Plus size={15} aria-hidden="true" />
                  <span>New</span>
                </Link>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="btn btn-sm btn-ghost"
                aria-label={`Sign out ${user.name}`}
              >
                <span className="truncate max-w-[72px]">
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
