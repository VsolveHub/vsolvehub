import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/mobile-ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { VehicleBooking } from "./vehicle-booking";
import { VehicleHandover } from "./vehicle-handover";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
const client = mockClient;
const router = mockRouter;
jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("@vsolve/mobile-core"),
  getApiClient: () => mockClient,
}));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));

const BOOKING = "/api/v1/partner/rentals/vehicles/bookings/{booking_id}";
const HANDOVER = `${BOOKING}/handover`;
const LICENCE = `${HANDOVER}/licence`;
const CONDITION = `${HANDOVER}/condition`;
const ok = (data: unknown) => ({ data, response: { status: 200, ok: true } });
const refused = (code: string, message: string) => ({
  data: undefined,
  error: { error: { code, message, details: {}, request_id: "r", retryable: false } },
  response: { status: 409, ok: false, headers: { get: () => null } },
});
const params = { path: { booking_id: "b1" } };

const booking = {
  id: "b1", reference: "VR1A2B3C4D", status: "CONFIRMED", mode: "PICKUP",
  starts_at: "2026-01-14T04:30:00Z", ends_at: "2099-01-16T04:30:00Z", days: 2,
  vehicle: { id: "creta", title: "Hyundai Creta", cover_url: "", fuel: "PETROL" },
  registration_number: "TS 09 AB 1234", customer_name: "Rahul", customer_phone: "+919000000009",
  licence_added: true, earn_paise: 500000, deposit_paise: 300000, total_paise: 825000,
  delivery_address: null, collection: { line: "Plot 18", area: "Madhapur", city: "Hyderabad", pincode: "500081" },
  delivery_directions_url: "", delivery: null, paid_at: "2026-01-01T00:00:00Z", can_cancel: true, ended: null, refund: null,
};
const photo = (id: string, angle: string, side = "PARTNER") => ({ id, angle, taken_by: side, url: `https://files.test/${id}` });
const record = {
  id: "r1", revision: 1, odometer_km: 24580, fuel_percent: 75, marks: "Mark on door", items: ["PRIMARY_KEY"],
  recorded_at: "2026-01-14T04:40:00Z", answer: "WAITING", difference: "",
  photos: [photo("p1", "FRONT"), photo("p2", "REAR")],
};
const handover = (change: object = {}) => ({
  step: "LICENCE", condition: null, handed_over_at: null, blocked: "",
  angles: ["FRONT", "REAR"], items: ["VEHICLE_PAPERS", "PRIMARY_KEY"], ...change,
});
const licence = {
  name: "Rahul Kumar", number: "TS 09 •••• 2481", licence_class: "LMV", expires_on: "2032-05-31", date_of_birth: "1997-03-02", photo_url: "https://files.test/licence",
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

let server: { booking: object; handover: object };
beforeEach(() => {
  jest.clearAllMocks();
  server = { booking, handover: handover() };
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path === BOOKING
          ? server.booking
          : path === HANDOVER
            ? server.handover
            : path === LICENCE
              ? licence
              : path === `${BOOKING}/road`
                ? { late: { minutes: 0, fee_paise: 0 }, extension: null, cases: [] }
                : { open: true },
      ),
    ),
  );
});
const asked = (path: string) => client.GET.mock.calls.filter(([called]: unknown[]) => called === path);

it("opens the licence from a paid booking, only when it is asked for", async () => {
  await show(<VehicleBooking bookingId="b1" />);
  const view = await screen.findByRole("button", { name: "View licence" });
  expect(asked(LICENCE)).toHaveLength(0);
  await press(view);
  expect(await screen.findByText("TS 09 •••• 2481 · LMV")).toBeTruthy();
  expect(asked(LICENCE)).toHaveLength(1);
});

it("starts the handover from the booking", async () => {
  await show(<VehicleBooking bookingId="b1" />);
  await press(await screen.findByRole("button", { name: "Start handover" }));
  expect(router.push).toHaveBeenCalledWith("/rentals/vehicles/bookings/b1/handover");
});

