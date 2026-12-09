export type UserRole = "roommate" | "landlord";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
}

export interface SendTxRequest {
  label: string;
  amountInr?: number;
  to?: `0x${string}`;
}

export interface SendTxResult {
  txRef: string;
  explorerUrl: string;
  networkFeeInr: number;
  confirmedAt: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  address: `0x${string}` | null;
  isLoading: boolean;
  signIn: (email: string, role?: UserRole) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  sendTx: (request: SendTxRequest) => Promise<SendTxResult>;
}
