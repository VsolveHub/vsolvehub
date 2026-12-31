import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";

import { ConditionScreen } from "./condition-screen";
import { RentalScreen } from "./rental-screen";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: () => true };
const client = mockClient;
const router = mockRouter;
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => mockClient }));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/catalog/category-artwork", () => ({ resolveImageUrl: () => null }));
jest.mock("@/features/stays/view/area-map", () => ({ AreaMap: () => null }));
jest.mock("@/features/checkout/view/address-sheet", () => ({ AddressSheet: () => null }));
jest.mock("@/features/payment/view/pay-box", () => ({ PayBox: () => null }));
jest.mock("./open-payment", () => ({ useOpenPayment: () => jest.fn() }));
jest.mock("./licence-photo", () => ({ PhotoPermissionError: class extends Error {}, pickPhoto: jest.fn(), phonePhoto: jest.fn() }));

const ok = (data: unknown) => ({ data, error: undefined, response: { status: 200, ok: true, headers: { get: () => null } } });
const MINE = "/api/v1/me/rentals/vehicles/{booking_id}";
const HANDOVER = "/api/v1/me/rentals/vehicles/{booking_id}/handover";
const PAPERS = "/api/v1/me/rentals/vehicles/{booking_id}/papers";
const ROAD = "/api/v1/me/rentals/vehicles/{booking_id}/road";
const HOUR = 3_600_000;
const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();

const rental = (change: object = {}) => ({
  id: "b1", reference: "VR1A2B3C4D", status: "CONFIRMED", mode: "PICKUP", starts_at: at(-1), ends_at: at(47), days: 2,
  vehicle: { id: "creta", title: "Hyundai Creta", kind: "CAR", fuel: "PETROL", gearbox: "AUTOMATIC", seats: 5, engine_cc: null, cover_url: "" },
  daily_rate_paise: 250000, rent_paise: 500000, platform_fee_percent: 5, platform_fee_paise: 25000,
  deposit_paise: 300000, delivery_paise: 0, total_paise: 825000, delivery_address: null, delivery: null,
  paid_at: "2026-01-01T00:00:00Z", can_cancel: true, ended: null, refund: null, created_at: "2026-01-01T00:00:00Z",
  payment_attempt_id: null, pay_by: null, to_pay_paise: 0, paid_paise: 825000,
  partner_name: "Sri Sai Rentals", partner_phone: "+919000000001", area: "Madhapur", city: "Hyderabad", collection: null,
  ...change,
});
const record = {
  id: "r1", revision: 1, odometer_km: 24580, fuel_percent: 75, marks: "Small mark on left door",
  items: ["VEHICLE_PAPERS", "PRIMARY_KEY"], recorded_at: at(-0.2), answer: "WAITING", difference: "",
  photos: [{ id: "p1", angle: "FRONT", taken_by: "PARTNER", url: "https://files.test/front" }],
};
const handover = (change: object = {}) => ({
  step: "WAITING", condition: record, handed_over_at: null, on_hold: false, code: "",
  registration_number: "", km_included: 600, extra_km_paise: 1200, ...change,
});

let queries: QueryClient;
async function show(page: ReactNode) {
  queries = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={queries}>
      <ToastProvider>{page}</ToastProvider>
    </QueryClientProvider>,
  );
}
let server: { rental: object; handover: object };
beforeEach(() => {
  jest.clearAllMocks();
  server = { rental: rental(), handover: handover() };
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path === MINE
          ? server.rental
          : path === HANDOVER
            ? server.handover
            : path === PAPERS
              ? [{ kind: "INSURANCE", expires_on: "2099-05-31", url: "https://files.test/insurance" }]
              : path === ROAD
                ? { late: { fee_paise: 30000 }, extension: null }
                : { open: true },
      ),
    ),
  );
  client.POST.mockResolvedValue(ok(handover({ step: "CODE", code: "4821" })));
});
afterEach(() => queries.clear());
const press = (element: Parameters<typeof fireEvent.press>[0]) => fireEvent.press(element);
const asked = (path: string) => client.GET.mock.calls.filter(([called]: unknown[]) => called === path);

