"use client";

import React, { useState } from "react";
import { Clock, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import {
  ANVIL_DEPLOYER_ADDRESS,
  DEMO_PERSONAS,
} from "@/lib/auth/AuthProvider";
import { useAuth } from "@/lib/auth/useAuth";
import { getActiveChainKey } from "@/lib/chains";
import {
  formatChainDateTime,
  useChainTime,
  warpChainTime,
} from "@/lib/chainTime";
import { usePotStore } from "@/lib/pot-store";

export function DemoPanel() {
  const { user, signIn } = useAuth();
  const { refreshPots } = usePotStore();
  const chainTime = useChainTime();
  const chainKey = getActiveChainKey();
  const isAnvil = chainKey === "anvil";

  const [isOpen, setIsOpen] = useState(false);
  const [warping, setWarping] = useState(false);
  const [warpError, setWarpError] = useState<string | null>(null);

  async function handleWarp(seconds: number) {
    setWarpError(null);
    setWarping(true);
    try {
      await warpChainTime(seconds);
      await refreshPots();
    } catch (err) {
      setWarpError(
        err instanceof Error ? err.message : "Could not warp Anvil time."
      );
    } finally {
      setWarping(false);
    }
  }

  return (
    <div className="no-print">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="btn btn-sm fixed bottom-4 right-4 z-[var(--z-sticky-nav)] shadow-md"
        aria-expanded={isOpen}
        aria-controls="demo-panel-drawer"
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        <span>Demo panel</span>
      </button>

      {isOpen && (
        <aside
          id="demo-panel-drawer"
          aria-label="Developer demo panel"
          className="fixed bottom-16 right-4 left-4 sm:left-auto sm:w-[400px] max-h-[78dvh] overflow-y-auto z-[var(--z-modal)] entry"
        >
          <div className="entry-head flex items-center justify-between gap-3">
            <div>
              <h2 className="section-heading text-[var(--color-paper-2)]">
                Demo panel
              </h2>
              <p className="num text-xs opacity-85 mt-0.5">
                {formatChainDateTime(chainTime)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="btn btn-sm"
              aria-label="Close demo panel"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="p-4 flex flex-col gap-4 text-sm">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-[var(--color-muted)]">
                Anvil accounts 1..6 (account 0 deployer:{" "}
                <span className="num">
                  {ANVIL_DEPLOYER_ADDRESS.slice(0, 8)}...
                </span>
                )
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {DEMO_PERSONAS.map((persona) => {
                  const active =
                    user?.email.toLowerCase() ===
                    persona.user.email.toLowerCase();
                  return (
                    <button
                      key={persona.user.id}
                      type="button"
                      onClick={() =>
                        void signIn(persona.user.email, persona.user.role)
                      }
                      className={
                        active ? "btn btn-primary btn-sm" : "btn btn-sm"
                      }
                      aria-pressed={active}
                    >
                      <span className="truncate">
                        #{persona.anvilIndex} {persona.user.name.split(" ")[0]}{" "}
                        ({persona.user.role})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {isAnvil ? (
              <div className="pt-3 border-t border-[var(--color-rule)] flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--color-muted)]">
                    Anvil time-warp (evm_increaseTime + evm_mine)
                  </span>
                  <Clock
                    size={14}
                    className="text-[var(--color-muted)]"
                    aria-hidden="true"
                  />
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  <button
                    type="button"
                    disabled={warping}
                    onClick={() => void handleWarp(30)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+30s</span>
                  </button>
                  <button
                    type="button"
                    disabled={warping}
                    onClick={() => void handleWarp(120)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+2m</span>
                  </button>
                  <button
                    type="button"
                    disabled={warping}
                    onClick={() => void handleWarp(3600)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+1h</span>
                  </button>
                  <button
                    type="button"
                    disabled={warping}
                    onClick={() => void handleWarp(86400)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+1d</span>
                  </button>
                  <button
                    type="button"
                    disabled={warping}
                    onClick={() => void handleWarp(2592000)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+30d</span>
                  </button>
                </div>
                {warpError && (
                  <p className="text-xs text-[var(--color-error)]">
                    {warpError}
                  </p>
                )}
              </div>
            ) : (
              <div className="pt-3 border-t border-[var(--color-rule)] text-xs text-[var(--color-muted)]">
                Time-warp buttons are hidden on Base Sepolia. Use demo timers
                (120s cycle) instead.
              </div>
            )}

            <div className="pt-3 border-t border-[var(--color-rule)]">
              <button
                type="button"
                onClick={() => void refreshPots()}
                className="btn btn-sm w-full"
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>Refresh chain state</span>
              </button>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
