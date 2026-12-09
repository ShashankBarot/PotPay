"use client";

import React, {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  getAddress,
} from "viem";
import {
  createActivePublicClient,
  createActiveWalletClient,
} from "@/lib/chains";
import { refreshChainTime } from "@/lib/chainTime";
import { formatChainError } from "@/lib/errors";
import type {
  AuthContextValue,
  AuthUser,
  TxCall,
  UserRole,
} from "./types";

const STORAGE_KEY = "potpay.anvil.auth.v1";
const AUTH_EVENT = "potpay-auth-change";

/**
 * Anvil account 0 is reserved as deployer; accounts 1..6 map to the 6 personas.
 * Unlocked JSON-RPC accounts only (never private keys in code).
 */
export const ANVIL_DEPLOYER_ADDRESS =
  "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" as const;

export interface DemoPersona {
  user: AuthUser;
  address: `0x${string}`;
  anvilIndex: number;
}

export const DEMO_PERSONAS: DemoPersona[] = [
  {
    anvilIndex: 1,
    user: {
      id: "arjun",
      name: "Arjun Nair",
      email: "arjun@potpay.example",
      role: "roommate",
      emailVerified: true,
      anvilIndex: 1,
    },
    address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  },
  {
    anvilIndex: 2,
    user: {
      id: "meera",
      name: "Meera Krishnan",
      email: "meera@potpay.example",
      role: "roommate",
      emailVerified: true,
      anvilIndex: 2,
    },
    address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  },
  {
    anvilIndex: 3,
    user: {
      id: "kabir",
      name: "Kabir Sen",
      email: "kabir@potpay.example",
      role: "roommate",
      emailVerified: true,
      anvilIndex: 3,
    },
    address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  },
  {
    anvilIndex: 4,
    user: {
      id: "isha",
      name: "Isha Patel",
      email: "isha@potpay.example",
      role: "roommate",
      emailVerified: true,
      anvilIndex: 4,
    },
    address: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
  },
  {
    anvilIndex: 5,
    user: {
      id: "rao",
      name: "Mr. Rao",
      email: "rao.landlord@potpay.example",
      role: "landlord",
      emailVerified: true,
      anvilIndex: 5,
    },
    address: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
  },
  {
    anvilIndex: 6,
    user: {
      id: "mediator",
      name: "Mediator",
      email: "mediator@potpay.example",
      role: "mediator",
      emailVerified: true,
      anvilIndex: 6,
    },
    address: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
  },
];

export const MEDIATOR_PERSONA = DEMO_PERSONAS[5];

export function getPersonaNameByAddress(
  address?: string | null
): string | undefined {
  if (!address) return undefined;
  const lower = address.toLowerCase();
  return DEMO_PERSONAS.find((p) => p.address.toLowerCase() === lower)?.user
    .name;
}

let cachedRawSession: string | null = null;
let cachedParsedSession: DemoPersona | null = null;

function readStoredSession(): DemoPersona | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRawSession) {
      return cachedParsedSession;
    }
    cachedRawSession = raw;
    if (!raw) {
      cachedParsedSession = null;
      return null;
    }
    const parsed = JSON.parse(raw) as DemoPersona;
    cachedParsedSession =
      parsed?.user?.email && parsed?.address ? parsed : null;
    return cachedParsedSession;
  } catch {
    cachedRawSession = null;
    cachedParsedSession = null;
    return null;
  }
}

function subscribeSession(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => onStoreChange();
  window.addEventListener("storage", handler);
  window.addEventListener(AUTH_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(AUTH_EVENT, handler);
  };
}

function writeStoredSession(session: DemoPersona | null) {
  try {
    if (session) {
      const serialized = JSON.stringify(session);
      window.localStorage.setItem(STORAGE_KEY, serialized);
      cachedRawSession = serialized;
      cachedParsedSession = session;
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
      cachedRawSession = null;
      cachedParsedSession = null;
    }
    window.dispatchEvent(new Event(AUTH_EVENT));
  } catch {
    // Ignore storage write failures in private browsing.
  }
}

