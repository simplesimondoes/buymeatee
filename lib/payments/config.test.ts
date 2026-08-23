import { afterEach, describe, expect, it, vi } from "vitest";

import {
  defaultCurrencyForCountry,
  getAllowedConnectCountries,
  getFeeConfig,
  getStripeUrls,
  PRESET_GIFT_AMOUNTS,
} from "@/lib/payments/config";
import { SUPPORTED_CURRENCIES } from "@/lib/payments/currency";
import { calculateFees } from "@/lib/payments/fees";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getFeeConfig", () => {
  it("provides the documented defaults", () => {
    const config = getFeeConfig();
    expect(config.platformFeeBps).toBe(500);
    expect(config.paymentFeeBps.gbp).toBe(250);
    expect(config.paymentFeeBps.usd).toBe(320);
    expect(config.paymentFeeFixed.gbp).toBe(20);
    expect(config.paymentFeeFixed.eur).toBe(25);
    expect(config.paymentFeeFixed.usd).toBe(30);
    expect(config.paymentFeeFixed.sek).toBe(180);
    expect(config.minimumGift.gbp).toBe(500);
    expect(config.minimumGift.sek).toBe(5000);
    expect(config.maximumGift.gbp).toBe(50_000);
    expect(config.maximumGift.dkk).toBe(500_000);
    expect(config.feeModelVersion).toMatch(/^\d{4}-\d{2}-v\d+$/);
  });

  it("covers every supported currency in each amount record", () => {
    const config = getFeeConfig();
    for (const currency of SUPPORTED_CURRENCIES) {
      expect(config.paymentFeeFixed[currency]).toBeTypeOf("number");
      expect(config.minimumGift[currency]).toBeGreaterThan(0);
      expect(config.maximumGift[currency]).toBeGreaterThan(
        config.minimumGift[currency],
      );
      expect(PRESET_GIFT_AMOUNTS[currency].length).toBeGreaterThan(0);
    }
  });

  it("keeps every preset within the gift bounds", () => {
    const config = getFeeConfig();
    for (const currency of SUPPORTED_CURRENCIES) {
      for (const preset of PRESET_GIFT_AMOUNTS[currency]) {
        expect(preset).toBeGreaterThanOrEqual(config.minimumGift[currency]);
        expect(preset).toBeLessThanOrEqual(config.maximumGift[currency]);
      }
    }
  });

  it("parses percent env values as basis points via string arithmetic", () => {
    vi.stubEnv("STRIPE_PAYMENT_FEE_PERCENT", "2.9");
    expect(getFeeConfig().paymentFeeBps.gbp).toBe(290);
    vi.stubEnv("STRIPE_PAYMENT_FEE_PERCENT", "2");
    expect(getFeeConfig().paymentFeeBps.gbp).toBe(200);
    vi.stubEnv("STRIPE_PAYMENT_FEE_PERCENT", "0.25");
    expect(getFeeConfig().paymentFeeBps.gbp).toBe(25);
  });

  it("rejects malformed percent values", () => {
    vi.stubEnv("STRIPE_PAYMENT_FEE_PERCENT", "1.5%");
    expect(() => getFeeConfig()).toThrow();
    vi.stubEnv("STRIPE_PAYMENT_FEE_PERCENT", "-1");
    expect(() => getFeeConfig()).toThrow();
    vi.stubEnv("STRIPE_PAYMENT_FEE_PERCENT", "1.555");
    expect(() => getFeeConfig()).toThrow();
  });

  it("rejects malformed integer values", () => {
    vi.stubEnv("STRIPE_MINIMUM_GIFT_GBP", "1.5");
    expect(() => getFeeConfig()).toThrow();
    vi.stubEnv("STRIPE_MINIMUM_GIFT_GBP", "-100");
    expect(() => getFeeConfig()).toThrow();
  });

  it("rejects fee rates of 100% or more", () => {
    vi.stubEnv("STRIPE_PLATFORM_FEE_BPS", "10000");
    expect(() => getFeeConfig()).toThrow();
  });

  it("honours configured minimums and maximums", () => {
    vi.stubEnv("STRIPE_MINIMUM_GIFT_GBP", "250");
    vi.stubEnv("STRIPE_MAXIMUM_GIFT_EUR", "10000");
    const config = getFeeConfig();
    expect(config.minimumGift.gbp).toBe(250);
    expect(config.maximumGift.eur).toBe(10_000);
  });
});

