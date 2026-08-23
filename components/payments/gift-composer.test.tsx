import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/i18n-test-utils";
import { GiftComposer } from "@/components/payments/gift-composer";
import {
  SupportTargetProvider,
  useSupportTarget,
} from "@/components/payments/support-target-context";
import {
  SUPPORTED_CURRENCIES,
  type SupportedCurrency,
} from "@/lib/payments/currency";
import type { FeeConfig } from "@/lib/payments/fees";

function record(value: number): Record<SupportedCurrency, number> {
  return Object.fromEntries(
    SUPPORTED_CURRENCIES.map((c) => [c, value]),
  ) as Record<SupportedCurrency, number>;
}

const feeConfig: FeeConfig = {
  feeModelVersion: "test",
  platformFeeBps: 500,
  paymentFeeBps: record(150),
  paymentFeeFixed: record(20),
  minimumGift: record(100),
  maximumGift: record(50_000),
};

const GOAL_ID = "44444444-4444-4444-8444-444444444444";
const goal = {
  id: GOAL_ID,
  title: "Play every Open venue",
  raised: 62_000,
  target: 100_000,
};

function renderComposer(
  extra?: React.ReactNode,
  { coverCostsDefault = true }: { coverCostsDefault?: boolean } = {},
) {
  return renderWithIntl(
    <SupportTargetProvider>
      <GiftComposer
        recipientUsername="james"
        recipientName="James"
        currency="gbp"
        coverCostsDefault={coverCostsDefault}
        presetAmounts={[300, 500, 1000, 2500]}
        feeConfig={feeConfig}
        goals={[goal]}
      />
      {extra}
    </SupportTargetProvider>,
  );
}

/** Test helper that funds a wish-list item through the context. */
function FundWishlistButton() {
  const { select } = useSupportTarget();
  return (
    <button
      type="button"
      onClick={() =>
        select({ kind: "wishlist", id: "w1", title: "New driver", priceAmount: 40_000 })
      }
    >
      set-wishlist
    </button>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GiftComposer target scoping", () => {
  it("defaults to general support and can switch to a goal via Change", () => {
    renderComposer();

    expect(screen.getByText(/General support for James/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(
      screen.getByRole("radio", { name: "Play every Open venue" }),
    );

    expect(screen.getByText("Play every Open venue")).toBeInTheDocument();
    expect(screen.getByText(/£620\.00 of £1,000\.00 · 62%/)).toBeInTheDocument();
  });

  it("submits the chosen goal id to checkout", async () => {
    // Non-ok response avoids the success-path navigation (jsdom can't redefine
    // window.location.assign); the request body is captured on the call itself.
    const fetchMock = vi.fn(async () => ({
      ok: false,
      json: async () => ({ error: "nope" }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    renderComposer();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(
      screen.getByRole("radio", { name: "Play every Open venue" }),
    );
    fireEvent.change(screen.getByLabelText("Your name"), {
      target: { value: "Sam" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /support this goal with stripe/i }),
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.goalId).toBe(GOAL_ID);
    expect(body.wishlistItemId).toBeUndefined();
  });

  it("locks the amount when funding a wish-list item", () => {
    renderComposer(<FundWishlistButton />);
    fireEvent.click(screen.getByRole("button", { name: "set-wishlist" }));

    expect(screen.getByText("You're funding")).toBeInTheDocument();
    expect(screen.getByText("New driver")).toBeInTheDocument();
    // The amount picker steps aside for outright funding.
    expect(screen.queryByText("Choose your Tee")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /choose a different amount/i }),
    );
    expect(screen.getByText("Choose your Tee")).toBeInTheDocument();
  });
});

describe("cover-the-processing-costs choice (ADR-027)", () => {
  function toggle() {
    return screen.getByRole("checkbox", { name: /cover the processing costs/i });
  }

  /**
   * The charged total, read out of the breakdown. Asserted relationally rather
   * than as literal pennies — the exact arithmetic is pinned against the live
   * config in lib/payments/fees.test.ts, so hard-coding it here would only
   * couple these tests to the fixture's fee rates.
   */
  function totalMinor(): number {
    const dt = screen.getByText("Total");
    const text = dt.parentElement?.querySelector("dd")?.textContent ?? "";
    return Number.parseInt(text.replace(/\D/g, ""), 10);
  }

  it("is offered, ticked by default, and keeps the recipient whole", () => {
    renderComposer();
    expect(toggle()).toBeChecked();
    expect(screen.getByText(/James receives the full/)).toBeInTheDocument();
    // Fees on top: the supporter pays more than the £5.00 preset they chose.
    expect(totalMinor()).toBeGreaterThan(500);
  });

  it("respects a server-side default of off", () => {
    renderComposer(undefined, { coverCostsDefault: false });
    expect(toggle()).not.toBeChecked();
    expect(
      screen.getByText(/the costs come out of James's payout/),
    ).toBeInTheDocument();
  });

  it("moves the cost to the recipient when unticked, capped at what the supporter chose", () => {
    renderComposer();
    const covered = totalMinor();
    fireEvent.click(toggle());
    expect(toggle()).not.toBeChecked();
    const declined = totalMinor();
    // The supporter pays no more than the £5.00 preset...
    expect(declined).toBeLessThanOrEqual(500);
    expect(declined).toBeLessThan(covered);
    // ...and where the cost landed is stated plainly, not hidden.
    expect(
      screen.getByText(/the costs come out of James's payout/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/receives the full/)).not.toBeInTheDocument();
  });

  it("is reversible", () => {
    renderComposer();
    const covered = totalMinor();
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(toggle()).toBeChecked();
    expect(totalMinor()).toBe(covered);
  });
});

describe("wish-list funding never offers the choice (ADR-018)", () => {
  it("hides the toggle and keeps the item price intact", () => {
    renderComposer(<FundWishlistButton />);
    fireEvent.click(screen.getByRole("button", { name: "set-wishlist" }));
    // An item is funded outright: the recipient must receive the full price,
    // so declining is not on offer at all.
    expect(
      screen.queryByRole("checkbox", { name: /cover the processing costs/i }),
    ).not.toBeInTheDocument();
    // The recipient still receives the item's exact price.
    const dt = screen.getByText("Your Tee");
    const shown = dt.parentElement?.querySelector("dd")?.textContent ?? "";
    expect(Number.parseInt(shown.replace(/\D/g, ""), 10)).toBe(40_000);
  });

  it("still hides it when the server default is off", () => {
    renderComposer(<FundWishlistButton />, { coverCostsDefault: false });
    fireEvent.click(screen.getByRole("button", { name: "set-wishlist" }));
    expect(
      screen.queryByRole("checkbox", { name: /cover the processing costs/i }),
    ).not.toBeInTheDocument();
  });
});
