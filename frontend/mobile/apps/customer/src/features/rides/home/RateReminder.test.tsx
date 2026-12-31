import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

import type { RideHistoryRow } from "../queries";
import { RateReminder } from "./RateReminder";

const mockRide = {
  id: "r1",
  kind: "RIDE",
  state: "COMPLETED",
  my_rating: null,
  fare_paise: 4000,
  final_fare_paise: 4300,
  fare_lines: [],
  captain: { name: "Ravi Kumar", photo_url: null },
};
jest.mock("../queries", () => ({
  ...jest.requireActual("../queries"),
  useRide: () => ({ data: mockRide }),
  rateCaptain: jest.fn(),
}));

function row(extra: Partial<RideHistoryRow> = {}): RideHistoryRow {
  return {
    id: "r1",
    kind: "RIDE",
    state: "COMPLETED",
    completed_at: new Date().toISOString(),
    captain: { name: "Ravi Kumar" },
    my_rating: null,
    ...extra,
  } as RideHistoryRow;
}

function renderReminder(rows: RideHistoryRow[]) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RateReminder rows={rows} />
    </QueryClientProvider>,
  );
}

beforeEach(async () => {
  await AsyncStorage.clear();
});

test("asks to rate the last trip, and opens the rating sheet without the Pay card", async () => {
  const view = await renderReminder([row()]);

  await fireEvent.press(await view.findByText("Rate your trip with Ravi"));

  expect(await view.findByText("How was your ride with Ravi?")).toBeTruthy();
  expect(view.getByText("Rate your trip")).toBeTruthy();
  expect(view.queryByText("Pay Ravi by cash or UPI")).toBeNull();
  expect(view.getByText("Not now")).toBeTruthy();
});

test("the cross hides it for that trip, and it stays hidden", async () => {
  const view = await renderReminder([row()]);

  await fireEvent.press(await view.findByLabelText("Hide this"));
  expect(view.queryByText("Rate your trip with Ravi")).toBeNull();
  await waitFor(async () => expect(await AsyncStorage.getItem("vsolve-rides-rate-dismissed")).toBe("r1"));
  await view.unmount();

  const again = await renderReminder([row()]);
  await waitFor(() => expect(again.queryByText("Rate your trip with Ravi")).toBeNull());
});

test("says nothing for a rated trip", async () => {
  const view = await renderReminder([row({ my_rating: 5 })]);
  await waitFor(() => expect(view.queryByText(/Rate your/)).toBeNull());
});
