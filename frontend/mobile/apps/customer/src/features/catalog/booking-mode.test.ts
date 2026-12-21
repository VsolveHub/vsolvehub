import * as fixtures from "../../../../../../packages/testing/src/fixtures";

import { bookingModeLabel } from "./booking-mode";
import type { ServiceCard } from "./client-queries";

function service(overrides: Partial<ServiceCard>): ServiceCard {
  return fixtures.serviceCard(overrides);
}

describe("bookingModeLabel", () => {
  it("reads the day-rate archetype", () => {
    expect(bookingModeLabel(service({ request_archetypes: ["A3_TIME_BLOCK"] }))).toBe("Day hire");
  });

  it("reads the project archetype", () => {
    expect(bookingModeLabel(service({ request_archetypes: ["A5_CUSTOM_PROJECT"] }))).toBe(
      "Priced on site",
    );
  });

  it("calls a priced catalogue service fixed price", () => {
    expect(bookingModeLabel(service({ request_archetypes: [] }))).toBe("Fixed price");
  });

  it("says nothing rather than guessing when there is neither", () => {
    expect(
      bookingModeLabel(service({ request_archetypes: [], starting_price: null })),
    ).toBeNull();
  });
});