describe("the licence check", () => {
  it("needs every check before it can match", async () => {
    client.POST.mockResolvedValue(ok(handover({ step: "CONDITION" })));
    await show(<VehicleHandover bookingId="b1" />);
    expect(await screen.findByText("TS 09 •••• 2481 · LMV")).toBeTruthy();
    await press(screen.getByRole("button", { name: "Licence matches" }));
    expect(await screen.findByText("Tick every check before you continue.")).toBeTruthy();
    expect(client.POST).not.toHaveBeenCalled();
    for (const box of screen.getAllByRole("checkbox")) await press(box);
    await press(screen.getByRole("button", { name: "Licence matches" }));
    await waitFor(() => expect(client.POST).toHaveBeenCalledWith(LICENCE, { params, body: { matches: true } }));
    expect(await screen.findByText("Record condition")).toBeTruthy();
  });

  it("asks before it reports a problem, then stops the handover", async () => {
    client.POST.mockResolvedValue(ok(handover({ blocked: "licence_mismatch" })));
    await show(<VehicleHandover bookingId="b1" />);
    await press(await screen.findByRole("button", { name: "There’s a problem" }));
    expect(client.POST).not.toHaveBeenCalled();
    await press(await screen.findByRole("button", { name: "Report problem" }));
    await waitFor(() => expect(client.POST).toHaveBeenCalledWith(LICENCE, { params, body: { matches: false } }));
    expect(await screen.findByText("Keep the keys until support resolves the mismatch.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Licence matches" })).toBeNull();
  });

  it("does not start the check too early, and says when it opens", async () => {
    server = {
      booking: { ...booking, starts_at: "2099-01-14T04:30:00Z" },
      handover: handover({ blocked: "handover_too_early" }),
    };
    await show(<VehicleHandover bookingId="b1" />);
    expect(await screen.findByText("Too early for handover")).toBeTruthy();
    // An hour before 10:00 AM.
    expect(screen.getByText(/You can start on .*9:00 AM/)).toBeTruthy();
    expect(asked(LICENCE)).toHaveLength(0);
  });
});

describe("the condition record", () => {
  it("is not sent without the reading and every photo", async () => {
    server.handover = handover({ step: "CONDITION" });
    await show(<VehicleHandover bookingId="b1" />);
    await press(await screen.findByRole("button", { name: "Send for confirmation" }));
    expect(await screen.findByText("Enter the reading in km, like 24580.")).toBeTruthy();
    expect(screen.getByText("Take every photo before you send the record.")).toBeTruthy();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("is updated after a difference, starting from what was sent", async () => {
    const different = { ...record, answer: "DIFFERENT", difference: "Scratch on the rear bumper" };
    server.handover = handover({ step: "DIFFERENT", condition: different });
    client.POST.mockResolvedValue(ok(handover({ step: "WAITING", condition: { ...record, id: "r2", revision: 2 } })));
    await show(<VehicleHandover bookingId="b1" />);
    expect(await screen.findByText("Scratch on the rear bumper")).toBeTruthy();
    await press(screen.getByRole("button", { name: "Update record" }));
    await fireEvent.changeText(await screen.findByLabelText(/Existing marks/), "Mark on door, scratch on bumper");
    await press(screen.getByRole("button", { name: "Send for confirmation" }));
    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(CONDITION, {
        params,
        body: {
          odometer_km: 24580, fuel_percent: 75, marks: "Mark on door, scratch on bumper",
          items: ["PRIMARY_KEY"], photo_ids: ["p1", "p2"],
        },
      }),
    );
    expect(await screen.findByText("Waiting for Rahul")).toBeTruthy();
  });
});

describe("the collection code", () => {
  beforeEach(() => {
    server.handover = handover({ step: "CODE", condition: { ...record, answer: "CONFIRMED" } });
  });

  it("needs four digits, and says when they are wrong", async () => {
    client.POST.mockResolvedValue(refused("handover_pin_invalid", "Wrong code."));
    await show(<VehicleHandover bookingId="b1" />);
    const field = await screen.findByLabelText(/Collection code/);
    await fireEvent.changeText(field, "48");
    await press(screen.getByRole("button", { name: "Hand over vehicle" }));
    expect(await screen.findByText("Enter all four digits.")).toBeTruthy();
    expect(client.POST).not.toHaveBeenCalled();
    await fireEvent.changeText(field, "4822");
    await press(screen.getByRole("button", { name: "Hand over vehicle" }));
    expect(await screen.findByText("Incorrect code. Ask Rahul to check it.")).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("is not taken before the start time", async () => {
    server.booking = { ...booking, starts_at: "2099-01-14T04:30:00Z" };
    await show(<VehicleHandover bookingId="b1" />);
    await fireEvent.changeText(await screen.findByLabelText(/Collection code/), "4821");
    expect(screen.getByText(/You can hand over from .*10:00 AM/)).toBeTruthy();
    await press(screen.getByRole("button", { name: "Hand over vehicle" }));
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("starts the rental", async () => {
    client.POST.mockResolvedValue(ok(handover({ step: "DONE", condition: record })));
    await show(<VehicleHandover bookingId="b1" />);
    await fireEvent.changeText(await screen.findByLabelText(/Collection code/), "4821");
    await press(screen.getByRole("button", { name: "Hand over vehicle" }));
    await waitFor(() => expect(client.POST).toHaveBeenCalledWith(HANDOVER, { params, body: { code: "4821" } }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/rentals/vehicles/bookings/b1"));
  });
});

it("shows the active rental on the booking", async () => {
  server = { booking: { ...booking, status: "HANDOVER", can_cancel: false }, handover: handover({ step: "DONE", condition: record }) };
  await show(<VehicleBooking bookingId="b1" />);
  expect(await screen.findByText("Active rental")).toBeTruthy();
  expect(await screen.findByText("24,580 km")).toBeTruthy();
  expect(screen.getByText("¾ tank")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Inspect return" })).toBeTruthy();
});