function titleFromEmail(email: string): string {
  const local = email.split("@")[0] || "Roommate";
  const cleaned = local.replace(/[._-]+/g, " ").trim();
  if (!cleaned) return "Roommate";
  return cleaned
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const session = useSyncExternalStore(
    subscribeSession,
    readStoredSession,
    () => null
  );
  const [isLoading, setIsLoading] = useState(false);
  const [rpcAccounts, setRpcAccounts] = useState<`0x${string}`[]>([]);

  // Discover unlocked Anvil JSON-RPC accounts so personas bind dynamically to accounts 1..6.
  useEffect(() => {
    let active = true;
    const client = createActiveWalletClient();
    client
      .getAddresses()
      .then((accounts) => {
        if (active && Array.isArray(accounts)) {
          setRpcAccounts(accounts.map((a) => getAddress(a)));
        }
      })
      .catch(() => {
        // Fallback to deterministic standard Anvil addresses when RPC is offline.
      });
    return () => {
      active = false;
    };
  }, []);

  const resolvePersonaAddress = useCallback(
    (persona: DemoPersona): `0x${string}` => {
      return rpcAccounts[persona.anvilIndex] ?? persona.address;
    },
    [rpcAccounts]
  );

  const signIn = useCallback(
    async (email: string, role: UserRole = "roommate"): Promise<AuthUser> => {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !normalized.includes("@")) {
        throw new Error("Enter a valid email address to continue.");
      }

      const matched = DEMO_PERSONAS.find(
        (persona) => persona.user.email.toLowerCase() === normalized
      );

      let nextSession: DemoPersona;
      if (matched) {
        nextSession = {
          ...matched,
          address: resolvePersonaAddress(matched),
        };
      } else {
        // Map custom emails to unlocked Anvil accounts (7..9 for roommates, 5 for landlord, 6 for mediator)
        const fallbackIndex =
          role === "landlord" ? 5 : role === "mediator" ? 6 : 7;
        const fallbackAddr =
          rpcAccounts[fallbackIndex] ??
          (fallbackIndex === 5
            ? DEMO_PERSONAS[4].address
            : fallbackIndex === 6
            ? DEMO_PERSONAS[5].address
            : ("0x14dC79964da2C08b23698B3D3cc7Ca32193d9955" as `0x${string}`));

        nextSession = {
          anvilIndex: fallbackIndex,
          user: {
            id: normalized,
            name: titleFromEmail(normalized),
            email: normalized,
            role,
            emailVerified: true,
            anvilIndex: fallbackIndex,
          },
          address: fallbackAddr,
        };
      }

      writeStoredSession(nextSession);
      return nextSession.user;
    },
    [resolvePersonaAddress, rpcAccounts]
  );

  const signOut = useCallback(async () => {
    writeStoredSession(null);
  }, []);

  const sendTx = useCallback(
    async (calls: TxCall[]): Promise<`0x${string}`> => {
      if (calls.length === 0) {
        throw new Error("No transaction calls provided.");
      }
      const activeAddress = session?.address;
      if (!activeAddress) {
        throw new Error("Sign in first to select an Anvil account.");
      }

      const publicClient = createActivePublicClient();
      const walletClient = createActiveWalletClient(activeAddress);

      setIsLoading(true);
      try {
        let lastHash: `0x${string}` | undefined;
        for (const call of calls) {
          // Pre-flight eth_call gives rich revert selector decoding before broadcasting.
          try {
            await publicClient.call({
              account: activeAddress,
              to: call.to,
              data: call.data,
              value: call.value,
            });
          } catch (simErr) {
            throw new Error(formatChainError(simErr));
          }

          const hash = await walletClient.sendTransaction({
            account: activeAddress,
            to: call.to,
            data: call.data,
            value: call.value,
          });
          const receipt = await publicClient.waitForTransactionReceipt({
            hash,
          });
          if (receipt.status === "reverted") {
            throw new Error("Transaction reverted on-chain.");
          }
          lastHash = hash;
        }
        await refreshChainTime();
        if (!lastHash) {
          throw new Error("Transaction failed to produce a hash.");
        }
        return lastHash;
      } catch (err) {
        throw new Error(formatChainError(err));
      } finally {
        setIsLoading(false);
      }
    },
    [session]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      address: session?.address ?? null,
      isLoading,
      signIn,
      signOut,
      sendTx,
    }),
    [session, isLoading, signIn, signOut, sendTx]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
