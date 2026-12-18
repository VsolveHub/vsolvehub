import { stayReservationStatusLabel, stayReservationTone } from "./model";

const t = (key: string) => key;

describe("reservation status words", () => {
  it("names a booking that waits for the owner, as the website does", () => {
    expect(stayReservationStatusLabel("AWAITING_APPROVAL", t)).toBe("stays.reservationStatus.awaitingApproval");
  });

  it("never shows a raw status for a known one", () => {
    for (const status of ["HELD", "PAYMENT_PENDING", "CONFIRMED", "CHECKED_IN", "CHECKED_OUT", "CANCELLED", "NO_SHOW"]) {
      expect(stayReservationStatusLabel(status, t)).toMatch(/^stays\.reservationStatus\./);
    }
    expect(stayReservationTone("AWAITING_APPROVAL")).toBeDefined();
  });
});
