import { render } from "@testing-library/react-native";

import type { StageView } from "../adapters";
import { TodayCard } from "./today-card";

/**
 * The live day card says "Your crew comes on …" — and draws no arrival buttons — until the day has
 * started. The day's state is the server's, never the phone's clock.
 */

let mockDayState: "upcoming" | "today" | "past" | null = "upcoming";

jest.mock("@/features/crew/queries", () => ({
  useConfirmCrewArrival: () => ({ mutate: jest.fn(), isPending: false }),
  useReportCrewNoShow: () => ({ mutate: jest.fn(), isPending: false }),
  useRateCardState: () => ({
    data: { booking_fee: { amount_paise: 5000, status: "ACTIVE" } },
  }),
}));

jest.mock("@/features/shift-day/queries", () => ({
  useShiftDay: () => ({
    isPending: false,
    refetch: jest.fn(),
    data: {
      stage_id: "stage-2",
      engagement_id: "engagement-1",
      position: 1,
      day_label: "Day 1",
      scheduled_on: "2026-12-10",
      stage_status: "FUNDED",
      day_state: mockDayState,
      crew: [],
      role_fulfilment: [],
      attendance: null,
      settlement: null,
      per_worker_paise: 85000,
      standard_day_hours: 8,
      overtime_hourly_paise: 12000,
      add_on_rates: {},
      server_now: "2026-12-09T05:00:00Z",
    },
  }),
  useConfirmDaySettled: () => ({ mutate: jest.fn(), isPending: false }),
  useRespondToAttendance: () => ({ mutate: jest.fn(), isPending: false }),
}));

jest.mock("../queries", () => ({
  useAcceptAmendment: () => ({ mutate: jest.fn(), isPending: false }),
  useDeclineAmendment: () => ({ mutate: jest.fn(), isPending: false }),
}));

const day = { stageId: "stage-2", position: 1, label: "Day 1", amountLabel: "₹1,700" } as StageView;

function renderCard() {
  return render(
    <TodayCard
      engagementId="engagement-1"
      requirementId="requirement-1"
      day={day}
      pendingAmendment={null}
      onDone={jest.fn()}
      onNotRight={jest.fn()}
    />,
  );
}

test("before the day: says when the crew comes and offers no They came / Nobody came", async () => {
  mockDayState = "upcoming";
  const screen = await renderCard();

  expect(screen.getByText(/Your crew comes on/)).toBeTruthy();
  expect(screen.queryByText("They came")).toBeNull();
  expect(screen.queryByText("Nobody came")).toBeNull();
});

test("on the day: the arrival buttons are there", async () => {
  mockDayState = "today";
  const screen = await renderCard();

  expect(screen.queryByText(/Your crew comes on/)).toBeNull();
  expect(screen.getByText("They came")).toBeTruthy();
  expect(screen.getByText("Nobody came")).toBeTruthy();
});
