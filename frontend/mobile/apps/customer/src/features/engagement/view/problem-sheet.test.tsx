import { fireEvent, render } from "@testing-library/react-native";

import { paidSummary } from "@/features/bookings/fixtures";

import { ProblemSheet } from "./problem-sheet";

/**
 * "⚠ Problem" on a crew booking: each problem one tap away, with the consequence said before it
 * happens, and a safety issue sent to a person rather than a form.
 */

const mockMutate = jest.fn();
const mockPaid = paidSummary();

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/features/crew/queries", () => ({
  useReportCrewNoShow: () => ({ mutate: mockMutate, isPending: false }),
  useConfirmCrewArrival: () => ({ mutate: mockMutate, isPending: false }),
  useCancelBooking: () => ({ mutate: mockMutate, isPending: false }),
  useRateCardState: () => ({ data: { payment_summary: mockPaid } }),
}));

jest.mock("@/features/shift-day/view/cash-demand-report", () => {
  const { Text } = jest.requireActual("react-native");
  return { CashDemandReport: () => <Text>Cash demand report</Text> };
});

function renderSheet(canRecordFirstDay: boolean) {
  return render(
    <ProblemSheet
      open
      onOpenChange={jest.fn()}
      engagementId="engagement-1"
      requirementId="requirement-1"
      firstDayStageId="day-1"
      canRecordFirstDay={canRecordFirstDay}
      onDone={jest.fn()}
    />,
  );
}

beforeEach(() => mockMutate.mockReset());

test("lists every problem, with 'Nobody came' only while the first day can be recorded", async () => {
  const screen = await renderSheet(true);

  expect(screen.getByText("What's the problem?")).toBeTruthy();
  expect(screen.getByLabelText("Nobody came")).toBeTruthy();
  expect(screen.getByLabelText("Crew asked for more money")).toBeTruthy();
  expect(screen.getByLabelText("Safety issue")).toBeTruthy();
  expect(screen.getByLabelText("Cancel booking")).toBeTruthy();

  const later = await renderSheet(false);
  expect(later.queryByLabelText("Nobody came")).toBeNull();
});

test("'Nobody came' says the server's refund before anything is reported", async () => {
  const screen = await renderSheet(true);

  await fireEvent.press(screen.getByLabelText("Nobody came"));

  expect(screen.getAllByText(/What you paid, ₹258\.93, is returned and we find another crew at the same rate\./).length).toBeGreaterThan(0);
  expect(mockMutate).not.toHaveBeenCalled();
});

test("a safety issue goes to support, with the emergency number first", async () => {
  const screen = await renderSheet(true);

  await fireEvent.press(screen.getByLabelText("Safety issue"));

  expect(screen.getByText("For immediate danger, call 112 (emergency services) first.")).toBeTruthy();
});

test("the cash demand tile opens the cash report", async () => {
  const screen = await renderSheet(true);

  await fireEvent.press(screen.getByLabelText("Crew asked for more money"));

  expect(screen.getByText("Cash demand report")).toBeTruthy();
});
