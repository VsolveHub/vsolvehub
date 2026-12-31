import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/mobile-ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { VehicleDashboardCard } from "./vehicle-dashboard";
import { AfterRental, VehicleReviewsPage } from "./vehicle-after";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
const client = mockClient;

jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("@vsolve/mobile-core"),
  getApiClient: () => mockClient,
}));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));

const ok = (data: unknown) => ({ data, response: { status: 200, ok: true } });
const params = { path: { booking_id: "b1" } };
let queries: QueryClient;
async function show(page: ReactNode) {
  queries = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <QueryClientProvider client={queries}>
        <ToastProvider>{page}</ToastProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}
afterEach(() => queries.clear());
const press = (element: Parameters<typeof fireEvent.press>[0]) => fireEvent.press(element);

const AFTER = "/api/v1/partner/rentals/vehicles/bookings/{booking_id}/after";
const RATING = "/api/v1/partner/rentals/vehicles/bookings/{booking_id}/customer-rating";
const DASHBOARD = "/api/v1/partner/rentals/vehicles/dashboard";
const REVIEWS = "/api/v1/partner/rentals/vehicles/reviews";

const after = {
  completed: true, earned_paise: 500_000, payable_at: null, deposit_returned_paise: 300_000, listing_live: true,
  customer_name: "Rahul", can_rate_customer: true, customer_score: null, can_add_fine: true,
  fine_until: "2026-02-15T08:30:00Z", handed_over_at: "2026-01-14T04:30:00Z", returned_at: "2026-01-16T08:30:00Z",
  fines: [],
};
const score = { average: 4.8, count: 2, stars: [1, 1, 0, 0, 0] };
const dashboard = {
  vehicles: 3, available: 2, reserved: 0, on_rent: 1, today: [], earned_paise: 3_250_000,
  attention: [{ kind: "LATE", booking_id: "b1", vehicle_id: "v1", vehicle_title: "Hyundai Creta", at: null, days_left: null }],
  week: Array.from({ length: 7 }, (_, offset) => ({ day: `2026-01-${15 + offset}`, count: 0 })),
};
let server: object;
beforeEach(() => {
  jest.clearAllMocks();
  server = dashboard;
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path === AFTER
          ? after
          : path === DASHBOARD
            ? server
            : path === REVIEWS
              ? { vehicle: score, partner: score, reviews: [] }
              : [],
      ),
    ),
  );
  client.POST.mockImplementation(() => Promise.resolve(ok(after)));
});

it("shows what was earned and rates the customer once", async () => {
  await show(<AfterRental bookingId="b1" />);
  await press(await screen.findByRole("radio", { name: "4 stars" }));
  await press(screen.getByRole("radio", { name: "5 stars" }));
  expect(client.POST).not.toHaveBeenCalled();
  await press(screen.getByRole("button", { name: "Send rating" }));
  await waitFor(() => expect(client.POST).toHaveBeenCalledWith(RATING, { params, body: { score: 5 } }));
});

it("opens the late page from what needs attention", async () => {
  await show(<VehicleDashboardCard />);
  await press(await screen.findByRole("button", { name: "Late return, Hyundai Creta" }));
  expect(mockRouter.push).toHaveBeenCalledWith("/rentals/vehicles/bookings/b1/late");
});

it("shows nothing to a partner with no vehicles", async () => {
  server = { ...dashboard, vehicles: 0 };
  await show(<VehicleDashboardCard />);
  await waitFor(() => expect(client.GET).toHaveBeenCalled());
  expect(screen.queryByText("Fleet overview")).toBeNull();
});

it("says when there are no reviews", async () => {
  await show(<VehicleReviewsPage />);
  expect(await screen.findByText("No reviews yet.")).toBeTruthy();
});
