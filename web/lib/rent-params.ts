export enum NextAction {
  None = 0,
  JoinPot = 1,
  ClaimLandlord = 2,
  Contribute = 3,
  Withdraw = 4,
  TriggerRelease = 5,
  ClaimRefund = 6,
  Wait = 7,
}

export const NEXT_ACTION_LABELS: Record<NextAction, string> = {
  [NextAction.None]: "Completed",
  [NextAction.JoinPot]: "Join pot",
  [NextAction.ClaimLandlord]: "Claim landlord slot",
  [NextAction.Contribute]: "Pay share",
  [NextAction.Withdraw]: "Cancel contribution",
  [NextAction.TriggerRelease]: "Trigger release",
  [NextAction.ClaimRefund]: "Claim refund",
  [NextAction.Wait]: "Wait for cycle",
};

/**
 * Frozen 17-field RentPot.RentParams struct (architecture section 14).
 */
export interface RentParams {
  token: `0x${string}`;
  rentAmount: bigint;
  cycles: bigint;
  period: bigint;
  firstDue: bigint;
  grace: bigint;
  cancelWindow: bigint;
  refundAfter: bigint;
  memberTarget: bigint;
  joinCodeHash: `0x${string}`;
  landlordCodeHash: `0x${string}`;
  landlordNameHash: `0x${string}`;
  depositAmount: bigint;
  mediator: `0x${string}`;
  claimWindow: bigint;
  disputeWindow: bigint;
  mediatorTimeout: bigint;
}

export interface TimerPreset {
  period: bigint;
  grace: bigint;
  cancelWindow: bigint;
  refundAfter: bigint;
  claimWindow: bigint;
  disputeWindow: bigint;
  mediatorTimeout: bigint;
}

export const DEMO_TIMERS_PRESET: TimerPreset = {
  period: 120n,
  grace: 30n,
  cancelWindow: 30n,
  refundAfter: 60n,
  claimWindow: 60n,
  disputeWindow: 60n,
  mediatorTimeout: 90n,
};

export const STANDARD_TIMERS_PRESET: TimerPreset = {
  period: 2_592_000n, // 30 days
  grace: 86_400n, // 1 day
  cancelWindow: 259_200n, // 3 days
  refundAfter: 604_800n, // 7 days
  claimWindow: 604_800n, // 7 days
  disputeWindow: 259_200n, // 3 days
  mediatorTimeout: 604_800n, // 7 days
};

export function computeLeaseEnd(
  firstDue: bigint,
  cycles: bigint,
  period: bigint
): bigint {
  return firstDue + cycles * period;
}

const ZERO_ADDRESS = `0x${"0".repeat(40)}` as const;
const ZERO_BYTES32 = `0x${"0".repeat(64)}` as const;

export interface RentParamsValidationResult {
  valid: boolean;
  fieldErrors: Partial<Record<keyof RentParams, string>>;
  summaryError?: string;
}

/**
 * Mirrors RentPot.sol constructor validation rules (section 14).
 */
export function validateRentParams(
  params: RentParams,
  chainTime: number,
  creatorAddress?: `0x${string}`
): RentParamsValidationResult {
  const fieldErrors: Partial<Record<keyof RentParams, string>> = {};

  if (!/^0x[0-9a-fA-F]{40}$/.test(params.token) || params.token === ZERO_ADDRESS) {
    fieldErrors.token = "Token address must be nonzero.";
  }
  if (params.rentAmount <= 0n) {
    fieldErrors.rentAmount = "Monthly rent must be greater than zero.";
  }
  if (params.cycles < 1n) {
    fieldErrors.cycles = "Cycles must be at least 1.";
  }
  if (params.period <= 0n) {
    fieldErrors.period = "Period must be greater than zero.";
  }
  if (params.firstDue <= BigInt(chainTime)) {
    fieldErrors.firstDue = "First due timestamp must be strictly in the future.";
  }
  if (params.refundAfter <= params.grace) {
    fieldErrors.refundAfter =
      "Refund deadline (refundAfter) must be strictly greater than grace.";
  }
  if (params.cancelWindow >= params.period) {
    fieldErrors.cancelWindow =
      "Cancel window must be strictly shorter than the cycle period.";
  }
  if (params.memberTarget < 2n) {
    fieldErrors.memberTarget = "Member target must be at least 2 roommates.";
  }
  if (params.joinCodeHash === ZERO_BYTES32) {
    fieldErrors.joinCodeHash = "Roommate join code hash must be nonzero.";
  }
  if (params.landlordCodeHash === ZERO_BYTES32) {
    fieldErrors.landlordCodeHash = "Landlord code hash must be nonzero.";
  }
  if (
    !/^0x[0-9a-fA-F]{40}$/.test(params.mediator) ||
    params.mediator === ZERO_ADDRESS
  ) {
    fieldErrors.mediator = "Set a valid nonzero mediator address.";
  } else if (
    creatorAddress &&
    params.mediator.toLowerCase() === creatorAddress.toLowerCase()
  ) {
    fieldErrors.mediator = "Mediator must be different from the creator.";
  }
  if (params.claimWindow <= 0n) {
    fieldErrors.claimWindow = "Claim window must be greater than zero.";
  }
  if (params.disputeWindow <= 0n) {
    fieldErrors.disputeWindow = "Dispute window must be greater than zero.";
  }
  if (params.mediatorTimeout <= 0n) {
    fieldErrors.mediatorTimeout = "Mediator timeout must be greater than zero.";
  }

  const firstMsg = Object.values(fieldErrors)[0];
  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    summaryError: firstMsg,
  };
}
