import {
  BaseError,
  ContractFunctionRevertedError,
  decodeErrorResult,
} from "viem";
import { depositEscrowAbi } from "./abi/DepositEscrow";
import { mockUSDCAbi } from "./abi/MockUSDC";
import { potFactoryAbi } from "./abi/PotFactory";
import { rentPotAbi } from "./abi/RentPot";
import { formatChainDateTime } from "./chainTime";
import { formatInrFromUsdcBase } from "./rate";

const COMBINED_ABI = [
  ...mockUSDCAbi,
  ...potFactoryAbi,
  ...rentPotAbi,
  ...depositEscrowAbi,
] as const;

export interface ErrorContext {
  shareUsdcBase?: bigint;
  cancelDeadlineTs?: number;
  availableAtTs?: number;
}

export type ContractErrorName =
  // PotFactory
  | "InvalidRentParams"
  | "InvalidPotIndex"
  | "WrongToken"
  // MockUSDC & ERC20
  | "FaucetCooldownActive"
  | "ERC20InsufficientAllowance"
  | "ERC20InsufficientBalance"
  | "ERC20InvalidApprover"
  | "ERC20InvalidReceiver"
  | "ERC20InvalidSender"
  | "ERC20InvalidSpender"
  // Shared OZ
  | "ReentrancyGuardReentrantCall"
  | "SafeERC20FailedOperation"
  // RentPot constructor & configuration
  | "InvalidCreator"
  | "InvalidToken"
  | "InvalidMemberTarget"
  | "MissingJoinCodeHash"
  | "MissingLandlordCodeHash"
  | "InvalidRentAmount"
  | "InvalidCycleCount"
  | "InvalidPeriod"
  | "InvalidFirstDue"
  | "InvalidRefundGrace"
  | "InvalidCancelWindow"
  | "InvalidMediator"
  | "MediatorIsCreator"
  | "InvalidClaimWindow"
  | "InvalidDisputeWindow"
  | "InvalidMediatorTimeout"
  // RentPot membership, invites & lifecycle
  | "MediatorCannotClaim"
  | "Unauthorized"
  | "InvalidInviteCode"
  | "InviteAlreadyUsed"
  | "NotMember"
  | "MemberAlreadyJoined"
  | "MemberLimitReached"
  | "LandlordIsMember"
  | "LandlordAlreadyClaimed"
  | "PotNotActive"
  | "PotNotDraft"
  // RentPot cycle funding & settlement
  | "InvalidCycle"
  | "WrongCycle"
  | "InvalidAmount"
  | "ShareExceeded"
  | "NothingToWithdraw"
  | "WithdrawalWindowClosed"
  | "CycleNotDue"
  | "CycleNotFunded"
  | "CycleFullyFunded"
  | "CycleAlreadySettled"
  | "RefundNotReady"
  | "CycleNotFailed"
  | "NothingToRefund"
  | "RefundAlreadyClaimed"
  | "CycleExpired"
  // DepositEscrow
  | "InvalidStatus"
  | "InvalidRentPot"
  | "ClaimWindowExpired"
  | "ClaimWindowActive"
  | "LeaseNotEnded"
  | "DisputeWindowActive"
  | "DisputeWindowExpired"
  | "MediatorTimeoutNotReached"
  | "MediatorTimeoutExpired"
  | "AlreadyDeposited"
  | "DepositWindowClosed"
  | "IncompleteTenantDeposits";

type ErrorTranslator = (ctx?: ErrorContext) => string;

