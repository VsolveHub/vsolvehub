import { group, unit } from "@/features/bookings/fixtures";

import { groupListLine } from "./group-list-line";

const ROHITH = { display_name: "Rohith", headline: "", experience_band: "", experience_years: 1 };

describe("groupListLine", () => {
  it("asks the customer to check the work once the professional marks it done", () => {
    const line = groupListLine(
      group({ status: "BOOKED", units: [unit({ booking_status: "COMPLETION_SUBMITTED", professional: ROHITH })] }),
    );

    expect(line).toEqual({ text: "Check Rohith's work", action: true });
  });

  it("asks for the start code while the professional is at the door, before any other line", () => {
    const line = groupListLine(
      group({
        status: "BOOKED",
        units: [
          unit({ booking_status: "COMPLETION_SUBMITTED" }),
          unit({ booking_status: "ARRIVED", professional: ROHITH }),
        ],
      }),
    );

    expect(line).toEqual({ text: "Rohith is at your door. Share code", action: true });
  });

  it("never invents a name", () => {
    const line = groupListLine(group({ units: [unit({ booking_status: "COMPLETION_SUBMITTED", professional: null })] }));

    expect(line?.text).toBe("Check the work");
  });

  it("keeps the replan and pay lines", () => {
    expect(groupListLine(group({ recovery_action: "REPLAN" }))?.text).toBe("Choose a new arrangement");
    expect(groupListLine(group({ recovery_action: "PAYMENT_REQUIRED" }))?.text).toBe("Payment is needed to confirm");
  });

  it("shows the visit time when nothing is waiting on the customer", () => {
    const line = groupListLine(group({ units: [unit({ booking_status: "CONFIRMED" })] }));

    expect(line?.action).toBe(false);
  });
});
