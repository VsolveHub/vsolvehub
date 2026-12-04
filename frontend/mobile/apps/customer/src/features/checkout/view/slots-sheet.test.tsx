import { fireEvent, render } from "@testing-library/react-native";

import type { SchedulingGroup } from "../queries";
import { SlotsSheet } from "./slots-sheet";

let mockStartsQuery: Record<string, unknown> = {};
let mockStartsInput: unknown = undefined;

jest.mock("../queries", () => ({
  useCandidateStarts: (input: unknown) => {
    mockStartsInput = input;
    return mockStartsQuery;
  },
}));

const ONE_VISIT: SchedulingGroup[] = [
  { key: "group-1", label: "Carpentry", estimated_duration_minutes: 60, cart_item_ids: ["line-1"] },
];

const TWO_VISITS: SchedulingGroup[] = [
  ...ONE_VISIT,
  { key: "group-2", label: "Plumbing", estimated_duration_minutes: 45, cart_item_ids: ["line-2"] },
];

function slot(overrides: Record<string, unknown> = {}) {
  return {
    id: "w-1",
    startsAt: "2026-12-01T10:00:00+05:30",
    label: "10:00 am – 11:00 am",
    startLabel: "10:00 am",
    isAvailable: true,
    unavailableLabel: null,
    unavailableReason: null,
    durationLabel: "about 1 hr",
    scarcityLabel: null,
    ...overrides,
  };
}

const OPEN = slot();
const FULL = slot({
  id: "w-0",
  startsAt: "2026-12-01T09:00:00+05:30",
  label: "9:00 am – 10:00 am",
  isAvailable: false,
  unavailableLabel: "Full",
});
const LAST_PRO = slot({
  id: "w-2",
  startsAt: "2026-12-01T11:00:00+05:30",
  label: "11:00 am – 12:00 pm",
  scarcityLabel: "Only 1 pro left",
});

function answered(days: unknown[]) {
  return { isPending: false, isLoading: false, isError: false, data: { days } };
}

function renderSheet(
  overrides: {
    groups?: SchedulingGroup[];
    addressId?: string;
    onConfirm?: jest.Mock;
    onOpenChange?: jest.Mock;
  } = {},
) {
  return render(
    <SlotsSheet
      open
      onOpenChange={overrides.onOpenChange ?? jest.fn()}
      groups={overrides.groups ?? ONE_VISIT}
      cartVersion={3}
      addressId={overrides.addressId ?? "addr-1"}
      onConfirm={overrides.onConfirm ?? jest.fn()}
    />,
  );
}

beforeEach(() => {
  mockStartsInput = undefined;
});

test("one visit opens straight on its times, and picking one confirms it, as on the web", async () => {
  mockStartsQuery = answered([
    { date: "2026-12-01", label: "Tomorrow", dayOfMonth: "1", hasAvailability: true, windows: [FULL, OPEN, LAST_PRO] },
  ]);
  const onConfirm = jest.fn();
  const onOpenChange = jest.fn();
  const view = await renderSheet({ onConfirm, onOpenChange });

  expect(view.getByText("Select time for Carpentry")).toBeTruthy();
  expect(view.queryByText("Select slot")).toBeNull();
  expect(mockStartsInput).toEqual({ cartVersion: 3, addressId: "addr-1", groupKey: "group-1" });

  await fireEvent.press(view.getByText("10:00 am – 11:00 am"));

  expect(onConfirm).toHaveBeenCalledWith({ "group-1": OPEN.startsAt });
  expect(onOpenChange).toHaveBeenCalledWith(false);
  // The first test in the file also pays the one-time render warm-up (3 s on a warm cache, past
  // Jest's default 5 s on a cold one), so it gets room for that rather than failing at random.
}, 20_000);