export const CONTRACT_ERROR_MAP: Record<ContractErrorName, ErrorTranslator> = {
  // PotFactory
  InvalidRentParams: () =>
    "One or more pot parameters failed contract validation.",
  InvalidPotIndex: () => "Requested pot index does not exist on the factory.",
  WrongToken: () =>
    "This pot must use the factory's configured mUSDC token.",
  // MockUSDC & ERC20
  FaucetCooldownActive: (ctx) =>
    ctx?.availableAtTs
      ? `Faucet cooldown is active until ${formatChainDateTime(ctx.availableAtTs)}.`
      : "Faucet cooldown is active. Wait until the hourly limit resets.",
  ERC20InsufficientAllowance: () =>
    "Token allowance is too low. Re-run the batched approve and action step.",
  ERC20InsufficientBalance: () =>
    "Your mUSDC balance is too low. Mint test mUSDC from the faucet first.",
  ERC20InvalidApprover: () => "Invalid token approver address.",
  ERC20InvalidReceiver: () => "Invalid token receiver address.",
  ERC20InvalidSender: () => "Invalid token sender address.",
  ERC20InvalidSpender: () => "Invalid token spender address.",
  // Shared OZ
  ReentrancyGuardReentrantCall: () =>
    "Reentrant contract call rejected.",
  SafeERC20FailedOperation: () =>
    "mUSDC token transfer failed. Check your balance and allowance.",
  // RentPot constructor
  InvalidCreator: () => "A valid creator address is required.",
  InvalidToken: () => "A valid mUSDC token address is required.",
  InvalidMemberTarget: () => "A rent pot needs at least 2 roommates.",
  MissingJoinCodeHash: () => "Roommate invite hash is missing.",
  MissingLandlordCodeHash: () => "Landlord invite hash is missing.",
  InvalidRentAmount: () => "Monthly rent must be greater than zero.",
  InvalidCycleCount: () => "A rent pot must include at least 1 cycle.",
  InvalidPeriod: () => "Cycle period must be greater than zero.",
  InvalidFirstDue: () => "First due date must be strictly in the future.",
  InvalidRefundGrace: () =>
    "Refund deadline must be strictly after the grace period.",
  InvalidCancelWindow: () =>
    "Cancel window must be shorter than the cycle period.",
  InvalidMediator: () => "A valid mediator address is required.",
  MediatorIsCreator: () => "The mediator cannot be the same account as the creator.",
  InvalidClaimWindow: () => "Landlord claim window must be greater than zero.",
  InvalidDisputeWindow: () => "Tenant dispute window must be greater than zero.",
  InvalidMediatorTimeout: () => "Mediator timeout must be greater than zero.",
  // RentPot membership & invites
  MediatorCannotClaim: () =>
    "The mediator account cannot claim a roommate or landlord slot.",
  Unauthorized: () => "You are not authorized to run this action.",
  InvalidInviteCode: () =>
    "This invite link is invalid or does not match the on-chain hash.",
  InviteAlreadyUsed: () => "This invite code has already been used.",
  NotMember: () => "Only joined roommates in this pot can perform this action.",
  MemberAlreadyJoined: () => "You have already joined this rent pot.",
  MemberLimitReached: () => "All roommate slots in this pot are already filled.",
  LandlordIsMember: () =>
    "The landlord address must be different from every roommate.",
  LandlordAlreadyClaimed: () =>
    "A landlord has already claimed this rent pot.",
  PotNotActive: () =>
    "Wait until all roommates join and the landlord claims their slot.",
  PotNotDraft: () => "This pot is already active and no longer accepts joins.",
  // RentPot cycle funding & settlement
  InvalidCycle: () => "The requested cycle index is out of range.",
  WrongCycle: () =>
    "Only the earliest unsettled rent cycle can be funded or settled.",
  InvalidAmount: () => "Enter an amount greater than zero.",
  ShareExceeded: (ctx) =>
    ctx?.shareUsdcBase !== undefined
      ? `This is more than your remaining share of ${formatInrFromUsdcBase(ctx.shareUsdcBase)}.`
      : "This is more than your remaining share for this cycle.",
  NothingToWithdraw: () =>
    "You have no contribution left to withdraw in this cycle.",
  WithdrawalWindowClosed: (ctx) =>
    ctx?.cancelDeadlineTs
      ? `The cancel window closed at ${formatChainDateTime(ctx.cancelDeadlineTs)}.`
      : "The cancel window has closed for this cycle.",
  CycleNotDue: () => "Rent can be released only on or after the due date.",
  CycleNotFunded: () =>
    "Rent cannot be released until every roommate share is funded.",
  CycleFullyFunded: () =>
    "This cycle is already fully funded and cannot be marked failed.",
  CycleAlreadySettled: () => "This cycle has already been settled.",
  RefundNotReady: () =>
    "Refunds open only strictly after the refund deadline passes.",
  CycleNotFailed: () =>
    "Refunds are available only after the cycle is marked failed.",
  NothingToRefund: () =>
    "You have no unclaimed refund balance in this cycle.",
  RefundAlreadyClaimed: () =>
    "You have already claimed your refund for this item.",
  CycleExpired: () =>
    "Contributions are closed because this cycle passed its refund deadline.",
  // DepositEscrow
  InvalidStatus: () =>
    "This action is not allowed in the deposit escrow's current state.",
  InvalidRentPot: () => "Deposit escrow requires a valid RentPot address.",
  ClaimWindowExpired: () =>
    "The landlord deduction claim window has already expired.",
  ClaimWindowActive: () =>
    "Wait until the landlord claim window finishes before pulling a full refund.",
  LeaseNotEnded: () =>
    "Deductions can only be proposed strictly after the lease ends.",
  DisputeWindowActive: () =>
    "Wait until the tenant dispute window closes before finalizing.",
  DisputeWindowExpired: () =>
    "The tenant dispute window has closed for this proposal.",
  MediatorTimeoutNotReached: () =>
    "Timeout refund unlocks only after the mediator timeout is reached.",
  MediatorTimeoutExpired: () =>
    "The mediator timeout expired; only a full tenant timeout refund is allowed.",
  AlreadyDeposited: () =>
    "You have already deposited your share into escrow.",
  DepositWindowClosed: () =>
    "Tenant security deposits close once the lease end timestamp passes.",
  IncompleteTenantDeposits: () =>
    "All roommates must deposit their share before a deduction can be proposed.",
};

