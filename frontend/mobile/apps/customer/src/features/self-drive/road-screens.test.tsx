import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";

import { ExtendScreen } from "./extend-screen";
import { HelpScreen } from "./help-screen";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: () => true };
const client = mockClient;

jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => mockClient }));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));
jest.mock("@/features/addresses/locate-device", () => ({ getDevicePosition: jest.fn(), locateErrorMessage: () => "" }));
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
const ROAD = "/api/v1/me/rentals/vehicles/{booking_id}/road";
const EXTENSION = "/api/v1/me/rentals/vehicles/{booking_id}/extension";
const CASES = "/api/v1/me/rentals/vehicles/{booking_id}/cases";

const road = (change: object = {}) => ({
  ends_at: at(20), late: { minutes: 0, grace_minutes: 60, per_hour_paise: 15000, hours: 0, fee_paise: 0 },
  next_booking_at: null, next_customer_waiting: false, can_extend: true, extension: null, cases: [], ...change,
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
beforeEach(() => {
  jest.clearAllMocks();
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path === MINE
          ? rental()
          : path === ROAD
            ? road()
            : path === EXTENSION
              ? { days: 1, ends_at: at(44), rent_paise: 250000, fee_paise: 12500, total_paise: 262500 }
              : { open: true },
      ),
    ),
  );
  client.POST.mockImplementation(() => Promise.resolve(ok(road())));
});
afterEach(() => queries.clear());
const press = (element: Parameters<typeof fireEvent.press>[0]) => fireEvent.press(element);

it("asks for one more day at the server's price", async () => {
  await show(<ExtendScreen id="b1" />);
  expect(await screen.findByText("₹2,625")).toBeTruthy();
  await press(screen.getByRole("button", { name: "Request extension" }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(EXTENSION, { params: { path: { booking_id: "b1" } }, body: { days: 1 } }),
  );
});

it("goes back to the booking it came from, not on to a second copy of it", async () => {
  const answer = client.GET.getMockImplementation();
  client.GET.mockImplementation((path: string) =>
    path === ROAD ? Promise.resolve(ok(road({ can_extend: false }))) : answer?.(path),
  );
  await show(<ExtendScreen id="b1" />);
  await press(await screen.findByRole("button", { name: "Back to rental" }));
  expect(mockRouter.dismissTo).toHaveBeenCalledWith("/rentals/self-drive/bookings/b1");
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

it("closes a sent report back to the booking", async () => {
  client.POST.mockImplementation(() =>
    Promise.resolve(ok(road({ cases: [{ id: "c1", number: "12", kind: "BREAKDOWN", status: "OPEN" }] }))),
  );
  await show(<HelpScreen id="b1" />);
  await press(await screen.findByText("Breakdown"));
  await fireEvent.changeText(screen.getByLabelText(/What happened/), "Will not start");
  await press(screen.getByRole("button", { name: "Send report" }));
  await press(await screen.findByRole("button", { name: "Back to rental" }));
  expect(mockRouter.dismissTo).toHaveBeenCalledWith("/rentals/self-drive/bookings/b1");
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

it("shows 112 first, and sends a report only once it is described", async () => {
  await show(<HelpScreen id="b1" />);
  expect(screen.getByText("112")).toBeTruthy();
  await press(await screen.findByText("Breakdown"));
  await press(screen.getByRole("button", { name: "Send report" }));
  expect(await screen.findByText("Describe the problem.")).toBeTruthy();
  expect(client.POST).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText(/What happened/), "Will not start");
  await press(screen.getByRole("button", { name: "Send report" }));
  await waitFor(() => expect(client.POST).toHaveBeenCalledWith(CASES, expect.anything()));
});
