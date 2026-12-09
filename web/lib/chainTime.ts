"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPublicClient, http } from "viem";
import { getActiveChain, getActiveChainKey, getActiveRpcUrl } from "./chains";

/**
 * Fallback chain timestamp before the first block arrives from RPC.
 * All countdowns and window checks read the latest block.timestamp from chain.
 */
export const INITIAL_CHAIN_TIME = 1796806800;

const listeners = new Set<() => void>();
let latestChainTime = INITIAL_CHAIN_TIME;
let isChainConnected = false;

function notify() {
  listeners.forEach((listener) => listener());
}

function subscribeChainTime(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

function getSnapshot(): number {
  return latestChainTime;
}

function getClient() {
  return createPublicClient({
    chain: getActiveChain(),
    transport: http(getActiveRpcUrl()),
  });
}

export function getChainTime(): number {
  return latestChainTime;
}

export function getIsChainConnected(): boolean {
  return isChainConnected;
}

export async function refreshChainTime(): Promise<number> {
  try {
    const client = getClient();
    const block = await client.getBlock({ blockTag: "latest" });
    const ts = Number(block.timestamp);
    if (Number.isFinite(ts) && ts > 0) {
      isChainConnected = true;
      if (ts !== latestChainTime) {
        latestChainTime = ts;
        notify();
      }
    }
  } catch {
    isChainConnected = false;
  }
  return latestChainTime;
}

/**
 * Advances local Anvil time via evm_increaseTime / anvil_increaseTime + evm_mine.
 * Only permitted when NEXT_PUBLIC_CHAIN is anvil.
 */
export async function warpChainTime(deltaSeconds: number): Promise<number> {
  if (getActiveChainKey() !== "anvil") {
    throw new Error("Time-warp is only available on local Anvil.");
  }
  const seconds = Math.max(1, Math.floor(deltaSeconds));
  const client = getClient();

  try {
    await client.request({
      method: "anvil_increaseTime" as never,
      params: [seconds] as never,
    });
  } catch {
    await client.request({
      method: "evm_increaseTime" as never,
      params: [seconds] as never,
    });
  }

  await client.request({
    method: "evm_mine" as never,
    params: [] as never,
  });

  return refreshChainTime();
}

export function useChainTime(): number {
  const value = useSyncExternalStore(
    subscribeChainTime,
    getSnapshot,
    () => INITIAL_CHAIN_TIME
  );

  useEffect(() => {
    void refreshChainTime();
    const timer = setInterval(() => {
      void refreshChainTime();
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  return value;
}

export function formatChainDate(timestampSeconds: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(timestampSeconds * 1000));
}

export function formatChainDateTime(timestampSeconds: number): string {
  return (
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(new Date(timestampSeconds * 1000)) + " UTC"
  );
}

export function formatCountdownSeconds(
  targetTimestamp: number,
  nowChainTime: number
): string {
  const diff = Math.max(0, Math.floor(targetTimestamp - nowChainTime));
  if (diff === 0) return "00:00";
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const minutes = Math.floor((diff % 3600) / 60);
  const seconds = diff % 60;
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export interface CycleWindowState {
  dueDate: number;
  cancelDeadline: number;
  graceDeadline: number;
  refundDeadline: number;
  isDue: boolean;
  isCancelOpen: boolean;
  isPastGrace: boolean;
  isLate: boolean;
  isRefundReady: boolean;
  isContributionExpired: boolean;
}

export function getCycleWindowState(params: {
  dueDate: number;
  grace: number;
  cancelWindow: number;
  refundAfter: number;
  fundedAt: number;
  nowChainTime: number;
}): CycleWindowState {
  const { dueDate, grace, cancelWindow, refundAfter, fundedAt, nowChainTime } =
    params;
  const cancelDeadline = dueDate - cancelWindow;
  const graceDeadline = dueDate + grace;
  const refundDeadline = dueDate + refundAfter;

  const isDue = nowChainTime >= dueDate;
  const isCancelOpen = nowChainTime < cancelDeadline;
  const isPastGrace = nowChainTime > graceDeadline;
  const isLate = fundedAt > 0 && fundedAt > graceDeadline;
  const isRefundReady = nowChainTime > refundDeadline;
  const isContributionExpired = nowChainTime > refundDeadline;

  return {
    dueDate,
    cancelDeadline,
    graceDeadline,
    refundDeadline,
    isDue,
    isCancelOpen,
    isPastGrace,
    isLate,
    isRefundReady,
    isContributionExpired,
  };
}
