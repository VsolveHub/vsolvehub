import { describe, expect, it } from "vitest";

import {
  awaitsPartnerAnswer,
  cancellationQueryKey,
  customerCancellationNotice,
  customerCancellationResult,
  isProjectCancellable,
  isRequestCancellable,
  readLiveCancellation,
} from "./m2-cancellation";
import { m2QueryKeys } from "./m2-keys";

describe("readLiveCancellation", () => {
  it("reads the empty body as nothing open", () => {
    expect(readLiveCancellation({})).toBeNull();
    expect(readLiveCancellation(undefined)).toBeNull();
  });

  it("returns the record when one is open", () => {
    const body = { id: "c1", status: "AWAITING_CONFIRMATION" };
    expect(readLiveCancellation(body)).toBe(body);
  });
});

describe("what can be cancelled", () => {
  it("offers a sent, open request only", () => {
    expect(isRequestCancellable("MATCHING")).toBe(true);
    expect(isRequestCancellable("DRAFT")).toBe(false);
    expect(isRequestCancellable("CLOSED_CANCELLED")).toBe(false);
  });

  it("offers a project until it is being wrapped up", () => {
    expect(isProjectCancellable("PENDING_START")).toBe(true);
    expect(isProjectCancellable("ACTIVE")).toBe(true);
    expect(isProjectCancellable("COMPLETED")).toBe(false);
    expect(isProjectCancellable("CANCELLED")).toBe(false);
  });
});

describe("customerCancellationNotice", () => {
  it("never claims it is cancelled while it is still open", () => {
    expect(
      customerCancellationNotice(
        { status: "AWAITING_CONFIRMATION", actor_role: "CUSTOMER" },
        "project",
      ),
    ).toContain("stays open");
    expect(customerCancellationNotice({ status: "DISPUTED", actor_role: "CUSTOMER" }, "request")).toContain(
      "stays open",
    );
  });

  it("does not say a professional was asked when there is no project to ask on", () => {
    expect(
      customerCancellationNotice(
        { status: "AWAITING_CONFIRMATION", actor_role: "CUSTOMER" },
        "request",
      ),
    ).toContain("Contact support");
  });
});

describe("awaitsPartnerAnswer", () => {
  it("is only true for a customer's cancellation that is waiting", () => {
    expect(awaitsPartnerAnswer({ status: "AWAITING_CONFIRMATION", actor_role: "CUSTOMER" })).toBe(true);
    expect(awaitsPartnerAnswer({ status: "AWAITING_CONFIRMATION", actor_role: "PARTNER" })).toBe(false);
    expect(awaitsPartnerAnswer({ status: "DISPUTED", actor_role: "CUSTOMER" })).toBe(false);
  });
});

describe("cancellationQueryKey", () => {
  it("sits under the requirement, so refreshing the request refreshes it", () => {
    const prefix = m2QueryKeys.requirements.detail("r1");
    expect(cancellationQueryKey("r1").slice(0, prefix.length)).toEqual(prefix);
  });
});

describe("customerCancellationResult", () => {
  const result = (visit_plan?: Record<string, number>) =>
    customerCancellationResult({
      remedy: { products: visit_plan ? { visit_plan } : {} },
    } as never);

  it("says the money comes back when the visit did not happen", () => {
    expect(result({ earned_paise: 0, refundable_paise: 49_900 })).toBe(
      "Cancelled. ₹499 for the visit that did not happen is coming back to you.",
    );
  });

  it("says the fee stays when the visit was done", () => {
    expect(result({ earned_paise: 49_900, refundable_paise: 0 })).toBe(
      "Cancelled. The ₹499 visit fee is not refunded because the visit was done.",
    );
  });

  it("says both when a plan has one visit done and one not", () => {
    expect(result({ earned_paise: 49_900, refundable_paise: 49_900 })).toContain(
      "is not refunded because that visit was done",
    );
  });

  it("says only Cancelled when nothing was paid", () => {
    expect(result()).toBe("Cancelled.");
  });
});
