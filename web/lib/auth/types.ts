export type UserRole = "roommate" | "landlord" | "mediator";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
  anvilIndex?: number;
}

export interface TxCall {
  to: `0x${string}`;
  data?: `0x${string}`;
  value?: bigint;
  label?: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  address: `0x${string}` | null;
  isLoading: boolean;
  signIn: (email: string, role?: UserRole) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  sendTx: (calls: TxCall[]) => Promise<`0x${string}`>;
}
