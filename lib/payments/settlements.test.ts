import { beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";

import { recordGiftSettlement } from "@/lib/payments/settlements";
import type { GiftRow } from "@/lib/payments/types";

/**
 * Settlement capture: reading Stripe's ACTUAL fee for a paid gift. The subtle
 * rules are that a converted payment must never be compared against an
 * application fee in a different currency, and that capture is idempotent so
 * webhook replays and reconciliation can both run.
 */

type Row = Record<string, unknown>;

let inserted: Row[] = [];
let insertError: { code?: string; message: string } | null = null;
const retrieveBalanceTransaction = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => ({
    from: () => ({
      insert: (payload: Row) => {
        if (insertError) {
          return Promise.resolve({ data: null, error: insertError });
        }
        inserted.push(payload);
        return Promise.resolve({ data: payload, error: null });
      },
    }),
  }),
}));

vi.mock("@/lib/stripe/server", () => ({
  getStripeClient: () => ({
    balanceTransactions: { retrieve: retrieveBalanceTransaction },
  }),
  isLivemode: () => false,
}));

vi.mock("@/lib/payments/log", () => ({ logPaymentEvent: vi.fn() }));

function gift(overrides: Partial<GiftRow> = {}): GiftRow {
  return {
    id: "gift-1",
    currency: "gbp",
    livemode: false,
    fee_model_version: "2026-08-v2",
    gift_amount: 500,
    platform_fee_amount: 25,
    payment_handling_amount: 34,
    application_fee_amount: 59,
    total_amount: 559,
    ...overrides,
  } as GiftRow;
}

function balanceTransaction(
  overrides: Partial<Stripe.BalanceTransaction> = {},
): Stripe.BalanceTransaction {
  return {
    id: "txn_1",
    currency: "gbp",
    fee: 34,
    net: 525,
    ...overrides,
  } as Stripe.BalanceTransaction;
}

function charge(balance: unknown): Stripe.Charge {
  return { id: "ch_1", balance_transaction: balance } as Stripe.Charge;
}

beforeEach(() => {
  inserted = [];
  insertError = null;
  retrieveBalanceTransaction.mockReset();
});

describe("recordGiftSettlement", () => {
  it("records the actual fee from an expanded balance transaction", async () => {
    const outcome = await recordGiftSettlement(
      gift(),
      charge(balanceTransaction({ fee: 38, net: 521 })),
    );
    expect(outcome).toBe("recorded");
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      gift_id: "gift-1",
      assumed_handling_amount: 34,
      application_fee_amount: 59,
      stripe_fee_amount: 38,
      stripe_net_amount: 521,
      stripe_balance_transaction_id: "txn_1",
    });
    // No extra API call when the object is already expanded.
    expect(retrieveBalanceTransaction).not.toHaveBeenCalled();
  });

  it("retrieves the balance transaction when only an id is present", async () => {
    retrieveBalanceTransaction.mockResolvedValue(balanceTransaction());
    const outcome = await recordGiftSettlement(gift(), charge("txn_1"));
    expect(outcome).toBe("recorded");
    expect(retrieveBalanceTransaction).toHaveBeenCalledWith("txn_1");
  });

  it("refuses to compare a fee settled in another currency", async () => {
    // A converted payment: the fee is in the platform's currency, so setting it
    // against a GBP application fee would invent a meaningless margin.
    const outcome = await recordGiftSettlement(
      gift({ currency: "gbp" }),
      charge(balanceTransaction({ currency: "eur", fee: 40 })),
    );
    expect(outcome).toBe("currency-mismatch");
    expect(inserted).toHaveLength(0);
  });

  it("reports unavailable when the charge has not settled yet", async () => {
    const outcome = await recordGiftSettlement(gift(), charge(null));
    expect(outcome).toBe("unavailable");
    expect(inserted).toHaveLength(0);
  });

  it("reports unavailable when there is no charge at all", async () => {
    expect(await recordGiftSettlement(gift(), null)).toBe("unavailable");
  });

  it("treats a unique violation as already recorded, not a failure", async () => {
    insertError = { code: "23505", message: "duplicate key" };
    const outcome = await recordGiftSettlement(
      gift(),
      charge(balanceTransaction()),
    );
    expect(outcome).toBe("already-recorded");
  });

  it("reports a failure for any other insert error", async () => {
    insertError = { code: "42501", message: "permission denied" };
    expect(
      await recordGiftSettlement(gift(), charge(balanceTransaction())),
    ).toBe("failed");
  });

  it("captures a negative margin rather than rejecting it", async () => {
    // Stripe took more than the whole application fee — the signal that makes
    // this instrumentation worth having.
    const outcome = await recordGiftSettlement(
      gift({ application_fee_amount: 27, payment_handling_amount: 22 }),
      charge(balanceTransaction({ fee: 38 })),
    );
    expect(outcome).toBe("recorded");
    expect(inserted[0]).toMatchObject({
      application_fee_amount: 27,
      stripe_fee_amount: 38,
    });
  });
});
