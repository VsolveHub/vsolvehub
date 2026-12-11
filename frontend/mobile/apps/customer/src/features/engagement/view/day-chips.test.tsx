import { render } from "@testing-library/react-native";

import type { StageView } from "../adapters";
import { DayChips } from "./day-chips";

/** One chip per crew day, with the state the server decided and nothing guessed. */

function day(overrides: Partial<StageView>): StageView {
  return {
    stageId: "day-1",
    label: "Day 1",
    scheduledOn: "1 Dec",
    amountLabel: "₹1,800",
    shiftSummary: null,
    ...overrides,
  } as StageView;
}

test("a day with a summary shows its chip label; one without shows its amount", async () => {
  const screen = await render(
    <DayChips
      engagementId="engagement-1"
      days={[
        day({
          stageId: "day-1",
          shiftSummary: { chip: { state: "paid", label: "Paid", needsYou: false } } as StageView["shiftSummary"],
        }),
        day({ stageId: "day-2", label: "Day 2", scheduledOn: null }),
      ]}
    />,
  );

  expect(screen.getByText("Paid")).toBeTruthy();
  expect(screen.getByText("Day 2")).toBeTruthy();
  expect(screen.getByText("Date to be confirmed")).toBeTruthy();
  expect(screen.getByText("₹1,800")).toBeTruthy();
});

test("no days renders nothing", async () => {
  const screen = await render(<DayChips engagementId="engagement-1" days={[]} />);
  expect(screen.toJSON()).toBeNull();
});

test("a cancelled extra is not drawn as a day", async () => {
  const screen = await render(
    <DayChips
      engagementId="engagement-1"
      days={[
        day({ stageId: "day-1", status: "PENDING" }),
        day({ stageId: "extra", label: "Day 3", status: "CANCELLED" }),
      ]}
    />,
  );

  expect(screen.getByText("Day 1")).toBeTruthy();
  expect(screen.queryByText("Day 3")).toBeNull();
});
