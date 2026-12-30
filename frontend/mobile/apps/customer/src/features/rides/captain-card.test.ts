import { captainFitsOneRow } from "./captain-card";

const LIVE = "TS 09 FA 4821";
const ENDED = "•••• 4821";

test("keeps the captain and the whole plate on one row where they fit", () => {
  expect(captainFitsOneRow(360, LIVE, 1)).toBe(true);
  expect(captainFitsOneRow(768, LIVE, 1.3)).toBe(true);
  expect(captainFitsOneRow(320, ENDED, 1)).toBe(true);
  expect(captainFitsOneRow(390, ENDED, 1.3)).toBe(true);
});

test("moves the plate under the captain where one row would break it", () => {
  expect(captainFitsOneRow(320, LIVE, 1)).toBe(false);
  expect(captainFitsOneRow(430, LIVE, 1.3)).toBe(false);
  expect(captainFitsOneRow(320, ENDED, 1.3)).toBe(false);
});
