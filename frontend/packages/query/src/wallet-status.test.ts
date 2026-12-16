import { describe, expect, it } from "vitest";

import { walletTransactionStatus } from "./wallet-status";

describe("walletTransactionStatus", () => {
  it("says a top-up is processing until the payment is confirmed", () => {
    expect(walletTransactionStatus({ kind: "TOP_UP", status: "RESERVED" })?.label).toBe("Processing");
    expect(walletTransactionStatus({ kind: "TOP_UP", status: "CAPTURED" })?.label).toBe("Completed");
    expect(walletTransactionStatus({ kind: "TOP_UP", status: "RELEASED" })?.label).toBe("Failed");
  });

  it("says a booking payment is on hold, then returned if the booking was not paid", () => {
    expect(walletTransactionStatus({ kind: "CHECKOUT_DEBIT", status: "RESERVED" })?.label).toBe("On hold");
    expect(walletTransactionStatus({ kind: "CHECKOUT_DEBIT", status: "RELEASED" })?.label).toBe("Returned");
  });
});
