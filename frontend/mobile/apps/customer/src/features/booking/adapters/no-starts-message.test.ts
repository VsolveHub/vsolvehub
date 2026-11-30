import { noStartsMessage, type WindowDayView } from "./windows";

function day(...reasons: (string | null)[]): WindowDayView {
  return {
    date: "2026-12-01",
    label: "Tomorrow",
    dayOfMonth: "1",
    hasAvailability: false,
    windows: reasons.map((reason, index) => ({
      id: `w${index}`,
      startsAt: `2026-12-01T0${index}:00:00+05:30`,
      label: "",
      startLabel: "",
      isAvailable: false,
      unavailableLabel: "Not available",
      unavailableReason: reason,
      durationLabel: "",
      scarcityLabel: null,
    })),
  };
}

test("nobody free near the customer is said plainly, not blamed on working hours", () => {
  expect(noStartsMessage([day("PAST", "NO_CAPACITY", "NO_CAPACITY")]).title).toBe(
    "No professional is free near you",
  );
});

test("times that are too soon say so", () => {
  expect(noStartsMessage([day("PAST", "TOO_SOON")]).title).toBe("The open times are too soon to book");
});

test("past and closed hours keep the general message", () => {
  expect(noStartsMessage([day("PAST", "OUTSIDE_OPERATING_WINDOW")]).title).toBe(
    "No start times are open right now",
  );
  expect(noStartsMessage([]).title).toBe("No start times are open right now");
});
