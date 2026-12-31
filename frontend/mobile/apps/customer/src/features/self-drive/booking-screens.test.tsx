import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "@vsolve/mobile-ui";
import { rentalFor } from "@vsolve/query/driving-licence";
import type { ReactNode } from "react";

import { CheckoutScreen } from "./checkout-screen";
import { RentalScreen } from "./rental-screen";
import { RentalsScreen } from "./rentals-screen";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), canGoBack: () => true };
const mockOpenPayment = jest.fn();
const client = mockClient;
const router = mockRouter;
const openPayment = mockOpenPayment;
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
jest.mock("@/features/payment/view/pay-box", () => ({
  CouponSheet: () => null,
  RetryLine: () => null,
  unlockDate: () => "",
}));
jest.mock("./open-payment", () => ({ useOpenPayment: () => mockOpenPayment }));

const ok = (data: unknown) => ({ data, error: undefined, response: { status: 200, ok: true, headers: { get: () => null } } });
const refused = (code: string, message: string) => ({
  data: undefined,
  error: { error: { code, message, details: {}, request_id: "r", retryable: false } },
  response: { status: 409, ok: false, headers: { get: () => null } },
});

const MINE = "/api/v1/me/rentals/vehicles/{booking_id}";
const LIST = "/api/v1/me/rentals/vehicles";
const VEHICLE = "/api/v1/rentals/vehicles/{vehicle_id}";
const BOOK = "/api/v1/rentals/vehicles/{vehicle_id}/book";
const ANSWER = "/api/v1/me/rentals/vehicles/{booking_id}/delivery";
const CANCEL = "/api/v1/me/rentals/vehicles/{booking_id}/cancel";
const LICENCE = "/api/v1/rentals/vehicles/licence";
const PREVIEW = "/api/v1/customer/payment-preview/";

const wanted = rentalFor("creta", { day: "2099-01-14", time: "10:00", days: 2 });
const booked = {
  id: "creta",
  title: "Hyundai Creta",
  kind: "CAR",
  fuel: "PETROL",
  gearbox: "AUTOMATIC",
  seats: 5,
  engine_cc: null,
  cover_url: "",
};
const vehicle = {
  ...booked,
  photos: [],
  area: "Madhapur",
  city: "Hyderabad",
  distance_km: 2.4,
  area_latitude: null,
  area_longitude: null,
  available: true,
  delivery_available: true,
  daily_rate_paise: 250000,
  rent_paise: 500000,
  platform_fee_percent: 5,
  platform_fee_paise: 25000,
  deposit_paise: 300000,
  days: [],
  opening: [],
  closed_dates: [],
  terms: { free_cancel_hours: 24, late_cancel_refund_percent: 100, sections: [] },
};
const rental = (change: object = {}) => ({
  id: "b1",
  reference: "VR1A2B3C4D",
  status: "PENDING_PAYMENT",
  mode: "PICKUP",
  starts_at: "2099-01-14T04:30:00Z",
  ends_at: "2099-01-16T04:30:00Z",
  days: 2,
  vehicle: booked,
  daily_rate_paise: 250000,
  rent_paise: 500000,
  platform_fee_percent: 5,
  platform_fee_paise: 25000,
  deposit_paise: 300000,
  delivery_paise: 0,
  total_paise: 825000,
  delivery_address: null,
  delivery: null,
  paid_at: null,
  can_cancel: true,
  ended: null,
  refund: null,
  created_at: "2099-01-01T00:00:00Z",
  payment_attempt_id: "attempt-1",
  pay_by: "2099-01-01T00:05:00Z",
  to_pay_paise: 825000,
  paid_paise: 0,
  partner_name: "Sri Sai Rentals",
  partner_phone: null,
  area: "Madhapur",
  city: "Hyderabad",
  collection: null,
  ...change,
});
const quote = {
  id: "t1", status: "QUOTED", trip: "ROUND_TRIP", customer_note: "", reject_note: "", decline_reason: "",
  quote_paise: 40000, quote_note: "", quote_count: 1, max_quotes: 3, respond_by: "2099-01-13T12:30:00Z",
};
const priced = rental({
  status: "AWAITING_TRANSPORT_QUOTE",
  mode: "DELIVERY",
  payment_attempt_id: null,
  pay_by: null,
  delivery_paise: 40000,
  total_paise: 865000,
  delivery_address: { line: "Plot 18", area: "Jubilee Hills", city: "Hyderabad", pincode: "500033", contact_phone: "9876543210" },
  delivery: quote,
});
const preview = {
  price_paise: 500000, taxes_and_fee_paise: 25000, deposit_paise: 300000, to_pay_paise: 825000,
  payment_attempt_id: null, coupon: null, coins: { applied_coins: 0 }, wallet: { applied_paise: 0 },
};

