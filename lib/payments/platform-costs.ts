import "server-only";

import type Stripe from "stripe";

import { logPaymentEvent } from "@/lib/payments/log";
import { getStripeClient, isLivemode } from "@/lib/stripe/server";

/**
 * Platform costs that are NOT attributable to a gift.
 *
 * `gift_settlements` (ADR-026) measures the Stripe fee on each charge, which
 * answers "is our fee model right?". It cannot answer "is the platform costing
 * me money?", because the costs that dominate at low volume are not per-charge
 * at all: Connect bills a monthly fee per active connected account regardless of
 * volume, payouts and currency conversion carry their own fees, and a dispute
 * fee dwarfs the margin on any single gift.
 *
 * Those live only in Stripe's balance-transaction ledger, so this module reads
 * them there. Read-only, no local table: this is the operator's own accounting
 * data and storing a second copy would just create something to reconcile.
 */

/** Grouped cost line, minor units. Amounts are negative — they are costs. */
export interface PlatformCostLine {
  currency: string;
  label: PlatformCostLabel;
  amount: number;
  count: number;
}

export type PlatformCostLabel =
  | "connectAccountBilling"
  | "connectVolumeBilling"
  | "payoutFees"
  | "currencyConversion"
  | "multicurrencySettlement"
  | "disputes"
  | "otherStripeFees";

export interface PlatformCostSummary {
  sinceIso: string;
  untilIso: string;
  lines: PlatformCostLine[];
  /** Net non-gift cost per currency over the window (negative = cost). */
  totalsByCurrency: Record<string, number>;
  /** True when the scan hit its cap, so figures are a floor not a total. */
  truncated: boolean;
  /** False when Stripe is not configured — callers show an honest empty state. */
  available: boolean;
}

/**
 * Classify a ledger line from its description. Stripe's descriptions are stable
 * enough to group on but are not a documented API, so anything unrecognised
 * lands in `otherStripeFees` rather than being dropped — a cost we cannot label
 * is still a cost, and silently discarding it would understate the total.
 */
export function classifyCost(
  reportingCategory: string,
  description: string | null,
): PlatformCostLabel {
  if (reportingCategory === "dispute") return "disputes";
  const text = (description ?? "").toLowerCase();
  if (text.includes("active account")) return "connectAccountBilling";
  if (text.includes("volume billing")) return "connectVolumeBilling";
  if (text.includes("payout fee")) return "payoutFees";
  if (text.includes("fx fee") || text.includes("conversion")) {
    return "currencyConversion";
  }
  if (text.includes("multicurrency settlement")) {
    return "multicurrencySettlement";
  }
  if (text.includes("dispute")) return "disputes";
  return "otherStripeFees";
}

/** Categories that represent platform cost rather than gift flow. */
const COST_CATEGORIES = new Set(["fee", "dispute"]);

const PAGE_SIZE = 100;
const MAX_PAGES = 5;
const DAY_MS = 86_400_000;

export async function getPlatformCostSummary(
  days = 30,
  now: Date = new Date(),
): Promise<PlatformCostSummary> {
  const until = now;
  const since = new Date(now.getTime() - days * DAY_MS);
  const empty: PlatformCostSummary = {
    sinceIso: since.toISOString(),
    untilIso: until.toISOString(),
    lines: [],
    totalsByCurrency: {},
    truncated: false,
    available: false,
  };

  let stripe: Stripe;
  try {
    stripe = getStripeClient();
  } catch {
    return empty;
  }

  const grouped = new Map<string, PlatformCostLine>();
  const totals: Record<string, number> = {};
  let truncated = false;

  try {
    let startingAfter: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const batch = await stripe.balanceTransactions.list({
        limit: PAGE_SIZE,
        created: { gte: Math.floor(since.getTime() / 1000) },
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      });
      for (const txn of batch.data) {
        if (!COST_CATEGORIES.has(txn.reporting_category)) continue;
        const label = classifyCost(txn.reporting_category, txn.description);
        const key = `${txn.currency}:${label}`;
        const line = grouped.get(key) ?? {
          currency: txn.currency,
          label,
          amount: 0,
          count: 0,
        };
        line.amount += txn.net;
        line.count += 1;
        grouped.set(key, line);
        totals[txn.currency] = (totals[txn.currency] ?? 0) + txn.net;
      }
      if (!batch.has_more) break;
      startingAfter = batch.data.at(-1)?.id;
      if (!startingAfter) break;
      if (page === MAX_PAGES - 1) truncated = true;
    }
  } catch (error) {
    logPaymentEvent("error", "platform_costs.fetch_failed", {
      livemode: isLivemode(),
      reason: error instanceof Error ? error.message : "unknown",
    });
    return empty;
  }

  const lines = [...grouped.values()].sort(
    (a, b) => a.currency.localeCompare(b.currency) || a.amount - b.amount,
  );

  return {
    sinceIso: since.toISOString(),
    untilIso: until.toISOString(),
    lines,
    totalsByCurrency: totals,
    truncated,
    available: true,
  };
}