test("times that cannot be booked are left out, not greyed out, and scarcity is shown", async () => {
  mockStartsQuery = answered([
    { date: "2026-12-01", label: "Today", dayOfMonth: "1", hasAvailability: false, windows: [FULL] },
    { date: "2026-12-02", label: "Tomorrow", dayOfMonth: "2", hasAvailability: true, windows: [FULL, OPEN, LAST_PRO] },
  ]);
  const view = await renderSheet();

  // A day with nothing bookable is not offered at all.
  expect(view.queryByText("Today")).toBeNull();
  expect(view.getByText("Pick a start time on Tomorrow")).toBeTruthy();
  expect(view.queryByText("9:00 am – 10:00 am")).toBeNull();
  expect(view.getByText("10:00 am – 11:00 am")).toBeTruthy();
  expect(view.getByText("about 1 hr · Only 1 pro left")).toBeTruthy();
  expect(
    view.getByText(
      "This is when you would like us to start. We will show you exactly how it can be arranged, and what it costs, before anything is confirmed.",
    ),
  ).toBeTruthy();
});

test("Back on a single visit closes the sheet: there is no list to go back to", async () => {
  mockStartsQuery = answered([
    { date: "2026-12-01", label: "Tomorrow", dayOfMonth: "1", hasAvailability: true, windows: [OPEN] },
  ]);
  const onOpenChange = jest.fn();
  const view = await renderSheet({ onOpenChange });

  await fireEvent.press(view.getByText("Back"));

  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("several visits keep the list, and Confirm waits until every visit has a time", async () => {
  mockStartsQuery = answered([
    { date: "2026-12-01", label: "Tomorrow", dayOfMonth: "1", hasAvailability: true, windows: [OPEN] },
  ]);
  const onConfirm = jest.fn();
  const view = await renderSheet({ groups: TWO_VISITS, onConfirm });

  expect(view.getByText("Select service slots")).toBeTruthy();
  expect(view.getByText("Services need different professionals, scheduled separately.")).toBeTruthy();
  expect(view.getByText("Pick a time for every visit to continue.")).toBeTruthy();

  await fireEvent.press(view.getByLabelText("Select Carpentry"));
  expect(mockStartsInput).toEqual({ cartVersion: 3, addressId: "addr-1", groupKey: "group-1" });
  await fireEvent.press(view.getByText("10:00 am – 11:00 am"));

  // Back on the list, with the first visit's time shown and the second still to pick.
  expect(view.getByText("Select service slots")).toBeTruthy();
  expect(view.getByLabelText("Change Carpentry")).toBeTruthy();
  await fireEvent.press(view.getByText("Confirm"));
  expect(onConfirm).not.toHaveBeenCalled();

  await fireEvent.press(view.getByLabelText("Select Plumbing"));
  await fireEvent.press(view.getByText("10:00 am – 11:00 am"));
  await fireEvent.press(view.getByText("Confirm"));

  expect(onConfirm).toHaveBeenCalledWith({
    "group-1": OPEN.startsAt,
    "group-2": OPEN.startsAt,
  });
});

test("with no open day the customer is told so, and no made-up times appear", async () => {
  mockStartsQuery = answered([
    { date: "2026-12-01", label: "Tomorrow", dayOfMonth: "1", hasAvailability: false, windows: [] },
  ]);
  const view = await renderSheet();

  expect(view.getByText("No start times are open right now")).toBeTruthy();
  expect(view.queryByText("8:00 am – 8:30 am")).toBeNull();
  expect(view.queryByText("Pick a day")).toBeNull();
});

test("a failed read of start times is an error with a retry, not a spinner", async () => {
  const refetch = jest.fn();
  mockStartsQuery = { isPending: false, isLoading: false, isError: true, data: undefined, refetch };
  const view = await renderSheet();

  expect(view.getByText("We could not load start times")).toBeTruthy();
  await fireEvent.press(view.getByText("Try again"));
  expect(refetch).toHaveBeenCalled();
});

test("a start-times query that is not running never shows a spinner that cannot end", async () => {
  // TanStack Query reports a disabled query as pending forever; it is not loading.
  mockStartsQuery = { isPending: true, isLoading: false, isError: false, data: undefined };
  const view = await renderSheet({ addressId: "" });

  expect(mockStartsInput).toBeNull();
  expect(view.queryByText("Loading available start times…")).toBeNull();
});
