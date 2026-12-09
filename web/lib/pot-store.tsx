"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAuth } from "./auth/useAuth";
import { createActivePublicClient, getActiveChainKey } from "./chains";
import { refreshChainTime } from "./chainTime";
import type { RentPotRecord, RentReleasedReceipt } from "./pot-types";
import { fetchChainSnapshot } from "./pots";

interface PotStoreContextValue {
  pots: RentPotRecord[];
  receipts: RentReleasedReceipt[];
  userUsdcBalance: bigint;
  faucetAvailableAt: number;
  contractsDeployed: boolean;
  rpcReachable: boolean;
  isLoading: boolean;
  loadError: string | null;
  refreshPots: () => Promise<void>;
  getPot: (id: string) => RentPotRecord | undefined;
  getReceipt: (id: string) => RentReleasedReceipt | undefined;
}

const PotStoreContext = createContext<PotStoreContextValue | null>(null);

export function PotStoreProvider({ children }: { children: React.ReactNode }) {
  const { address } = useAuth();
  const [pots, setPots] = useState<RentPotRecord[]>([]);
  const [receipts, setReceipts] = useState<RentReleasedReceipt[]>([]);
  const [userUsdcBalance, setUserUsdcBalance] = useState<bigint>(0n);
  const [faucetAvailableAt, setFaucetAvailableAt] = useState<number>(0);
  const [contractsDeployed, setContractsDeployed] = useState<boolean>(true);
  const [rpcReachable, setRpcReachable] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshPots = useCallback(async () => {
    const chainKey = getActiveChainKey();
    const publicClient = createActivePublicClient();

    try {
      const snapshot = await fetchChainSnapshot({
        publicClient,
        userAddress: address,
        chainKey,
      });
      setContractsDeployed(snapshot.contractsDeployed);
      setRpcReachable(snapshot.rpcReachable);
      setPots(snapshot.pots);
      setReceipts(snapshot.receipts);
      setUserUsdcBalance(snapshot.userUsdcBalance);
      setFaucetAvailableAt(snapshot.faucetAvailableAt);
      setLoadError(null);
      await refreshChainTime();
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to read chain state."
      );
    } finally {
      setIsLoading(false);
    }
  }, [address]);

  useEffect(() => {
    let active = true;
    const sync = async () => {
      const chainKey = getActiveChainKey();
      const publicClient = createActivePublicClient();

      try {
        const snapshot = await fetchChainSnapshot({
          publicClient,
          userAddress: address,
          chainKey,
        });
        if (!active) return;
        setContractsDeployed(snapshot.contractsDeployed);
        setRpcReachable(snapshot.rpcReachable);
        setPots(snapshot.pots);
        setReceipts(snapshot.receipts);
        setUserUsdcBalance(snapshot.userUsdcBalance);
        setFaucetAvailableAt(snapshot.faucetAvailableAt);
        setLoadError(null);
        await refreshChainTime();
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : "Failed to read chain state."
        );
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void sync();
    const timer = setInterval(() => {
      void sync();
    }, 3500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [address]);

  const getPot = useCallback(
    (id: string) => {
      const lower = id.toLowerCase();
      return pots.find(
        (pot) =>
          pot.id.toLowerCase() === lower ||
          pot.potAddress.toLowerCase() === lower
      );
    },
    [pots]
  );

  const getReceipt = useCallback(
    (id: string) => receipts.find((receipt) => receipt.id === id),
    [receipts]
  );

  const value = useMemo<PotStoreContextValue>(
    () => ({
      pots,
      receipts,
      userUsdcBalance,
      faucetAvailableAt,
      contractsDeployed,
      rpcReachable,
      isLoading,
      loadError,
      refreshPots,
      getPot,
      getReceipt,
    }),
    [
      pots,
      receipts,
      userUsdcBalance,
      faucetAvailableAt,
      contractsDeployed,
      rpcReachable,
      isLoading,
      loadError,
      refreshPots,
      getPot,
      getReceipt,
    ]
  );

  return (
    <PotStoreContext.Provider value={value}>
      {children}
    </PotStoreContext.Provider>
  );
}

export function usePotStore(): PotStoreContextValue {
  const ctx = useContext(PotStoreContext);
  if (!ctx) {
    throw new Error("usePotStore must be used inside PotStoreProvider");
  }
  return ctx;
}
