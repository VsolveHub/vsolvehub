// Ported from frontend/apps/customer/features/bookings/view/next-step-bar.test.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { group, unit } from "@/features/bookings/fixtures";

import { NextStepBar } from "./next-step-bar";

// The link's target is kept on a wrapper so the test can read where the bar leads.
jest.mock("expo-router", () => {
  const { View } = jest.requireActual("react-native");
  return {
    Link: ({ href, children }: { href: string; children: ReactNode }) => <View testID={`link:${href}`}>{children}</View>,
  };
});

let mockStatuses: Record<string, string> = {};
const mockVisitRead = jest.fn();

jest.mock("@/features/visit/queries", () => {
  const actual = jest.requireActual("@/features/visit/queries");
  return {
    ...actual,
    visitQuery: (bookingId: string) => ({
      queryKey: ["visit", bookingId],
      queryFn: () => {
        mockVisitRead(bookingId);
        return Promise.resolve({
          id: bookingId,
          status: mockStatuses[bookingId] ?? "CONFIRMED",
          version: 1,
          partner_display_name: "Rohith",
          customer_choice_until: null,
          more_time: { pending: null, arriving_by: null },
        });
      },
    }),
  };
});


let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function paid(units: ReturnType<typeof unit>[]) {
  return group({ status: "BOOKED", order_id: "order-1", recovery_action: "NONE", units });
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockStatuses = {};
  mockVisitRead.mockClear();
});

describe("NextStepBar", () => {
  it("leads to the visit page when the work is waiting to be confirmed", async () => {
    mockStatuses = { "b-1": "COMPLETION_SUBMITTED" };
    await render(
      <NextStepBar group={paid([unit({ status: "BOOKED", booking_id: "b-1", booking_status: "COMPLETION_SUBMITTED" })])} />,
      { wrapper },
    );

    expect(await screen.findByLabelText("Check Rohith's work & confirm")).toBeTruthy();
    expect(screen.getByTestId("link:/bookings/group-1/visits/b-1")).toBeTruthy();
    expect(screen.queryByText(/^\+\d/)).toBeNull();
  });

  it("shows the most urgent step first and counts the rest", async () => {
    mockStatuses = { "b-1": "COMPLETION_SUBMITTED", "b-2": "ARRIVED" };
    await render(
      <NextStepBar
        group={paid([
          unit({ status: "BOOKED", booking_id: "b-1", booking_status: "COMPLETION_SUBMITTED" }),
          unit({ id: "fu-2", position: 1, status: "BOOKED", booking_id: "b-2", booking_status: "ARRIVED" }),
        ])}
      />,
      { wrapper },
    );

    expect(
      await screen.findByLabelText("Visit 2 · Rohith is at your door. Share code, and 1 more to do"),
    ).toBeTruthy();
    expect(screen.getByTestId("link:/bookings/group-1/visits/b-2")).toBeTruthy();
    expect(screen.getByText("+1")).toBeTruthy();
  });

  it("renders nothing when there is nothing to do", async () => {
    mockStatuses = { "b-1": "CONFIRMED" };
    await render(
      <NextStepBar group={paid([unit({ status: "BOOKED", booking_id: "b-1", booking_status: "CONFIRMED" })])} />,
      { wrapper },
    );

    await waitFor(() => expect(mockVisitRead).toHaveBeenCalledWith("b-1"));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByTestId("next-step-bar")).toBeNull();
  });
});
