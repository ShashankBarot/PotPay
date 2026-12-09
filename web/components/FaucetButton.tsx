"use client";

import React, { useState } from "react";
import { Coins, Loader2 } from "lucide-react";
import { encodeFunctionData } from "viem";
import { mockUSDCAbi } from "@/lib/abi/MockUSDC";
import { useAuth } from "@/lib/auth/useAuth";
import { formatCountdownSeconds, useChainTime } from "@/lib/chainTime";
import { getDeploymentConfig } from "@/lib/deployments";
import { formatChainError } from "@/lib/errors";
import { usePotStore } from "@/lib/pot-store";
import {
  formatInrFromUsdcBase,
  formatUsdcBase,
  USDC_UNIT,
} from "@/lib/rate";

const FAUCET_AMOUNT_BASE = 1_000n * USDC_UNIT;

export function FaucetButton({ compact = false }: { compact?: boolean }) {
  const { user, address, signIn, sendTx } = useAuth();
  const {
    userUsdcBalance,
    faucetAvailableAt,
    contractsDeployed,
    refreshPots,
  } = usePotStore();
  const chainTime = useChainTime();

  const [isMinting, setIsMinting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cooldownRemaining = Math.max(0, faucetAvailableAt - chainTime);
  const inCooldown = cooldownRemaining > 0;

  async function handleFaucet() {
    setErrorMsg(null);
    setIsMinting(true);
    try {
      if (!user || !address) {
        await signIn("arjun@potpay.example", "roommate");
      }
      const dep = getDeploymentConfig();
      const data = encodeFunctionData({
        abi: mockUSDCAbi,
        functionName: "faucet",
      });
      await sendTx([
        {
          to: dep.mockUsdc,
          data,
          label: "Mint 1,000 mUSDC from MockUSDC faucet",
        },
      ]);
      await refreshPots();
    } catch (err) {
      setErrorMsg(
        formatChainError(err, { availableAtTs: faucetAvailableAt })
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
            Wallet balance (mUSDC)
          </span>
          <span className="num text-sm font-medium text-[var(--color-ink)]">
            {formatInrFromUsdcBase(userUsdcBalance)} (
            {formatUsdcBase(userUsdcBalance)})
          </span>
        </div>

        <button
          type="button"
          onClick={handleFaucet}
          disabled={isMinting || inCooldown || !contractsDeployed}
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
                Cooldown {formatCountdownSeconds(faucetAvailableAt, chainTime)}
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