let queries: QueryClient;
async function show(page: ReactNode) {
  queries = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={queries}>
      <ToastProvider>{page}</ToastProvider>
    </QueryClientProvider>,
  );
}
afterEach(() => queries.clear());
const press = (element: Parameters<typeof fireEvent.press>[0]) => fireEvent.press(element);

/** What the server holds. A test changes it before the page opens. */
let server: { rental: object; licence: string; vehicle: object; mine: object[] };

beforeEach(() => {
  jest.clearAllMocks();
  server = { rental: rental(), licence: "ADDED", vehicle, mine: [] };
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path === MINE
          ? server.rental
          : path === LIST
            ? { next: null, previous: null, results: server.mine }
            : path === VEHICLE
              ? server.vehicle
              : path === LICENCE
                ? { state: server.licence }
                : { open: true },
      ),
    ),
  );
  client.POST.mockImplementation((path: string) =>
    Promise.resolve(ok(path === PREVIEW ? preview : server.rental)),
  );
});
const posted = (path: string) => client.POST.mock.calls.filter(([called]: unknown[]) => called === path);

describe("review and pay", () => {
  it("books once, only after the terms are accepted, and opens the payment", async () => {
    openPayment.mockResolvedValue("paid");
    await show(<CheckoutScreen rental={wanted} answering={null} />);
    const pay = await screen.findByRole("button", { name: "Pay ₹8,250" });
    await press(pay);
    expect(await screen.findByText("Accept the rental terms to continue.")).toBeTruthy();
    expect(posted(BOOK)).toHaveLength(0);
    await press(screen.getByRole("checkbox", { name: "I agree to the rental terms" }));
    await press(pay);
    // The booking steps close behind it: Back from the booking goes to the vehicle list.
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/rentals/self-drive/bookings/b1?pay=paid"));
    expect(router.dismissTo).toHaveBeenCalledWith("/rentals/self-drive");
    expect(router.replace).not.toHaveBeenCalled();
    expect(posted(BOOK)).toHaveLength(1);
    expect(posted(BOOK)[0][1].body).toMatchObject({
      starts_at: wanted.startsAt,
      days: 2,
      mode: "PICKUP",
      terms_accepted: true,
      expected_to_pay_paise: 825000,
    });
    expect(openPayment).toHaveBeenCalledWith("attempt-1");
  });

  it("shows the price, then the coupon and V Coins, and takes the coins off when asked", async () => {
    const coins = { allowed: true, usable_coins: 500, saving_paise: 5000, applied_coins: 0, discount_paise: 0 };
    client.POST.mockImplementation((path: string, sent: { body: { use_coins?: boolean } }) =>
      Promise.resolve(
        ok(
          path !== PREVIEW
            ? server.rental
            : sent.body.use_coins
              ? { ...preview, coins: { ...coins, applied_coins: 500, discount_paise: 5000 }, to_pay_paise: 820000 }
              : { ...preview, coins },
        ),
      ),
    );
    await show(<CheckoutScreen rental={wanted} answering={null} />);
    expect(await screen.findByText("Total to pay")).toBeTruthy();
    expect(screen.getByText("Refundable deposit")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apply coupon" })).toBeTruthy();
    await press(screen.getByRole("switch", { name: "Use 500 V Coins · ₹50" }));
    expect(await screen.findByText("V Coins")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Pay ₹8,200" })).toBeTruthy();
  });

  it("says 0 V Coins, with nothing to switch on, when the customer has none", async () => {
    const coins = {
      allowed: true, usable_coins: 0, saving_paise: 0, applied_coins: 0, discount_paise: 0,
      spendable_coins: 0, pending_coins: 0, next_unlock_coins: 0, next_unlock_at: null,
    };
    client.POST.mockImplementation((path: string) =>
      Promise.resolve(ok(path === PREVIEW ? { ...preview, coins } : server.rental)),
    );
    await show(<CheckoutScreen rental={wanted} answering={null} />);
    expect(await screen.findByText("0 V Coins")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("asks for a licence instead of a payment without one", async () => {
    server.licence = "MISSING";
    await show(<CheckoutScreen rental={wanted} answering={null} />);
    expect(await screen.findByRole("button", { name: "Add your driving licence" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pay ₹8,250" })).toBeNull();
  });

  it("offers another vehicle when somebody else was first", async () => {
    await show(<CheckoutScreen rental={wanted} answering={null} />);
    const pay = await screen.findByRole("button", { name: "Pay ₹8,250" });
    client.POST.mockImplementation((path: string) =>
      Promise.resolve(path === PREVIEW ? ok(preview) : refused("vehicle_unavailable", "It was just booked.")),
    );
    await press(screen.getByRole("checkbox", { name: "I agree to the rental terms" }));
    await press(pay);
    expect(await screen.findByText("It was just booked.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Find another vehicle" })).toBeTruthy();
    expect(openPayment).not.toHaveBeenCalled();
  });

  it("goes back to a booking of these times that is still waiting for its payment", async () => {
    server.vehicle = { ...vehicle, available: false };
    server.mine = [rental()];
    await show(<CheckoutScreen rental={wanted} answering={null} />);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/rentals/self-drive/bookings/b1"));
    expect(router.dismissTo).toHaveBeenCalledWith("/rentals/self-drive");
    expect(posted(BOOK)).toHaveLength(0);
  });

  it("goes back to the booking when its delivery price was already answered", async () => {
    await show(<CheckoutScreen rental={null} answering={{ booking: "b1", answer: "accept" }} />);
    await waitFor(() => expect(router.dismissTo).toHaveBeenCalledWith("/rentals/self-drive/bookings/b1"));
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("one rental", () => {
  it("does not offer to pay again while the payment is being confirmed", async () => {
    await show(<RentalScreen id="b1" landed="paid" />);
    expect(await screen.findByText("We’re confirming your payment")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pay ₹8,250" })).toBeNull();
  });

  it("offers Book again when the payment time ended", async () => {
    server.rental = rental({ status: "CANCELLED", can_cancel: false, ended: { by: "PAYMENT_TIME", reason: "" } });
    await show(<RentalScreen id="b1" landed={null} />);
    expect(await screen.findByText("Payment time ended")).toBeTruthy();
    await press(screen.getByRole("button", { name: "Book again" }));
    expect(router.push).toHaveBeenCalledWith("/rentals/self-drive/creta");
  });

  it("rejects a delivery price without paying", async () => {
    server.rental = priced;
    await show(<RentalScreen id="b1" landed={null} />);
    await press(await screen.findByRole("button", { name: "Reject" }));
    await waitFor(() => expect(posted(ANSWER)).toHaveLength(1));
    expect(posted(ANSWER)[0][1].body).toMatchObject({ action: "reject" });
    expect(openPayment).not.toHaveBeenCalled();
  });

  it("cancels a delivery request that still waits for its price, with the reason", async () => {
    // Regression: Cancel was missing in the app in this state.
    server.rental = { ...priced, delivery: { ...quote, status: "REQUESTED", quote_count: 0, quote_paise: null } };
    await show(<RentalScreen id="b1" landed={null} />);
    await press(await screen.findByRole("button", { name: "Cancel request" }));
    expect(await screen.findByText("Why are you cancelling?")).toBeTruthy();
    const buttons = screen.getAllByRole("button", { name: "Cancel request" });
    await press(buttons[buttons.length - 1]!);
    await waitFor(() => expect(posted(CANCEL)).toHaveLength(1));
    expect(posted(CANCEL)[0][1].body).toEqual({ reason: "Plans changed" });
  });
});

describe("my rentals", () => {
  it("opens a rental from its card", async () => {
    server.mine = [rental({ pay_by: null })];
    await show(<RentalsScreen initialTab="upcoming" />);
    expect(await screen.findByText("Payment pending")).toBeTruthy();
    expect(screen.getByText("Pay ₹8,250")).toBeTruthy();
    await press(screen.getByText("Pay now"));
    expect(router.push).toHaveBeenCalledWith("/rentals/self-drive/bookings/b1");
  });

  it("says when there are none", async () => {
    await show(<RentalsScreen initialTab="upcoming" />);
    expect(await screen.findByText("No upcoming rentals.")).toBeTruthy();
  });
});
