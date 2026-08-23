import { describe, expect, it } from "vitest";

import { classifyCost } from "@/lib/payments/platform-costs";

/**
 * Classification of Stripe's non-gift ledger lines. The strings below are the
 * real descriptions from a BuyMeATee August 2026 balance export, so this suite
 * pins the grouping against actual Stripe output rather than a guess at it.
 */
describe("classifyCost", () => {
  it("labels the Connect billing lines that scale with sign-ups, not gifts", () => {
    expect(
      classifyCost("fee", "Connect (2026-07-01 - 2026-07-31): Active Account Billing"),
    ).toBe("connectAccountBilling");
    expect(
      classifyCost("fee", "Connect (2026-07-01 - 2026-07-31): Account Volume Billing"),
    ).toBe("connectVolumeBilling");
    expect(
      classifyCost("fee", "Connect (2026-07-01 - 2026-07-31): Payout Fee"),
    ).toBe("payoutFees");
  });

  it("labels the currency-handling lines a cross-currency charge produces", () => {
    expect(classifyCost("fee", "Stripe Fx Fee (2026-08-07)")).toBe(
      "currencyConversion",
    );
    expect(classifyCost("fee", "Multicurrency Settlement (2026-08-07)")).toBe(
      "multicurrencySettlement",
    );
  });

  it("treats the dispute reporting category as a dispute whatever the wording", () => {
    expect(classifyCost("dispute", null)).toBe("disputes");
    expect(classifyCost("dispute", "Chargeback withdrawn")).toBe("disputes");
    expect(classifyCost("fee", "Dispute fee")).toBe("disputes");
  });

  it("keeps an unrecognised cost rather than dropping it", () => {
    // Stripe's descriptions are not a documented API. A cost we cannot label is
    // still a cost, and discarding it would understate the total.
    expect(classifyCost("fee", "Some future Stripe charge")).toBe(
      "otherStripeFees",
    );
    expect(classifyCost("fee", null)).toBe("otherStripeFees");
  });

  it("is case-insensitive, since descriptions are not normalised", () => {
    expect(classifyCost("fee", "CONNECT: ACTIVE ACCOUNT BILLING")).toBe(
      "connectAccountBilling",
    );
  });
});
