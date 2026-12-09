import { formatInr } from "./rate";

export interface ErrorContext {
  shareInr?: number;
  cancelDeadlineText?: string;
}

const CUSTOM_ERROR_MESSAGES: Record<
  string,
  (ctx?: ErrorContext) => string
> = {
  ShareExceeded: (ctx) =>
    ctx?.shareInr
      ? `This is more than your share of ${formatInr(ctx.shareInr)}.`
      : "This amount is more than your remaining share for this cycle.",
  CancelWindowClosed: (ctx) =>
    ctx?.cancelDeadlineText
      ? `Withdrawals closed at ${ctx.cancelDeadlineText} for this cycle.`
      : "The cancel window has closed for this cycle.",
  BadInviteCode: () =>
    "This invite link is invalid or has already been claimed.",
  LandlordAlreadyClaimed: () =>
    "A landlord has already claimed this pot.",
  CycleNotFunded: () =>
    "Rent cannot be released until every roommate share is funded.",
  TooEarlyToRelease: () =>
    "Rent can only be released on or after the cycle due date.",
  RefundNotAvailable: () =>
    "Refunds open only after the cycle refund deadline passes.",
  SameAsMember: () =>
    "The landlord address must be different from every roommate.",
};

export function mapContractError(
  codeOrMessage: string,
  ctx?: ErrorContext
): string {
  const matcher = Object.keys(CUSTOM_ERROR_MESSAGES).find((key) =>
    codeOrMessage.includes(key)
  );
  if (matcher) {
    return CUSTOM_ERROR_MESSAGES[matcher](ctx);
  }
  return "Something interrupted this action. Check your inputs and try again.";
}
