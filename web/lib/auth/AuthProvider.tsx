"use client";

import React, {
  createContext,
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { bytesToHex } from "viem";
import type {
  AuthContextValue,
  AuthUser,
  TxCall,
  UserRole,
} from "./types";

const STORAGE_KEY = "potpay.mock.auth.v1";
const AUTH_EVENT = "potpay-auth-change";

export interface DemoPersona {
  user: AuthUser;
  address: `0x${string}`;
}

export const DEMO_PERSONAS: DemoPersona[] = [
  {
    user: {
      id: "arjun",
      name: "Arjun Nair",
      email: "arjun@potpay.example",
      role: "roommate",
      emailVerified: true,
    },
    address: "0xA1048F29C01E4B9031A6D5E2B790C41288C2410A",
  },
  {
    user: {
      id: "meera",
      name: "Meera Krishnan",
      email: "meera@potpay.example",
      role: "roommate",
      emailVerified: true,
    },
    address: "0xC3091B82A4410E229B7144D0182E91C504A17B20",
  },
  {
    user: {
      id: "kabir",
      name: "Kabir Sen",
      email: "kabir@potpay.example",
      role: "roommate",
      emailVerified: true,
    },
    address: "0xE7124A09F3301C827D44B1095E20F813C4091D88",
  },
  {
    user: {
      id: "isha",
      name: "Isha Patel",
      email: "isha@potpay.example",
      role: "roommate",
      emailVerified: true,
    },
    address: "0xB8213D44E9102F77C1B8A04511E67D9203F19A4C",
  },
  {
    user: {
      id: "rao",
      name: "Mr. Rao",
      email: "rao.landlord@potpay.example",
      role: "landlord",
      emailVerified: true,
    },
    address: "0xD4097C18A3229E0154B2C887E3104F6291A07D22",
  },
  {
    user: {
      id: "mediator",
      name: "Demo Mediator",
      email: "mediator@potpay.example",
      role: "mediator",
      emailVerified: true,
    },
    address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  },
];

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

function deriveSyntheticAddress(email: string): `0x${string}` {
  let hash = 2166136261;
  for (let i = 0; i < email.length; i += 1) {
    hash ^= email.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const chunk = (hash >>> 0).toString(16).padStart(8, "0");
  return `0x${chunk.repeat(5).slice(0, 40)}` as `0x${string}`;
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

function makeMockTxHash(): `0x${string}` {
  const bytes = new Uint8Array(32);
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 32; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const session = useSyncExternalStore(
    subscribeSession,
    readStoredSession,
    () => null
  );
  const [isLoading, setIsLoading] = useState(false);

  const signIn = useCallback(
    async (email: string, role: UserRole = "roommate"): Promise<AuthUser> => {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !normalized.includes("@")) {
        throw new Error("Enter a valid email address to continue.");
      }

      setIsLoading(true);
      await new Promise((resolve) => setTimeout(resolve, 250));

      const matched = DEMO_PERSONAS.find(
        (persona) => persona.user.email.toLowerCase() === normalized
      );

      const nextSession: DemoPersona = matched
        ? matched
        : {
            user: {
              id: normalized,
              name: titleFromEmail(normalized),
              email: normalized,
              role,
              emailVerified: true,
            },
            address: deriveSyntheticAddress(normalized),
          };

      writeStoredSession(nextSession);
      setIsLoading(false);
      return nextSession.user;
    },
    []
  );

  const signOut = useCallback(async () => {
    writeStoredSession(null);
  }, []);

  const sendTx = useCallback(async (calls: TxCall[]): Promise<`0x${string}`> => {
    if (calls.length === 0) {
      throw new Error("No transaction calls provided.");
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
    return makeMockTxHash();
  }, []);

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