describe("getAllowedConnectCountries", () => {
  it("defaults to the full supported set", () => {
    const list = getAllowedConnectCountries();
    expect(list).toContain("GB");
    expect(list).toContain("IE");
    expect(list).toContain("US");
    expect(list).toContain("SE");
  });

  it("parses and sanitises the override", () => {
    vi.stubEnv("STRIPE_CONNECT_ALLOWED_COUNTRIES", "gb, ie,zz1");
    expect(getAllowedConnectCountries()).toEqual(["GB", "IE"]);
  });
});

describe("defaultCurrencyForCountry", () => {
  it("maps each country to its settlement currency", () => {
    expect(defaultCurrencyForCountry("GB")).toBe("gbp");
    expect(defaultCurrencyForCountry("IE")).toBe("eur");
    expect(defaultCurrencyForCountry("US")).toBe("usd");
    expect(defaultCurrencyForCountry("CH")).toBe("chf");
    expect(defaultCurrencyForCountry("SE")).toBe("sek");
  });

  it("falls back to gbp for unknown countries", () => {
    expect(defaultCurrencyForCountry("ZZ")).toBe("gbp");
  });
});

describe("getStripeUrls", () => {
  it("derives same-origin defaults from the site URL", () => {
    const urls = getStripeUrls();
    expect(urls.connectReturnUrl).toBe(
      "https://buymeatee.com/settings/payments/return",
    );
    expect(urls.checkoutSuccessUrl).toContain("{GIFT_PUBLIC_ID}");
  });

  it("rejects off-origin overrides (no open redirects)", () => {
    vi.stubEnv("STRIPE_CONNECT_RETURN_URL", "https://evil.example/return");
    expect(() => getStripeUrls()).toThrow();
  });

  it("accepts same-origin overrides", () => {
    vi.stubEnv(
      "STRIPE_CONNECT_RETURN_URL",
      "https://buymeatee.com/custom/return",
    );
    expect(getStripeUrls().connectReturnUrl).toBe(
      "https://buymeatee.com/custom/return",
    );
  });
});

describe("the default fee model end to end", () => {
  /**
   * The canonical transaction. Locks in what a supporter actually pays and what
   * the platform actually keeps at the live defaults, so a pricing change can
   * never land silently — if this test changes, FEE_MODEL_VERSION must too.
   */
  it("prices a minimum GBP gift so the creator receives all of it", () => {
    const config = getFeeConfig();
    const result = calculateFees(500, "gbp", config);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const b = result.breakdown;
    expect(b.platformFeeAmount).toBe(25); // 5% of £5.00
    // ceil((525 * 250 + 20 * 10000) / 9750) = ceil(33.97) = 34
    expect(b.paymentHandlingAmount).toBe(34);
    expect(b.totalChargeAmount).toBe(559);
    // The creator's transfer is the gift itself — fees are added on top.
    expect(b.recipientTargetAmount).toBe(500);
  });

  it("rejects a gift below the minimum", () => {
    const config = getFeeConfig();
    expect(calculateFees(499, "gbp", config)).toEqual({
      ok: false,
      error: "below-minimum",
    });
  });

  it("keeps the platform's share positive at the blended assumption", () => {
    const config = getFeeConfig();
    for (const currency of SUPPORTED_CURRENCIES) {
      const result = calculateFees(config.minimumGift[currency], currency, config);
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      const b = result.breakdown;
      // What Stripe would take at exactly the assumed rate.
      const assumedStripeCost =
        Math.floor((b.totalChargeAmount * config.paymentFeeBps[currency]) / 10_000) +
        config.paymentFeeFixed[currency];
      expect(b.applicationFeeAmount - assumedStripeCost).toBeGreaterThan(0);
    }
  });
});
