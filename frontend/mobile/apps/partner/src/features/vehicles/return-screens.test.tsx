import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/mobile-ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { VehicleReturnPage } from "./vehicle-return";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
const client = mockClient;

jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("@vsolve/mobile-core"),
  getApiClient: () => mockClient,
}));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));

const BOOKING = "/api/v1/partner/rentals/vehicles/bookings/{booking_id}";
const RETURN = `${BOOKING}/return`;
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
const record = {
  id: "r1", revision: 1, odometer_km: 24580, fuel_percent: 75, marks: "", items: ["PRIMARY_KEY"],
  recorded_at: "2026-01-14T04:40:00Z", answer: "MATCHES", difference: "", photos: [],
};
const returned = (change: object = {}) => ({
  step: "RETURN", return_reported_at: null, returned_at: null, inspect_by: null, reply_by: null,
  deposit_paise: 300000, charges: [], claimed_paise: 0, deposit_used_paise: 0, refund_paise: 300000,
  balance_paise: 0, balance_paid_at: null, refund_state: "NONE", driven_km: null, km_included: 600,
  extra_km: 0, extra_km_paise: 1200, angles: ["FRONT"], items: ["PRIMARY_KEY"], before: record, after: null,
  ...change,
});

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

let server: object;
beforeEach(() => {
  jest.clearAllMocks();
  server = returned();
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path === BOOKING
          ? booking
          : path === RETURN
            ? server
            : path.endsWith("/after")
              ? { completed: false, can_rate_customer: false, can_add_fine: false, fines: [] }
              : { open: true },
      ),
    ),
  );
  client.POST.mockImplementation(() => Promise.resolve(ok(server)));
});
const inspected = (change: object = {}) =>
  returned({ step: "INSPECTION", returned_at: "2099-01-16T04:30:00Z", after: record, driven_km: 0, ...change });

it("does not save an inspection without the reading and photos", async () => {
  await show(<VehicleReturnPage bookingId="b1" />);
  await press(await screen.findByRole("button", { name: "Continue" }));
  expect(await screen.findByText("Take every photo before you send the record.")).toBeTruthy();
  expect(client.POST).not.toHaveBeenCalled();
});

it("asks before saying the vehicle has not come back", async () => {
  server = returned({ return_reported_at: "2099-01-16T04:30:00Z", inspect_by: "2099-01-16T12:30:00Z" });
  await show(<VehicleReturnPage bookingId="b1" />);
  await press(await screen.findByText("Vehicle not returned"));
  expect(client.POST).not.toHaveBeenCalled();
  await press(await screen.findByRole("button", { name: "Tell them" }));
  await waitFor(() => expect(client.POST).toHaveBeenCalledWith(`${RETURN}/not-returned`, { params }));
});

it("asks before refunding the whole deposit", async () => {
  server = inspected();
  await show(<VehicleReturnPage bookingId="b1" />);
  await press(await screen.findByRole("button", { name: "Refund full deposit" }));
  expect(client.POST).not.toHaveBeenCalled();
  // The sheet's own button comes before the page's footer button.
  const buttons = await screen.findAllByRole("button", { name: "Refund full deposit" });
  await press(buttons[0]!);
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(`${RETURN}/charges`, { params, body: { claims: [] } }),
  );
});

it("sends a charge only with a proper amount", async () => {
  server = inspected();
  await show(<VehicleReturnPage bookingId="b1" />);
  await press(await screen.findByRole("button", { name: "Review inspection" }));
  await press(await screen.findByRole("checkbox", { name: "Cleaning" }));
  await press(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText("Enter an amount, like 1200.")).toBeTruthy();
  expect(client.POST).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText(/Cleaning · ₹/), "500");
  await press(screen.getByRole("button", { name: "Continue" }));
  await press(await screen.findByRole("button", { name: "Send to customer" }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(`${RETURN}/charges`, {
      params,
      body: { claims: [{ kind: "CLEANING", amount_paise: 50000, note: "", photo_ids: [] }] },
    }),
  );
});

it("keeps what was marked in the inspection for the settlement, and wants a photo of damage", async () => {
  server = inspected();
  await show(<VehicleReturnPage bookingId="b1" />);
  await press(await screen.findByRole("button", { name: "Review inspection" }));
  await press(await screen.findByRole("checkbox", { name: "Damage" }));
  await fireEvent.changeText(screen.getByLabelText(/Damage · ₹/), "1200");
  await press(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText("−₹1,200")).toBeTruthy();
  await press(screen.getByRole("button", { name: "Send to customer" }));
  expect(await screen.findByText("Add a photo of the damage.")).toBeTruthy();
  expect(screen.getByText("₹1,800 refundable if accepted.")).toBeTruthy();
  expect(client.POST).not.toHaveBeenCalled();
});

it("counts the late fee before it offers the whole deposit back", async () => {
  server = inspected({ late_fee_paise: 30000 });
  await show(<VehicleReturnPage bookingId="b1" />);
  expect(await screen.findByText("−₹300")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Refund full deposit" })).toBeNull();
  expect(screen.getByRole("button", { name: "Send to customer" })).toBeTruthy();
});

it("shows where a disputed claim stands", async () => {
  server = inspected({
    step: "REVIEW",
    charges: [{
      id: "c1", kind: "DAMAGE", amount_paise: 120000, note: "", status: "DISPUTED", approved_paise: null,
      dispute_reason: "TOO_HIGH", dispute_note: "Small mark", decision_note: "", evidence: [],
    }],
  });
  await show(<VehicleReturnPage bookingId="b1" />);
  expect(await screen.findByText("Operations is reviewing the disputed charges.")).toBeTruthy();
  expect(screen.getByText("Reason: Amount too high")).toBeTruthy();
});
