import { describe, expect, it } from "vitest";

import {
  parseMajorAmountToMinor,
  validateGiftInput,
} from "@/lib/payments/gift-schema";

const valid = {
  recipientUsername: "sam-golfer",
  giftAmount: 500,
  currency: "gbp",
  senderName: "Alex",
  senderEmail: "alex@example.com",
  message: "Great round on Sunday!",
  isAnonymous: false,
};

describe("validateGiftInput", () => {
  it("accepts a complete valid payload", () => {
    const result = validateGiftInput(valid);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.recipientUsername).toBe("sam-golfer");
    expect(result.data.giftAmount).toBe(500);
    expect(result.data.isAnonymous).toBe(false);
  });

  it("normalises the username to lower case", () => {
    const result = validateGiftInput({ ...valid, recipientUsername: "Sam-Golfer" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.recipientUsername).toBe("sam-golfer");
  });

  it("treats email and message as optional", () => {
    const result = validateGiftInput({
      ...valid,
      senderEmail: "",
      message: undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.senderEmail).toBeUndefined();
    expect(result.data.message).toBeUndefined();
  });

  it("rejects invalid usernames", () => {
    // Note: single-character usernames are valid per the profiles DB pattern.
    for (const username of ["", "ab", "-bad", "bad-", "Bad_Name!", "a".repeat(41)]) {
      const result = validateGiftInput({ ...valid, recipientUsername: username });
      expect(result.ok).toBe(false);
    }
  });

  it("rejects non-integer, zero and manipulated amounts", () => {
    for (const giftAmount of [0, -5, 5.5, "500", null, Number.MAX_SAFE_INTEGER + 1]) {
      const result = validateGiftInput({ ...valid, giftAmount });
      expect(result.ok).toBe(false);
    }
  });

  it("rejects unsupported currencies", () => {
    const result = validateGiftInput({ ...valid, currency: "jpy" });
    expect(result.ok).toBe(false);
  });

  it("enforces sender name and message limits", () => {
    expect(validateGiftInput({ ...valid, senderName: "" }).ok).toBe(false);
    expect(validateGiftInput({ ...valid, senderName: "x".repeat(101) }).ok).toBe(false);
    expect(validateGiftInput({ ...valid, message: "x".repeat(281) }).ok).toBe(false);
  });

  it("rejects malformed emails", () => {
    expect(validateGiftInput({ ...valid, senderEmail: "not-an-email" }).ok).toBe(false);
  });

  it("only treats an explicit true as anonymous", () => {
    const result = validateGiftInput({ ...valid, isAnonymous: "yes" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.isAnonymous).toBe(false);
  });

  it("survives junk payloads", () => {
    expect(validateGiftInput(null).ok).toBe(false);
    expect(validateGiftInput("gift").ok).toBe(false);
    expect(validateGiftInput(undefined).ok).toBe(false);
  });

  it("reports stable error codes with ICU params (ADR-019), never English", () => {
    const result = validateGiftInput({
      recipientUsername: "-bad",
      giftAmount: 0,
      currency: "jpy",
      senderName: "x".repeat(101),
      senderEmail: "not-an-email",
      message: "x".repeat(281),
      goalId: "not-a-uuid",
      isAnonymous: false,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.recipientUsername).toEqual({
      code: "validation.gift.recipient",
    });
    expect(result.errors.giftAmount).toEqual({ code: "validation.gift.amount" });
    expect(result.errors.currency).toEqual({ code: "validation.gift.currency" });
    expect(result.errors.senderName).toEqual({
      code: "validation.gift.senderName",
      params: { max: 100 },
    });
    expect(result.errors.senderEmail).toEqual({
      code: "validation.gift.senderEmail",
    });
    expect(result.errors.message).toEqual({
      code: "validation.gift.message",
      params: { max: 280 },
    });
    expect(result.errors.goalId).toEqual({ code: "validation.gift.goalRef" });
  });
});

describe("parseMajorAmountToMinor", () => {
  it("parses whole and decimal amounts without floats", () => {
    expect(parseMajorAmountToMinor("5")).toBe(500);
    expect(parseMajorAmountToMinor("5.5")).toBe(550);
    expect(parseMajorAmountToMinor("5.55")).toBe(555);
    expect(parseMajorAmountToMinor("7,50")).toBe(750);
    expect(parseMajorAmountToMinor(" 12.30 ")).toBe(1230);
    // Classic float trap: 0.1 + 0.2 — string arithmetic is exact.
    expect(parseMajorAmountToMinor("0.30")).toBe(30);
  });

  it("rejects unparseable input", () => {
    for (const raw of ["", "abc", "5.555", "-5", "£5", "5.5.5", "1e3"]) {
      expect(parseMajorAmountToMinor(raw)).toBeNull();
    }
  });
});

describe("goalId", () => {
  it("is optional and omitted when blank", () => {
    const withoutGoal = validateGiftInput({ ...valid, goalId: "" });
    expect(withoutGoal.ok).toBe(true);
    if (withoutGoal.ok) {
      expect(withoutGoal.data.goalId).toBeUndefined();
    }
  });

  it("accepts a well-formed goal id", () => {
    const result = validateGiftInput({
      ...valid,
      goalId: "44444444-4444-4444-8444-444444444444",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.goalId).toBe("44444444-4444-4444-8444-444444444444");
    }
  });

  it("rejects malformed goal references", () => {
    for (const goalId of ["not-a-uuid", "123", "44444444-4444-4444-8444"]) {
      const result = validateGiftInput({ ...valid, goalId });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.goalId).toBeDefined();
      }
    }
  });
});

describe("wishlistItemId", () => {
  const itemId = "55555555-5555-4555-8555-555555555555";

  it("is optional and omitted when blank", () => {
    const result = validateGiftInput({ ...valid, wishlistItemId: "" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.wishlistItemId).toBeUndefined();
    }
  });

  it("accepts a well-formed item id", () => {
    const result = validateGiftInput({ ...valid, wishlistItemId: itemId });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.wishlistItemId).toBe(itemId);
    }
  });

  it("rejects malformed item references", () => {
    for (const wishlistItemId of ["nope", "123", "5555"]) {
      const result = validateGiftInput({ ...valid, wishlistItemId });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.wishlistItemId).toEqual({
          code: "validation.gift.itemRef",
        });
      }
    }
  });

  it("refuses a Tee that targets both a goal AND a wish-list item", () => {
    const result = validateGiftInput({
      ...valid,
      goalId: "44444444-4444-4444-8444-444444444444",
      wishlistItemId: itemId,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.wishlistItemId).toEqual({
        code: "validation.gift.targetConflict",
      });
    }
  });
});

describe("coverCosts (ADR-027)", () => {
  const base = {
    recipientUsername: "james",
    giftAmount: 500,
    currency: "gbp",
    senderName: "Sam",
    isAnonymous: false,
  };

  it("defaults to true when absent", () => {
    const result = validateGiftInput(base);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.coverCosts).toBe(true);
  });

  it("treats anything other than an explicit false as covered", () => {
    // A truncated or malformed payload must never quietly cut someone's payout.
    for (const value of [undefined, null, "false", 0, "", true]) {
      const result = validateGiftInput({ ...base, coverCosts: value });
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.data.coverCosts).toBe(true);
    }
  });

  it("accepts an explicit decline", () => {
    const result = validateGiftInput({ ...base, coverCosts: false });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.coverCosts).toBe(false);
  });
});
