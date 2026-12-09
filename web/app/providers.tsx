"use client";

import React, { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { wagmiConfig } from "@/lib/chains";
import { AuthProvider } from "@/lib/auth/AuthProvider";
import { PotStoreProvider } from "@/lib/pot-store";

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <PotStoreProvider>{children}</PotStoreProvider>
        </AuthProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
