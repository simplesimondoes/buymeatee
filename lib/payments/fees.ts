import {
  isSupportedCurrency,
  isValidMinorAmount,
  type SupportedCurrency,
} from "@/lib/payments/currency";

/**
 * The single authoritative fee calculation (ADR-009).
 *
 * Pure module: configuration is injected so the same function backs the
 * server (authoritative, from lib/payments/config.ts) and the browser
 * estimate (from a server-rendered snapshot). All amounts are integer minor
 * units; all arithmetic is integer arithmetic.
 *
 * Model — the platform fee and payment handling are added ON TOP of the
 * gift, so the recipient's destination transfer equals the gift exactly:
 *
 *   totalChargeAmount     = giftAmount + platformFeeAmount + paymentHandlingAmount
 *   applicationFeeAmount  = platformFeeAmount + paymentHandlingAmount
 *   recipientTargetAmount = totalChargeAmount - applicationFeeAmount = giftAmount
 *
 * paymentHandlingAmount covers Stripe's processing charge on the WHOLE total
 * (which includes the handling amount itself), so it is grossed up:
 *
 *   handling >= (total * feePercent + fixedFee)
 *   handling  = ceil(((gift + platformFee) * feeBps + fixed * 10000) / (10000 - feeBps))
 *
 * Stripe's real charge varies by card type and country; this is a documented
 * commercial assumption, not a claim of Stripe's exact fee (see
 * docs/stripe-connect-setup.md).
 */

export interface FeeConfig {
  /** Identifies the pricing assumptions; stored on every gift. */
  feeModelVersion: string;
  /** Platform fee in basis points of the gift amount (500 = 5%). */
  platformFeeBps: number;
  /**
   * Blended processing percentage in basis points of the total, PER CURRENCY
   * (250 = 2.5%). Per-currency because domestic card rates differ materially by
   * market — a single global figure that suits UK cards under-collects on every
   * US one.
   */
  paymentFeeBps: Record<SupportedCurrency, number>;
  /** Assumed fixed processing fee per payment, minor units, per currency. */
  paymentFeeFixed: Record<SupportedCurrency, number>;
  /** Inclusive bounds for the gift amount, minor units, per currency. */
  minimumGift: Record<SupportedCurrency, number>;
  maximumGift: Record<SupportedCurrency, number>;
}

export interface FeeBreakdown {
  currency: SupportedCurrency;
  giftAmount: number;
  platformFeeAmount: number;
  paymentHandlingAmount: number;
  applicationFeeAmount: number;
  totalChargeAmount: number;
  /** What the connected account receives from the destination charge. */
  recipientTargetAmount: number;
  feeModelVersion: string;
}

export type FeeCalculationError =
  | "unsupported-currency"
  | "invalid-amount"
  | "below-minimum"
  | "above-maximum";

export type FeeCalculationResult =
  | { ok: true; breakdown: FeeBreakdown }
  | { ok: false; error: FeeCalculationError };

/** Integer division rounding half away from zero (inputs are non-negative). */
function divideRoundHalfUp(numerator: number, denominator: number): number {
  return Math.floor((numerator + denominator / 2) / denominator);
}

function divideRoundUp(numerator: number, denominator: number): number {
  return Math.ceil(numerator / denominator);
}

/**
 * The fee arithmetic for a known gift amount, without bound checks. Both public
 * entry points go through here so the two modes can never round differently.
 */
function breakdownFor(
  giftAmount: number,
  currency: SupportedCurrency,
  config: FeeConfig,
): FeeBreakdown {
  const platformFeeAmount = divideRoundHalfUp(
    giftAmount * config.platformFeeBps,
    10_000,
  );

  const fixed = config.paymentFeeFixed[currency];
  const feeBps = config.paymentFeeBps[currency];
  const paymentHandlingAmount =
    feeBps === 0 && fixed === 0
      ? 0
      : divideRoundUp(
          (giftAmount + platformFeeAmount) * feeBps + fixed * 10_000,
          10_000 - feeBps,
        );

  const totalChargeAmount =
    giftAmount + platformFeeAmount + paymentHandlingAmount;
  const applicationFeeAmount = platformFeeAmount + paymentHandlingAmount;

  return {
    currency,
    giftAmount,
    platformFeeAmount,
    paymentHandlingAmount,
    applicationFeeAmount,
    totalChargeAmount,
    recipientTargetAmount: totalChargeAmount - applicationFeeAmount,
    feeModelVersion: config.feeModelVersion,
  };
}

/**
 * Costs-covered mode (the default): the supporter pays the gift PLUS the fees,
 * so the recipient's destination transfer equals the gift exactly.
 */
export function calculateFees(
  giftAmount: unknown,
  currency: unknown,
  config: FeeConfig,
): FeeCalculationResult {
  if (!isSupportedCurrency(currency)) {
    return { ok: false, error: "unsupported-currency" };
  }
  if (!isValidMinorAmount(giftAmount) || giftAmount <= 0) {
    return { ok: false, error: "invalid-amount" };
  }
  if (giftAmount < config.minimumGift[currency]) {
    return { ok: false, error: "below-minimum" };
  }
  if (giftAmount > config.maximumGift[currency]) {
    return { ok: false, error: "above-maximum" };
  }
  return { ok: true, breakdown: breakdownFor(giftAmount, currency, config) };
}

/**
 * Costs-declined mode (ADR-027): the supporter pays exactly `chosenAmount` and
 * the recipient absorbs the platform fee and card processing, so their transfer
 * is what remains.
 *
 * Solved by searching `breakdownFor` for the largest gift the chosen total can
 * carry, rather than inverting the formula. That keeps ONE audited arithmetic
 * path, so `total = gift + platformFee + handling` holds exactly — the gifts
 * table's CHECK constraints depend on it — and the two modes can never drift
 * apart through rounding.
 *
 * The bounds are checked against what the SUPPORTER chose, not the derived
 * gift: a £5 minimum means "£5 is the least anyone may pay", so the recipient's
 * net is allowed to land below it.
 */
export function calculateFeesForTotal(
  chosenAmount: unknown,
  currency: unknown,
  config: FeeConfig,
): FeeCalculationResult {
  if (!isSupportedCurrency(currency)) {
    return { ok: false, error: "unsupported-currency" };
  }
  if (!isValidMinorAmount(chosenAmount) || chosenAmount <= 0) {
    return { ok: false, error: "invalid-amount" };
  }
  if (chosenAmount < config.minimumGift[currency]) {
    return { ok: false, error: "below-minimum" };
  }
  if (chosenAmount > config.maximumGift[currency]) {
    return { ok: false, error: "above-maximum" };
  }

  // totalChargeAmount is non-decreasing in giftAmount (both fee components
  // are), so a binary search finds the largest fitting gift.
  let low = 1;
  let high = chosenAmount;
  let best: FeeBreakdown | null = null;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = breakdownFor(mid, currency, config);
    if (candidate.totalChargeAmount <= chosenAmount) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (!best) {
    // The chosen amount cannot cover even a single minor unit of gift.
    return { ok: false, error: "below-minimum" };
  }
  return { ok: true, breakdown: best };
}
