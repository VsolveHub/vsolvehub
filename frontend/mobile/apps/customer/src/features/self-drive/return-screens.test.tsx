import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "@vsolve/mobile-ui";
import type { ReactNode } from "react";

import { ReturnScreen } from "./return-screen";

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
const RETURN = "/api/v1/me/rentals/vehicles/{booking_id}/return";
const REPLY = "/api/v1/me/rentals/vehicles/{booking_id}/return/charges/{charge_id}/reply";

const charge = (change: object = {}) => ({
  id: "c1", kind: "DAMAGE", amount_paise: 120000, note: "Bumper scratched", status: "WAITING",
  approved_paise: null, dispute_reason: "", dispute_note: "", decision_note: "", evidence: [], ...change,
});
const returned = (change: object = {}) => ({
  step: "RETURN", return_reported_at: null, returned_at: null, inspect_by: null, reply_by: null,
  deposit_paise: 300000, charges: [], claimed_paise: 0, deposit_used_paise: 0, refund_paise: 300000,
  balance_paise: 0, balance_paid_at: null, refund_state: "NONE", driven_km: null, km_included: 600,
  extra_km: 0, extra_km_paise: 1200, angles: ["FRONT"], items: ["PRIMARY_KEY"], before: null, after: null,
  ...change,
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
let server: object;
beforeEach(() => {
  jest.clearAllMocks();
  server = returned();
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path === MINE
          ? rental()
          : path === RETURN
            ? server
            : path.endsWith("/after")
              ? { completed: false, can_review: false, review: null, fines: [] }
              : { open: true },
      ),
    ),
  );
  client.POST.mockImplementation(() => Promise.resolve(ok(server)));
});
afterEach(() => queries.clear());
const press = (element: Parameters<typeof fireEvent.press>[0]) => fireEvent.press(element);

describe("returning a vehicle", () => {
  it("asks before saying the vehicle is back, and names what is not ticked", async () => {
    await show(<ReturnScreen id="b1" />);
    await press(await screen.findByRole("checkbox", { name: "Hand over the keys" }));
    await press(screen.getByRole("button", { name: "I’ve returned the vehicle" }));
    expect(await screen.findByText(/^Not ticked yet: take your belongings, check the fuel level/)).toBeTruthy();
    expect(screen.queryByText(/Not ticked yet:.*hand over the keys/)).toBeNull();
    expect(client.POST).not.toHaveBeenCalled();
    await press(screen.getByRole("button", { name: "Yes, it’s returned" }));
    await waitFor(() => expect(client.POST).toHaveBeenCalledWith(RETURN, { params: { path: { booking_id: "b1" } } }));
  });

  it("waits while the partner inspects", async () => {
    server = returned({ step: "INSPECTION", inspect_by: at(6) });
    await show(<ReturnScreen id="b1" />);
    expect(await screen.findByText("Vehicle returned")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "I’ve returned the vehicle" })).toBeNull();
  });

  it("accepts a charge, and disputes one only with a note", async () => {
    server = returned({ step: "REPLY", reply_by: at(20), charges: [charge()], claimed_paise: 120000 });
    await show(<ReturnScreen id="b1" />);
    await press(await screen.findByRole("button", { name: "Accept Damage" }));
    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(
        REPLY,
        expect.objectContaining({
          params: { path: { booking_id: "b1", charge_id: "c1" } },
          body: expect.objectContaining({ accept: true }),
        }),
      ),
    );
    client.POST.mockClear();
    await press(screen.getByRole("button", { name: "Dispute Damage" }));
    await press(await screen.findByRole("button", { name: "Send dispute" }));
    expect(await screen.findByText("Explain what happened.")).toBeTruthy();
    expect(client.POST).not.toHaveBeenCalled();
  });

  it("asks for the balance when charges go above the deposit", async () => {
    server = returned({
      step: "BALANCE", charges: [charge({ status: "ACCEPTED", amount_paise: 380000, approved_paise: 380000 })],
      claimed_paise: 380000, deposit_used_paise: 300000, refund_paise: 0, balance_paise: 80000,
    });
    await show(<ReturnScreen id="b1" />);
    expect(await screen.findByRole("button", { name: "Pay ₹800" })).toBeTruthy();
  });

  it("shows the refund once it is settled", async () => {
    server = returned({ step: "SETTLED", refund_state: "STARTED" });
    await show(<ReturnScreen id="b1" />);
    expect(await screen.findByText("Refund summary")).toBeTruthy();
    expect(screen.getAllByText("₹3,000").length).toBeGreaterThan(0);
  });
});
