import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/mobile-ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { VehicleHelpPage, VehicleLatePage } from "./vehicle-road";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
const client = mockClient;

jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("@vsolve/mobile-core"),
  getApiClient: () => mockClient,
}));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));

const BOOKING = "/api/v1/partner/rentals/vehicles/bookings/{booking_id}";
const ok = (data: unknown) => ({ data, response: { status: 200, ok: true } });
const params = { path: { booking_id: "b1" } };
const booking = {
  id: "b1", reference: "VR1A2B3C4D", status: "HANDOVER", mode: "PICKUP",
  starts_at: "2026-01-14T04:30:00Z", ends_at: "2099-01-16T04:30:00Z", days: 2,
  vehicle: { id: "creta", title: "Hyundai Creta", cover_url: "", fuel: "PETROL" },
  registration_number: "TS 09 AB 1234", customer_name: "Rahul", customer_phone: "+919000000009",
  licence_added: true, earn_paise: 500000, deposit_paise: 300000, total_paise: 825000,
  delivery_address: null, collection: { line: "Plot 18", area: "Madhapur", city: "Hyderabad", pincode: "500081" },
  delivery_directions_url: "", delivery: null, paid_at: "2026-01-01T00:00:00Z", can_cancel: true, ended: null, refund: null,
};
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

const ROAD = `${BOOKING}/road`;
const road = {
  ends_at: "2026-01-16T04:30:00Z", late: { minutes: 120, grace_minutes: 60, per_hour_paise: 15000, hours: 1, fee_paise: 15000 },
  next_booking_at: null, next_customer_waiting: false, can_extend: true, extension: null,
  cases: [{
    id: "c1", number: "RH1A2B3C4D", kind: "BREAKDOWN", status: "OPEN", description: "Will not start", report_number: "",
    place: "HITEC City", latitude: null, longitude: null, partner_helping_at: null, created_at: "2026-01-15T08:40:00Z", photos: [],
  }],
};
beforeEach(() => {
  jest.clearAllMocks();
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(ok(path === BOOKING ? booking : path === ROAD ? road : { open: true })),
  );
  client.POST.mockImplementation(() => Promise.resolve(ok(road)));
});

it("reports a late vehicle to Operations", async () => {
  await show(<VehicleLatePage bookingId="b1" />);
  await press(await screen.findByRole("button", { name: "Report not returned" }));
  await waitFor(() => expect(client.POST).toHaveBeenCalledWith(`${BOOKING}/overdue`, { params }));
});

it("says help is being arranged", async () => {
  await show(<VehicleHelpPage bookingId="b1" />);
  await press(await screen.findByRole("button", { name: "Arrange help" }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(`${BOOKING}/cases/{incident_id}/helping`, {
      params: { path: { booking_id: "b1", incident_id: "c1" } },
    }),
  );
});
