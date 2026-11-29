import { describe, expect, it } from "vitest";

import { heldOfferMoment, payLabel } from "./held-offer";

describe("heldOfferMoment", () => {
  it("offers Pay while the hold is live and the server will take the fee", () => {
    expect(heldOfferMoment({ feePhase: "awaiting_payment", canCheckOut: true, holdExpired: false })).toBe("payable");
    expect(heldOfferMoment({ feePhase: "none", canCheckOut: true, holdExpired: false })).toBe("payable");
  });

  it("offers a retry after a failed attempt, inside the hold", () => {
    expect(heldOfferMoment({ feePhase: "failed", canCheckOut: true, holdExpired: false })).toBe("retry");
  });

  it("ends the offer when the countdown reaches zero, before the server's sweep", () => {
    expect(heldOfferMoment({ feePhase: "awaiting_payment", canCheckOut: true, holdExpired: true })).toBe("ended");
  });

  it("ends the offer when the server will not take the fee", () => {
    expect(heldOfferMoment({ feePhase: "awaiting_payment", canCheckOut: false, holdExpired: false })).toBe("ended");
  });

  it("never tells somebody whose payment is in flight that the hold ended", () => {
    expect(heldOfferMoment({ feePhase: "pending", canCheckOut: false, holdExpired: true })).toBe("confirming");
  });
});

describe("payLabel", () => {
  it("says what the press does, with the fee", () => {
    expect(payLabel("payable", "₹800")).toBe("Pay ₹800 & confirm");
    expect(payLabel("retry", "₹800")).toBe("Try again — Pay ₹800 & confirm");
  });
});
