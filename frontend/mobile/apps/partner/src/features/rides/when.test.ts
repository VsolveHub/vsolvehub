import { isYesterday } from "./when";

test("yesterday is counted from midnight in India, whatever the phone's own time zone", () => {
  const beforeMidnight = new Date("2026-11-10T23:59:00+05:30");
  const afterMidnight = new Date("2026-11-11T00:01:00+05:30");

  expect(isYesterday("2026-11-10", beforeMidnight)).toBe(false);
  expect(isYesterday("2026-11-10", afterMidnight)).toBe(true);
  expect(isYesterday("2026-11-09", afterMidnight)).toBe(false);
});
