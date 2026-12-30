import {
  atMinutes,
  bookingStage,
  clock,
  countdownText,
  dayOf,
  groupText,
  keepTime,
  mobileDigits,
  newPassenger,
  passengerProblems,
  returnLimits,
  timesOn,
} from "./model";

test("times are India's on any phone", () => {
  // 1:00 AM on the 15th in India is still the 14th in UTC.
  const at = atMinutes("2027-01-15", 60);
  expect(at.toISOString()).toBe("2027-01-14T19:30:00.000Z");
  expect(dayOf(at)).toBe("2027-01-15");
  expect(clock(at)).toBe("1:00 AM");
});

test("counts down with hours only when there are some", () => {
  expect(countdownText(299_001)).toBe("05:00");
  expect(countdownText(3_661_000)).toBe("1:01:01");
  expect(countdownText(-5)).toBe("00:00");
});

test("offers only the quarter hours inside the limits", () => {
  const limits = {
    from: atMinutes("2027-01-15", 600).getTime(),
    to: atMinutes("2027-01-15", 660).getTime(),
  };
  expect(timesOn("2027-01-15", limits)).toEqual([600, 615, 630, 645, 660]);
  expect(keepTime("2027-01-15", 900, limits)).toEqual(atMinutes("2027-01-15", 660));
  expect(keepTime("2027-01-16", 600, limits)).toBeNull();
});

test("a return is after leaving and within 7 days", () => {
  const leave = atMinutes("2027-01-15", 600).getTime();
  expect(returnLimits(leave)).toEqual({ from: leave + 3_600_000, to: leave + 7 * 86_400_000 });
});

const stage = (status: string, extra: Record<string, unknown> = {}) =>
  bookingStage({
    status,
    ride_status: "OPEN",
    cancelled_by: "",
    start: { arrived_at: null, left_at: null },
    ...extra,
  } as never);

test("a booking's page follows what the server says of it", () => {
  expect(stage("REQUESTED")).toBe("waiting");
  expect(stage("RELEASED")).toBe("missed_out");
  expect(stage("BOOKED")).toBe("booked");
  expect(stage("BOOKED", { ride_status: "STARTED" })).toBe("meeting");
  expect(stage("BOOKED", { start: { arrived_at: "2027-01-15T04:30:00Z", left_at: null } })).toBe("arrived");
  expect(stage("CANCELLED", { cancelled_by: "RIDER" })).toBe("cancelled");
  expect(stage("CANCELLED", { cancelled_by: "DRIVER" })).toBe("cancelled_by_driver");
});

test("reads an Indian mobile number however it is typed", () => {
  expect(mobileDigits("+91 98765 43210")).toBe("9876543210");
  expect(mobileDigits("09876543210")).toBe("9876543210");
  expect(mobileDigits("12345 67890")).toBeNull();
});

test("says what still has to be fixed before asking for seats", () => {
  const child = { ...newPassenger(), name: "Anu", isChild: true };
  const found = passengerProblems([child, newPassenger()], { womenOnly: true, forSomeoneElse: true, phone: "1" });
  expect(found.names).toEqual(["", "Enter their full name."]);
  expect(found.women[0]).toBeTruthy();
  expect(found.phone).toBeTruthy();
  expect(found.any).toBe(true);

  const alone = passengerProblems([child], { womenOnly: false, forSomeoneElse: false, phone: "" });
  expect(alone.adult).toContain("adult");
  expect(groupText([{ is_child: true }, { is_child: false }])).toBe("1 adult · 1 child");
});
