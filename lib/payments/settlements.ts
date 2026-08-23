import "server-only";

import type Stripe from "stripe";

import { logPaymentEvent } from "@/lib/payments/log";
import type { GiftRow } from "@/lib/payments/types";
import { getStripeClient } from "@/lib/stripe/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Settlement capture (see supabase/migrations/20260823120000_gift_settlements.sql).
 *
 * The fee model is a blended assumption; this module records what Stripe really
 * took so the assumption can be measured instead of trusted. Called from the
 * verified webhook path and from reconciliation — never from the browser.
 *
 * Every function here is best-effort by design: a settlement is bookkeeping,
 * so a failure must never fail a payment or block a creator's money.
 */

export interface GiftSettlementRow {
  id: string;
  gift_id: string;
  currency: string;
  livemode: boolean;
  fee_model_version: string;
  assumed_handling_amount: number;
  application_fee_amount: number;
  stripe_balance_transaction_id: string;
  stripe_fee_amount: number;
  stripe_net_amount: number;
  /** application_fee_amount - stripe_fee_amount; negative means a loss. */
  platform_margin_amount: number;
  captured_at: string;
  created_at: string;
  updated_at: string;
}

export type SettlementOutcome =
  | "recorded"
  | "already-recorded"
  | "unavailable"
  | "currency-mismatch"
  | "failed";

function extractId(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value) {
    const id = (value as { id: unknown }).id;
    return typeof id === "string" ? id : null;
  }
  return null;
}

/**
 * Resolve the balance transaction behind a charge. Expanded objects are used as
 * they are; a bare id is retrieved. Returns null when Stripe has not settled the
 * charge yet (asynchronous payment methods), which is a normal transient state —
 * reconciliation backfills those later.
 */
async function resolveBalanceTransaction(
  charge: Stripe.Charge | string | null,
): Promise<Stripe.BalanceTransaction | null> {
  const chargeObject = typeof charge === "object" && charge ? charge : null;
  const balanceTransaction = chargeObject?.balance_transaction ?? null;
  if (balanceTransaction && typeof balanceTransaction === "object") {
    return balanceTransaction;
  }
  const id = extractId(balanceTransaction);
  if (!id) {
    return null;
  }
  return getStripeClient().balanceTransactions.retrieve(id);
}

/**
 * Record the actual Stripe cost of a paid gift. Idempotent: the first capture
 * wins and later calls are no-ops, so webhook replays and reconciliation can
 * both run without rewriting history.
 */
export async function recordGiftSettlement(
  gift: GiftRow,
  charge: Stripe.Charge | string | null,
): Promise<SettlementOutcome> {
  let balanceTransaction: Stripe.BalanceTransaction | null;
  try {
    balanceTransaction = await resolveBalanceTransaction(charge);
  } catch (error) {
    logPaymentEvent("warn", "settlement.balance_transaction_fetch_failed", {
      gift_id: gift.id,
      reason: error instanceof Error ? error.message : "unknown",
    });
    return "failed";
  }

  if (!balanceTransaction) {
    // Not an error: the charge has not settled yet.
    return "unavailable";
  }

  // A converted payment settles in the platform's currency, so its fee is not
  // denominated in the gift's currency and cannot be compared with the
  // application fee. Flag it rather than record a misleading margin — the
  // coverage figure in /admin/analytics then shows the gap honestly.
  if (balanceTransaction.currency !== gift.currency) {
    logPaymentEvent("warn", "settlement.currency_mismatch", {
      gift_id: gift.id,
      gift_currency: gift.currency,
      settlement_currency: balanceTransaction.currency,
    });
    return "currency-mismatch";
  }

  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.from("gift_settlements").insert({
    gift_id: gift.id,
    currency: gift.currency,
    livemode: gift.livemode,
    fee_model_version: gift.fee_model_version,
    assumed_handling_amount: gift.payment_handling_amount,
    application_fee_amount: gift.application_fee_amount,
    stripe_balance_transaction_id: balanceTransaction.id,
    stripe_fee_amount: balanceTransaction.fee,
    stripe_net_amount: balanceTransaction.net,
  });

  if (error) {
    // 23505 = unique violation: another writer captured this gift first.
    if (error.code === "23505") {
      return "already-recorded";
    }
    logPaymentEvent("error", "settlement.insert_failed", {
      gift_id: gift.id,
      reason: error.message,
    });
    return "failed";
  }

  const margin = gift.application_fee_amount - balanceTransaction.fee;
  logPaymentEvent(margin < 0 ? "warn" : "info", "settlement.recorded", {
    gift_id: gift.id,
    currency: gift.currency,
    assumed_handling: gift.payment_handling_amount,
    actual_stripe_fee: balanceTransaction.fee,
    platform_margin: margin,
  });
  return "recorded";
}

/**
 * Paid gifts with no settlement row yet — the backfill queue, oldest first.
 * The anti-join runs in Postgres (`gifts_missing_settlement`) so this stays
 * O(missing) and always makes progress; doing it in application code would mean
 * shipping every settled gift id into a NOT IN filter.
 */
export async function findGiftsMissingSettlement(
  livemode: boolean,
  limit = 100,
): Promise<GiftRow[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.rpc("gifts_missing_settlement", {
    p_livemode: livemode,
    p_limit: limit,
  });
  if (error) {
    throw new Error(`Missing-settlement query failed: ${error.message}`);
  }
  return (data ?? []) as GiftRow[];
}