export const FALLBACK_CONTRACT_ERROR =
  "Transaction failed. Check the pot state and try again.";

export function mapContractError(
  errorNameOrMessage: string,
  ctx?: ErrorContext
): string {
  const keys = Object.keys(CONTRACT_ERROR_MAP) as ContractErrorName[];
  const exact = keys.find((key) => errorNameOrMessage === key);
  if (exact) {
    return CONTRACT_ERROR_MAP[exact](ctx);
  }
  const partial = keys.find((key) => errorNameOrMessage.includes(key));
  if (partial) {
    return CONTRACT_ERROR_MAP[partial](ctx);
  }
  return FALLBACK_CONTRACT_ERROR;
}

/**
 * Decodes any viem BaseError / ContractFunctionRevertedError / raw revert data
 * against the generated ABIs and returns a plain-language message.
 */
export function formatChainError(err: unknown, ctx?: ErrorContext): string {
  if (err instanceof BaseError) {
    const reverted = err.walk(
      (e) => e instanceof ContractFunctionRevertedError
    ) as ContractFunctionRevertedError | null;

    if (reverted?.data?.errorName) {
      const mergedCtx: ErrorContext = { ...ctx };
      if (
        reverted.data.errorName === "FaucetCooldownActive" &&
        Array.isArray(reverted.data.args) &&
        typeof reverted.data.args[0] === "bigint"
      ) {
        mergedCtx.availableAtTs = Number(reverted.data.args[0]);
      }
      return mapContractError(reverted.data.errorName, mergedCtx);
    }

    // Fallback: inspect raw revert data hex if present in nested cause
    const match = err.details?.match(/0x[0-9a-fA-F]{8,}/);
    if (match) {
      try {
        const decoded = decodeErrorResult({
          abi: COMBINED_ABI,
          data: match[0] as `0x${string}`,
        });
        const mergedCtx: ErrorContext = { ...ctx };
        if (
          decoded.errorName === "FaucetCooldownActive" &&
          Array.isArray(decoded.args) &&
          typeof decoded.args[0] === "bigint"
        ) {
          mergedCtx.availableAtTs = Number(decoded.args[0]);
        }
        return mapContractError(decoded.errorName, mergedCtx);
      } catch {
        // Not a known custom error selector
      }
    }

    const fromText = mapContractError(err.shortMessage || err.message, ctx);
    if (fromText !== FALLBACK_CONTRACT_ERROR) {
      return fromText;
    }
    return err.shortMessage || FALLBACK_CONTRACT_ERROR;
  }

  if (err instanceof Error) {
    const mapped = mapContractError(err.message, ctx);
    return mapped !== FALLBACK_CONTRACT_ERROR ? mapped : err.message;
  }

  return FALLBACK_CONTRACT_ERROR;
}
