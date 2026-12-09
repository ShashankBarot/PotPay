"use client";

import React, { useState } from "react";
import { Clock, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { DEMO_PERSONAS } from "@/lib/auth/AuthProvider";
import { useAuth } from "@/lib/auth/useAuth";
import { getActiveChainKey } from "@/lib/chains";
import {
  advanceChainTime,
  formatChainDateTime,
  useChainTime,
} from "@/lib/chainTime";
import { usePotStore } from "@/lib/pot-store";

export function DemoPanel() {
  const { user, signIn } = useAuth();
  const { keeperEnabled, setKeeperEnabled, resetDemo } = usePotStore();
  const chainTime = useChainTime();
  const chainKey = getActiveChainKey();
  const isAnvil = chainKey === "anvil";

  const [isOpen, setIsOpen] = useState(false);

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
                Persona switcher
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
                        signIn(persona.user.email, persona.user.role)
                      }
                      className={
                        active ? "btn btn-primary btn-sm" : "btn btn-sm"
                      }
                      aria-pressed={active}
                    >
                      <span className="truncate">
                        {persona.user.name.split(" ")[0]} ({persona.user.role})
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
                    Anvil time-warp (block.timestamp)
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
                    onClick={() => advanceChainTime(30)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+30s</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => advanceChainTime(120)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+2m</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => advanceChainTime(3600)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+1h</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => advanceChainTime(86400)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+1d</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => advanceChainTime(2592000)}
                    className="btn btn-sm px-1"
                  >
                    <span className="num">+30d</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="pt-3 border-t border-[var(--color-rule)] text-xs text-[var(--color-muted)]">
                Time-warp buttons are hidden on Base Sepolia. Use demo timers
                (120s cycle) instead.
              </div>
            )}

            <div className="pt-3 border-t border-[var(--color-rule)] flex items-center justify-between gap-3">
              <div>
                <span className="font-medium block text-[var(--color-ink)]">
                  Keeper automation
                </span>
                <span className="text-xs text-[var(--color-muted)]">
                  Auto-calls release() and markFailed() on due timestamps
                </span>
              </div>
              <button
                type="button"
                onClick={() => setKeeperEnabled(!keeperEnabled)}
                className={
                  keeperEnabled ? "btn btn-primary btn-sm" : "btn btn-sm"
                }
                aria-pressed={keeperEnabled}
              >
                {keeperEnabled ? "On" : "Off"}
              </button>
            </div>

            <div className="pt-3 border-t border-[var(--color-rule)]">
              <button
                type="button"
                onClick={resetDemo}
                className="btn btn-sm w-full"
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Reset mock chain state</span>
              </button>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
