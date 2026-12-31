import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/mobile-ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { VehicleReviewsPage } from "./vehicle-after";
import { VehicleHome } from "./vehicle-dashboard";
import { VehicleEarnings } from "./vehicle-earnings";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
const client = mockClient;

jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("@vsolve/mobile-core"),
  getApiClient: () => mockClient,
}));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));

const BOOKING_ID = "1a2b3c4d-0000-4000-8000-000000000000";
const item = (change: object) => ({
  booking_id: "b1", vehicle_id: "v1", vehicle_title: "Hyundai Creta", at: null, days_left: null, ...change,
});
const vehicle = { id: "v1", title: "Hyundai Creta", kind: "CAR", photos: [], pickup_area: "Madhapur" };
const review = { id: "r1", name: "Ananya R.", score: 5, comment: "Spotless car.", reply: "", created_at: "2026-01-12T05:00:00Z" };
const score = { average: 4.8, count: 4, stars: [3, 1, 0, 0, 0] };
const entry = (change: object) => ({
  id: "e1", booking_id: null, kind: "EARNING", status: "PENDING", gross_paise: 500_000, commission_paise: 0,
  net_paise: 500_000, currency: "INR", calculation_snapshot: null, corrects_id: null, reason: "",
  clears_at: "2026-01-18T05:00:00Z", is_on_hold: false, created_at: "2026-01-16T05:00:00Z",
  origin: { type: "RENTAL", title: "Hyundai Creta", vehicle_kind: "CAR", rental_booking_id: BOOKING_ID, engagement_id: null },
  ...change,
});

let answers: Record<string, unknown>;
beforeEach(() => {
  jest.clearAllMocks();
  answers = {
    "/api/v1/partner/rentals/vehicles/dashboard": {
      vehicles: 6, available: 3, reserved: 1, on_rent: 2, earned_paise: 3_250_000,
      attention: [
        item({ kind: "DELIVERY" }),
        item({ kind: "PAPERS", booking_id: null, days_left: 15 }),
      ],
      today: [item({ kind: "COLLECTION", at: "2026-01-15T04:30:00Z" })],
      week: Array.from({ length: 7 }, (_, at) => ({ day: `2026-01-${15 + at}`, count: at })),
    },
    "/api/v1/partner/rentals/vehicles": [vehicle],
    "/api/v1/partner/rentals/vehicles/bookings/{booking_id}": {
      id: "b1", customer_name: "Rahul", customer_phone: "+919000000009",
    },
    "/api/v1/partner/rentals/vehicles/reviews": { vehicle: score, partner: score, reviews: [review] },
    "/api/v1/partner/earnings/": {
      withdrawable_paise: 1_250_000, clearing_paise: 400_000, reserved_paise: 100_000, held_paise: 0,
      paid_paise: 1_500_000, available_paise: 1_250_000, pending_paise: 400_000,
    },
    "/api/v1/partner/ledger/": { next: null, results: [entry({})] },
    "/api/v1/partner/payout-account/": { id: "a1", status: "VERIFIED", account_last4: "4076" },
    "/api/v1/partner/withdrawals/": { next: null, results: [] },
    "/api/v1/partner/withdrawals/preview/": {
      is_enabled: true, can_withdraw: true, amount_paise: 1_250_000, send_paise: 1_250_000, fee_paise: 0,
      needs_review: false, account_last4: "4076",
    },
  };
  client.GET.mockImplementation((path: string) =>
    Promise.resolve({ data: answers[path] ?? [], response: { status: 200, ok: true } }),
  );
  client.POST.mockResolvedValue({ data: {}, response: { status: 200, ok: true } });
});

let queries: QueryClient;
async function show(page: ReactNode) {
  queries = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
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
const button = (name: string | RegExp) => screen.findByRole("button", { name });

it("shows the fleet, what needs attention, today and the week", async () => {
  await show(<VehicleHome />);
  expect(await screen.findByText("Fleet overview")).toBeTruthy();
  expect(screen.getByLabelText("Available: 3")).toBeTruthy();
  expect(screen.getByText("2 items")).toBeTruthy();
  expect(screen.getByText("Price needed")).toBeTruthy();
  expect(screen.getByText("15 days left")).toBeTruthy();
  expect(screen.getByText("₹32,500 earned")).toBeTruthy();
  expect(screen.getByText("Collections and returns · January")).toBeTruthy();
  expect(await button("Call Rahul")).toBeTruthy();
  await fireEvent.press(await button("Add vehicle"));
  expect(mockRouter.push).toHaveBeenCalledWith("/rentals/vehicles/new");
});

it("says so when nothing happens today", async () => {
  answers["/api/v1/partner/rentals/vehicles/dashboard"] = {
    ...(answers["/api/v1/partner/rentals/vehicles/dashboard"] as object), today: [], attention: [],
  };
  await show(<VehicleHome />);
  expect(await screen.findByText("No collections or returns today.")).toBeTruthy();
  expect(screen.queryByText("Needs attention")).toBeNull();
});

it("asks before it sends the money to the bank", async () => {
  await show(<VehicleEarnings />);
  expect(await screen.findByText("Ready to withdraw")).toBeTruthy();
  expect(await screen.findByText("#VR1A2B3C4D · ₹5,000")).toBeTruthy();
  expect(await screen.findByText("Account ending 4076")).toBeTruthy();
  await fireEvent.press(await button("Withdraw ₹12,500"));
  expect(client.POST).not.toHaveBeenCalled();
  await fireEvent.press(await button("Withdraw"));
  await waitFor(() => expect(client.POST).toHaveBeenCalledWith("/api/v1/partner/withdrawals/", expect.anything()));
});

it("says why the money cannot be sent", async () => {
  answers["/api/v1/partner/withdrawals/preview/"] = {
    is_enabled: true, can_withdraw: false, amount_paise: 0, send_paise: 0, fee_paise: 0,
    refusal_reason: "below_minimum", refusal_message: "You need at least ₹100.",
  };
  await show(<VehicleEarnings />);
  expect(await screen.findByText("You need at least ₹100.")).toBeTruthy();
  expect((await button("Withdraw")).props.accessibilityState).toMatchObject({ disabled: true });
});

it("replies to a review", async () => {
  await show(<VehicleReviewsPage />);
  expect(await screen.findByText("Recent reviews")).toBeTruthy();
  await fireEvent.press(await button("Reply"));
  await fireEvent.changeText(await screen.findByLabelText(/Your reply/), "Thank you");
  await fireEvent.press(await button("Send reply"));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(
      "/api/v1/partner/rentals/vehicles/reviews/{review_id}/reply",
      { params: { path: { review_id: "r1" } }, body: { reply: "Thank you" } },
    ),
  );
});
