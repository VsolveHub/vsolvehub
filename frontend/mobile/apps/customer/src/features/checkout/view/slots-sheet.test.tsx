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

const GROUPS: SchedulingGroup[] = [
  { key: "group-1", label: "Carpentry", estimated_duration_minutes: 60, cart_item_ids: ["line-1"] },
];

const WINDOW = {
  id: "w-1",
  startsAt: "2026-12-01T10:00:00+05:30",
  label: "10:00 am – 11:00 am",
  startLabel: "10:00 am",
  isAvailable: true,
  unavailableLabel: null,
  unavailableReason: null,
  durationLabel: "about 1 hr",
  scarcityLabel: null,
};

function renderSheet(overrides: { addressId?: string; onConfirm?: jest.Mock } = {}) {
  return render(
    <SlotsSheet
      open
      onOpenChange={jest.fn()}
      groups={GROUPS}
      cartVersion={3}
      addressId={overrides.addressId ?? "addr-1"}
      onConfirm={overrides.onConfirm ?? jest.fn()}
    />,
  );
}

beforeEach(() => {
  mockStartsInput = undefined;
});

test("only the times the server offers are shown, and the chosen one is confirmed", async () => {
  mockStartsQuery = {
    isPending: false,
    isLoading: false,
    isError: false,
    data: {
      days: [
        { date: "2026-12-01", label: "Tomorrow", dayOfMonth: "1", hasAvailability: true, windows: [WINDOW] },
      ],
    },
  };
  const onConfirm = jest.fn();
  const view = await renderSheet({ onConfirm });

  await fireEvent.press(view.getByText("Select slot"));
  expect(mockStartsInput).toEqual({ cartVersion: 3, addressId: "addr-1", groupKey: "group-1" });
  expect(view.getByText("10:00 am – 11:00 am")).toBeTruthy();

  await fireEvent.press(view.getByText("10:00 am – 11:00 am"));
  await fireEvent.press(view.getByText("Confirm"));

  expect(onConfirm).toHaveBeenCalledWith({ "group-1": WINDOW.startsAt });
});

test("with no open day the customer is told so, and no made-up times appear", async () => {
  mockStartsQuery = {
    isPending: false,
    isLoading: false,
    isError: false,
    data: {
      days: [{ date: "2026-12-01", label: "Tomorrow", dayOfMonth: "1", hasAvailability: false, windows: [] }],
    },
  };
  const view = await renderSheet();

  await fireEvent.press(view.getByText("Select slot"));

  expect(view.getByText("No start times are open right now")).toBeTruthy();
  expect(view.queryByText("8:00 am – 8:30 am")).toBeNull();
  expect(view.queryByText("Pick a day")).toBeNull();
});

test("a failed read of start times is an error with a retry, not a spinner", async () => {
  const refetch = jest.fn();
  mockStartsQuery = { isPending: false, isLoading: false, isError: true, data: undefined, refetch };
  const view = await renderSheet();

  await fireEvent.press(view.getByText("Select slot"));

  expect(view.getByText("We could not load start times")).toBeTruthy();
  await fireEvent.press(view.getByText("Try again"));
  expect(refetch).toHaveBeenCalled();
});

test("a start-times query that is not running never shows a spinner that cannot end", async () => {
  // TanStack Query reports a disabled query as pending forever; it is not loading.
  mockStartsQuery = { isPending: true, isLoading: false, isError: false, data: undefined };
  const view = await renderSheet({ addressId: "" });

  await fireEvent.press(view.getByText("Select slot"));

  expect(mockStartsInput).toBeNull();
  expect(view.queryByText("Loading available start times…")).toBeNull();
});
