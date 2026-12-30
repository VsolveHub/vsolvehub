import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";

import { FinesScreen, RateScreen } from "./after-screens";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: () => true };
const client = mockClient;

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
const AFTER = "/api/v1/me/rentals/vehicles/{booking_id}/after";
const REVIEW = "/api/v1/me/rentals/vehicles/{booking_id}/review";

// Both pages also request the booked vehicle independently of the after-return record.
const rental = {
  id: "b1", status: "COMPLETED", starts_at: "2026-01-14T04:30:00Z", ends_at: "2026-01-16T04:30:00Z",
  vehicle: { id: "v1", title: "Booked vehicle", kind: "CAR", fuel: "PETROL", gearbox: "AUTOMATIC", seats: 5, engine_cc: null, cover_url: "" },
};
const fine = {
  id: "f1", kind: "TRAFFIC", occurred_at: "2026-01-15T08:50:00Z", place: "Madhapur Main Road", amount_paise: 50_000,
  status: "WAITING", due_paise: 50_000, approved_paise: null, dispute_note: "", decision_note: "", photos: [],
};
let server: object;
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
  server = { completed: true, can_review: true, review: null, fines: [fine] };
  client.GET.mockImplementation((path: string) => Promise.resolve(ok(path === AFTER ? server : path === MINE ? rental : { open: true })));
  client.POST.mockImplementation(() => Promise.resolve(ok(server)));
});
afterEach(() => queries.clear());
const press = (element: Parameters<typeof fireEvent.press>[0]) => fireEvent.press(element);

it("offers to pay or dispute a fine", async () => {
  await show(<FinesScreen id="b1" />);
  expect(await screen.findByText(rental.vehicle.title)).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Pay ₹500" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Dispute Traffic fine" })).toBeTruthy();
});

it("sends a rating once both have stars", async () => {
  await show(<RateScreen id="b1" />);
  expect(await screen.findByText(rental.vehicle.title)).toBeTruthy();
  await press(await screen.findByRole("radio", { name: "5 stars for Vehicle" }));
  await press(screen.getByRole("radio", { name: "4 stars for Partner" }));
  await press(screen.getByRole("button", { name: "Submit" }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(REVIEW, {
      params: { path: { booking_id: "b1" } },
      body: { vehicle_score: 5, partner_score: 4, tags: [], comment: "" },
    }),
  );
  // Thanked first, then on to their past rentals.
  await press(await screen.findByRole("button", { name: "Done" }));
  expect(mockRouter.dismissTo).toHaveBeenCalledWith("/rentals/self-drive/bookings?tab=past");
  expect(mockRouter.replace).not.toHaveBeenCalled();
});
