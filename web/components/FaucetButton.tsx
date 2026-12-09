"use client";

import React, { useState } from "react";
import { Coins, Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth/useAuth";
import { formatCountdownSeconds, useChainTime } from "@/lib/chainTime";
import { getDeploymentConfig } from "@/lib/deployments";
import { FAUCET_AMOUNT_BASE, usePotStore } from "@/lib/pot-store";
import { formatInrFromUsdcBase, formatUsdcBase } from "@/lib/rate";

export function FaucetButton({ compact = false }: { compact?: boolean }) {
  const { user, address, signIn, sendTx } = useAuth();
  const { getFaucetState, claimFaucet } = usePotStore();
  const chainTime = useChainTime();

  const [isMinting, setIsMinting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const faucetState = getFaucetState(address);
  const inCooldown = faucetState.cooldownRemainingSeconds > 0;

  async function handleFaucet() {
    setErrorMsg(null);
    setIsMinting(true);
    try {
      let targetAddress = address;
      if (!user || !targetAddress) {
        await signIn("arjun@potpay.example", "roommate");
        targetAddress = "0xA1048F29C01E4B9031A6D5E2B790C41288C2410A";
      }
      const dep = getDeploymentConfig();
      await sendTx([
        {
          to: dep.mockUsdc,
          label: "Mint 1,000 mUSDC from test faucet",
        },
      ]);
      claimFaucet(targetAddress);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Could not mint test mUSDC."
      );
    } finally {
      setIsMinting(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-xs text-[var(--color-muted)] block">
            Test balance (mUSDC)
          </span>
          <span className="num text-sm font-medium text-[var(--color-ink)]">
            {formatInrFromUsdcBase(faucetState.balanceBase)} (
            {formatUsdcBase(faucetState.balanceBase)})
          </span>
        </div>

        <button
          type="button"
          onClick={handleFaucet}
          disabled={isMinting || inCooldown}
          className="btn btn-sm whitespace-nowrap"
          title="Mint 1,000 test mUSDC once per hour"
        >
          {isMinting ? (
            <>
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              <span>Minting</span>
            </>
          ) : inCooldown ? (
            <>
              <Coins size={14} aria-hidden="true" />
              <span className="num">
                Cooldown{" "}
                {formatCountdownSeconds(faucetState.availableAt, chainTime)}
              </span>
            </>
          ) : (
            <>
              <Coins size={14} aria-hidden="true" />
              <span>
                {compact
                  ? "Faucet 1,000 mUSDC"
                  : `Get ${formatUsdcBase(FAUCET_AMOUNT_BASE)} (${formatInrFromUsdcBase(FAUCET_AMOUNT_BASE)})`}
              </span>
            </>
          )}
        </button>
      </div>

      {errorMsg && (
        <p role="alert" className="text-xs text-[var(--color-error)]">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
