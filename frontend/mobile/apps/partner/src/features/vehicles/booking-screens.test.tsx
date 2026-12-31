import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/mobile-ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { VehicleBooking } from "./vehicle-booking";
import { VehicleBookings } from "./vehicle-bookings";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const client = mockClient;
jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("@vsolve/mobile-core"),
  getApiClient: () => mockClient,
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

const BOOKING = "/api/v1/partner/rentals/vehicles/bookings/{booking_id}";
const LIST = "/api/v1/partner/rentals/vehicles/bookings";
const TRANSPORT = "/api/v1/partner/rentals/bookings/{booking_id}/transport/{action}";
const ACT = "/api/v1/partner/rentals/bookings/{booking_id}/{action}";
const ok = (data: unknown) => ({ data, response: { status: 200, ok: true } });

const place = { line: "Plot 18", area: "Jubilee Hills", city: "Hyderabad", pincode: "500033" };
const request = {
  id: "b1", reference: "VR1A2B3C4D", status: "AWAITING_TRANSPORT_QUOTE", mode: "DELIVERY",
  starts_at: "2099-01-14T04:30:00Z", ends_at: "2099-01-16T04:30:00Z", days: 2,
  vehicle: { id: "creta", title: "Hyundai Creta", cover_url: "" },
  registration_number: "TS 09 AB 1234", customer_name: "Rahul", customer_phone: "+919000000009",
  licence_added: false, earn_paise: 500000, deposit_paise: 300000, total_paise: 825000,
  delivery_address: { ...place, contact_phone: "9876543210" }, collection: place, delivery_directions_url: "",
  delivery: {
    status: "REQUESTED", trip: null, customer_note: "Meet at Gate 2", quote_paise: null,
    quote_count: 0, max_quotes: 3, respond_by: "2099-01-13T12:30:00Z",
  },
  paid_at: null, can_cancel: true, ended: null, refund: null,
};
const confirmed = {
  ...request, status: "CONFIRMED", mode: "PICKUP", delivery: null, delivery_address: null,
  licence_added: true, paid_at: "2099-01-01T00:00:00Z",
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
type Pressed = Parameters<typeof fireEvent.press>[0];
const press = (element: Pressed) => fireEvent.press(element);
const type = (element: Pressed, value: string) => fireEvent.changeText(element, value);

let booking: object;
beforeEach(() => {
  jest.clearAllMocks();
  booking = request;
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path === BOOKING
          ? booking
          : path === LIST
            ? { next: null, previous: null, results: [booking] }
            : { open: true },
      ),
    ),
  );
  client.POST.mockResolvedValue(ok({}));
});

describe("the bookings of vehicles", () => {
  it("shows a request that needs a price", async () => {
    await show(<VehicleBookings initialTab="requests" />);
    expect(await screen.findByText("Price needed")).toBeTruthy();
    expect(screen.getByText("Send delivery price")).toBeTruthy();
    expect(client.GET).toHaveBeenCalledWith(LIST, { params: { query: { tab: "requests" } } });
  });
});

describe("a delivery request", () => {
  it("sends the price in paise, and nothing without one", async () => {
    await show(<VehicleBooking bookingId="b1" />);
    await press(await screen.findByRole("button", { name: "Send price" }));
    expect(await screen.findByText("Enter the delivery price.")).toBeTruthy();
    expect(client.POST).not.toHaveBeenCalled();
    await type(screen.getByLabelText(/Delivery price/), "400");
    await press(screen.getByRole("radio", { name: "Drop only" }));
    await press(screen.getByRole("button", { name: "Send price" }));
    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(TRANSPORT, {
        params: { path: { booking_id: "b1", action: "quote" } },
        body: { amount_paise: 40000, trip: "ONE_WAY", note: "" },
      }),
    );
  });

  it("asks before declining", async () => {
    await show(<VehicleBooking bookingId="b1" />);
    await press(await screen.findByRole("button", { name: "Decline" }));
    expect(await screen.findByText("Decline this delivery?")).toBeTruthy();
    expect(client.POST).not.toHaveBeenCalled();
    // The sheet's own button comes before the page's footer button.
    await press(screen.getAllByRole("button", { name: "Decline" })[0]!);
    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(
        TRANSPORT,
        expect.objectContaining({ params: { path: { booking_id: "b1", action: "decline" } } }),
      ),
    );
  });

  it("cannot be priced again after three rejected prices", async () => {
    booking = { ...request, delivery: { ...request.delivery, status: "DECLINED", quote_count: 3 } };
    await show(<VehicleBooking bookingId="b1" />);
    expect(await screen.findByText(/rejected all 3 prices/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /price/ })).toBeNull();
  });
});

it("cancels a paid booking with the reason, and names the refund first", async () => {
  booking = confirmed;
  await show(<VehicleBooking bookingId="b1" />);
  expect(await screen.findByText("Licence added")).toBeTruthy();
  await press(screen.getByRole("button", { name: "Cancel booking" }));
  expect(await screen.findByText("Rahul gets a full refund of ₹8,250.")).toBeTruthy();
  await press(screen.getByRole("radio", { name: "Maintenance needed" }));
  const buttons = screen.getAllByRole("button", { name: "Cancel booking" });
  await press(buttons[buttons.length - 1]!);
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(ACT, {
      params: { path: { booking_id: "b1", action: "cancel" } },
      body: { pin: "", reason: "Maintenance needed", consume_paise: 0, photo_ids: [] },
    }),
  );
});
