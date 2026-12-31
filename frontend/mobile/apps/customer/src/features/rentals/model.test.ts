import {
  calculateRentalDays,
  canCancelRentalBooking,
  getDepositStatusBadge,
  getRentalStatusBadge,
  rentalMineBucket,
} from "./model";

function withDeposit(status: string, summary: { status?: string; refund_pending_paise?: number }) {
  return {
    deposit: { status, amount_paise: 300000 },
    payment_summary: {
      status: "PAID",
      customer_paid_paise: 359000,
      refund_pending_paise: 0,
      payments: summary.status === "NOT_PAID" ? [] : [{ status: "PAID" }],
      ...summary,
    },
  } as unknown as Parameters<typeof getDepositStatusBadge>[0];
}

describe("Rentals Model & Financial Helpers", () => {
  describe("calculateRentalDays", () => {
    it("calculates exact calendar days between start and end date", () => {
      expect(calculateRentalDays("2026-10-12", "2026-10-13")).toBe(1);
      expect(calculateRentalDays("2026-10-12", "2026-10-14")).toBe(2);
      expect(calculateRentalDays("2026-10-12", "2026-10-19")).toBe(7);
      expect(calculateRentalDays("2026-10-12", "2026-10-26")).toBe(14);
    });

    it("clamps minimum rental duration to at least 1 day", () => {
      expect(calculateRentalDays("2026-10-12", "2026-10-12")).toBe(1);
      expect(calculateRentalDays("", "")).toBe(1);
    });
  });

  describe("rentalMineBucket", () => {
    it("sorts bookings into correct customer tabs", () => {
      expect(rentalMineBucket("CONFIRMED")).toBe("UPCOMING");
      expect(rentalMineBucket("REQUESTED")).toBe("UPCOMING");
      expect(rentalMineBucket("PENDING_PAYMENT")).toBe("UPCOMING");
      expect(rentalMineBucket("HANDOVER")).toBe("ONGOING");
      expect(rentalMineBucket("HANDED_OVER")).toBe("ONGOING");
      expect(rentalMineBucket("RETURNED")).toBe("RETURNED");
      expect(rentalMineBucket("CLOSED")).toBe("RETURNED");
      expect(rentalMineBucket("CANCELLED")).toBe("INACTIVE");
      expect(rentalMineBucket("DISPUTED")).toBe("INACTIVE");
    });
  });

  describe("canCancelRentalBooking", () => {
    it("permits cancellation only for pending or confirmed bookings", () => {
      expect(canCancelRentalBooking("PENDING_PAYMENT")).toBe(true);
      // Regression: Cancel was missing while a delivery request waited for its price.
      expect(canCancelRentalBooking("AWAITING_TRANSPORT_QUOTE")).toBe(true);
      expect(canCancelRentalBooking("CONFIRMED")).toBe(true);
      expect(canCancelRentalBooking("HANDOVER")).toBe(false);
      expect(canCancelRentalBooking("RETURNED")).toBe(false);
      expect(canCancelRentalBooking("CLOSED")).toBe(false);
    });
  });

  describe("getRentalStatusBadge & getDepositStatusBadge", () => {
    it("returns correct badges and tones", () => {
      expect(getRentalStatusBadge("CONFIRMED").tone).toBe("brand");
      expect(getRentalStatusBadge("AWAITING_TRANSPORT_QUOTE").label).toBe("Delivery requested");
      expect(getRentalStatusBadge("HANDOVER").tone).toBe("success");
      expect(getRentalStatusBadge("CANCELLED").tone).toBe("danger");

    });

    it.each([
      ["HELD", 0, "Deposit held safely"],
      ["RELEASED", 300000, "Deposit being returned"],
      ["RELEASED", 0, "Deposit refunded"],
      ["PARTIALLY_CONSUMED", 0, "Part of the deposit kept"],
      ["FULLY_CONSUMED", 0, "Deposit kept"],
      ["REQUESTED", 0, "Deposit pending"],
    ])("a %s deposit with %i paise still to return says %s", (status, pending, label) => {
      expect(getDepositStatusBadge(withDeposit(status, { refund_pending_paise: pending })).label).toBe(label);
    });

    it("says no deposit was taken when nothing was paid", () => {
      expect(getDepositStatusBadge(withDeposit("RELEASED", { status: "NOT_PAID" })).label).toBe("No deposit taken");
    });
  });
});
