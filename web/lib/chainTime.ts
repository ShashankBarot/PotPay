"use client";

import { useSyncExternalStore } from "react";

/**
 * Deterministic initial block timestamp (2026-12-09T09:00:00Z) used as the
 * mocked chainTime source until wired to live block timestamps.
 * Never call Date.now() for countdowns or contract window checks.
 */
export const INITIAL_CHAIN_TIME = 1796806800;

const STORAGE_KEY = "potpay.mock.chainTime.v1";
const CHAIN_TIME_EVENT = "potpay-chain-time-change";

let memoryChainTime = INITIAL_CHAIN_TIME;

function readChainTime(): number {
  if (typeof window === "undefined") return INITIAL_CHAIN_TIME;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return memoryChainTime;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0
      ? Math.floor(parsed)
      : memoryChainTime;
  } catch {
    return memoryChainTime;
  }
}

function writeChainTime(nextSeconds: number) {
  const normalized = Math.max(1, Math.floor(nextSeconds));
  memoryChainTime = normalized;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(normalized));
      window.dispatchEvent(new Event(CHAIN_TIME_EVENT));
    } catch {
      // Ignore storage failures in private browsing.
    }
  }
}

function subscribeChainTime(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => onChange();
  window.addEventListener("storage", handler);
  window.addEventListener(CHAIN_TIME_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(CHAIN_TIME_EVENT, handler);
  };
}

export function getChainTime(): number {
  return readChainTime();
}

export function setChainTime(timestampSeconds: number): number {
  writeChainTime(timestampSeconds);
  return readChainTime();
}

export function advanceChainTime(deltaSeconds: number): number {
  const current = readChainTime();
  const next = current + Math.max(0, Math.floor(deltaSeconds));
  writeChainTime(next);
  return next;
}

export function resetChainTime(): number {
  writeChainTime(INITIAL_CHAIN_TIME);
  return INITIAL_CHAIN_TIME;
}

export function useChainTime(): number {
  return useSyncExternalStore(
    subscribeChainTime,
    readChainTime,
    () => INITIAL_CHAIN_TIME
  );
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
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(new Date(timestampSeconds * 1000)) + " UTC";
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
  // RentPot.sol: late = fundedTimestamp > dueDate + grace
  const isLate = fundedAt > 0 && fundedAt > graceDeadline;
  // RentPot.sol: markFailed requires block.timestamp > dueDate + refundAfter
  const isRefundReady = nowChainTime > refundDeadline;
  // RentPot.sol: contribute reverts CycleExpired when block.timestamp > dueDate + refundAfter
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