describe("checking the vehicle's condition", () => {
  it("shows the partner's record and confirms exactly that one", async () => {
    await show(<ConditionScreen id="b1" />);
    expect(await screen.findByText("24,580 km")).toBeTruthy();
    expect(screen.getByText("¾ tank")).toBeTruthy();
    await press(screen.getByRole("button", { name: "Everything matches" }));
    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(HANDOVER, {
        params: { path: { booking_id: "b1" } },
        body: { record_id: "r1", matches: true, difference: "", photo_ids: [] },
      }),
    );
    // Back to the booking it came from, so one Back leaves it.
    await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith("/rentals/self-drive/bookings/b1"));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("sends a difference only once it is described", async () => {
    await show(<ConditionScreen id="b1" />);
    await press(await screen.findByRole("button", { name: "Report a difference" }));
    await press(screen.getByRole("button", { name: "Send to partner" }));
    expect(await screen.findByText("Describe the mark or reading.")).toBeTruthy();
    expect(client.POST).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(/What is different/), "Scratch on the rear bumper");
    await press(screen.getByRole("button", { name: "Send to partner" }));
    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(
        HANDOVER,
        expect.objectContaining({
          body: { record_id: "r1", matches: false, difference: "Scratch on the rear bumper", photo_ids: [] },
        }),
      ),
    );
  });

  it("can be checked in the hour before the start time", async () => {
    server.rental = rental({ starts_at: at(0.9) });
    await show(<ConditionScreen id="b1" />);
    expect(await screen.findByRole("button", { name: "Everything matches" })).toBeTruthy();
  });

  it("has nothing to confirm earlier than an hour before", async () => {
    server = { rental: rental({ starts_at: at(1.1) }), handover: handover({ step: "LICENCE", condition: null }) };
    await show(<ConditionScreen id="b1" />);
    expect(await screen.findByText("Not time yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Everything matches" })).toBeNull();
  });
});

describe("the collection code", () => {
  it("stays locked, and leads to the condition, until the server gives it", async () => {
    await show(<RentalScreen id="b1" landed={null} />);
    await press(await screen.findByText("Collection code"));
    expect(router.push).toHaveBeenCalledWith("/rentals/self-drive/bookings/b1/condition");
    expect(screen.queryByText("4821")).toBeNull();
  });

  it("shows once the condition is confirmed", async () => {
    server.handover = handover({ step: "CODE", code: "4821" });
    await show(<RentalScreen id="b1" landed={null} />);
    expect(await screen.findByText("4821")).toBeTruthy();
    expect(screen.getByText("Share only when you receive the keys.")).toBeTruthy();
    expect(screen.queryByText(/Your rental starts/)).toBeNull();
  });

  it("shows before the start time once the condition is confirmed, and says when the rental starts", async () => {
    server = { rental: rental({ starts_at: at(0.9) }), handover: handover({ step: "CODE", code: "4821" }) };
    await show(<RentalScreen id="b1" landed={null} />);
    expect(await screen.findByText("4821")).toBeTruthy();
    expect(screen.getByText(/Your rental starts/)).toBeTruthy();
  });

  it("is not asked for earlier than an hour before the start", async () => {
    server.rental = rental({ starts_at: at(1.1) });
    await show(<RentalScreen id="b1" landed={null} />);
    expect(await screen.findByText("Collection code")).toBeTruthy();
    expect(screen.getByText("You’ll get it at handover, after you check the vehicle.")).toBeTruthy();
    expect(asked(HANDOVER)).toHaveLength(0);
  });
});

describe("an active rental", () => {
  beforeEach(() => {
    server = {
      rental: rental({ status: "HANDOVER", can_cancel: false }),
      handover: handover({ step: "DONE", handed_over_at: at(-0.1), registration_number: "TS 09 AB 1234" }),
    };
  });

  it("shows the clock and the readings, and asks for the papers only when opened", async () => {
    await show(<RentalScreen id="b1" landed={null} />);
    expect(await screen.findByText("On rent")).toBeTruthy();
    expect(await screen.findByText("24,580 km")).toBeTruthy();
    expect(screen.getByText("600 km")).toBeTruthy();
    expect(asked(PAPERS)).toHaveLength(0);
    await press(screen.getByText("Vehicle papers"));
    expect(await screen.findByText("Insurance")).toBeTruthy();
    expect(asked(PAPERS)).toHaveLength(1);
  });

  it("says when it is overdue", async () => {
    server.rental = rental({ status: "HANDOVER", can_cancel: false, ends_at: at(-2) });
    await show(<RentalScreen id="b1" landed={null} />);
    expect(await screen.findByText("Overdue")).toBeTruthy();
    expect(screen.getByText("View late fee")).toBeTruthy();
    expect(await screen.findByText("₹300 so far")).toBeTruthy();
  });
});
