import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ToastProvider } from "@vsolve/mobile-ui";
import { resetSearch, updateSearch } from "@vsolve/query/self-drive-api";
import type { ReactNode } from "react";

import { SelfDriveBrowseScreen } from "./browse-screen";
import { cameIntoSelfDriveFrom } from "./navigation";
import { SelfDriveEntry, SelfDriveGate } from "./self-drive-gate";
import { SelfDriveVehicleScreen } from "./vehicle-screen";

const mockClient = { GET: jest.fn(), POST: jest.fn() };
const mockPush = jest.fn();
const mockDismissTo = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => mockClient,
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: "signedOut" }),
  getCurrentPosition: jest.fn(),
  PlaceSearch: () => null,
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true, dismissTo: mockDismissTo }),
  useFocusEffect: (effect: () => void) => jest.requireActual<typeof import("react")>("react").useEffect(effect, [effect]),
}));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/features/stays/view/area-map", () => ({ AreaMap: () => null }));
jest.mock("@/features/catalog/category-artwork", () => ({ resolveImageUrl: () => null }));
jest.mock("./place-sheet", () => ({ PlaceSheet: () => null }));
jest.mock("@/features/rentals/use-saved-items", () => ({
  useSavedItems: () => ({ ids: [], isSaved: () => false, toggle: jest.fn() }),
}));

const ok = (data: unknown) => ({ data, error: undefined, response: { status: 200, ok: true, headers: { get: () => null } } });
const failed = (status: number) => ({
  data: undefined,
  error: { error: { code: "not_found", message: "Not found.", details: {}, request_id: "r", retryable: false } },
  response: { status, ok: false, headers: { get: () => null } },
});

const VEHICLE = "/api/v1/rentals/vehicles/{vehicle_id}";
const card = {
  id: "creta",
  title: "Hyundai Creta",
  kind: "CAR",
  body_type: "SUV",
  fuel: "PETROL",
  gearbox: "AUTOMATIC",
  seats: 5,
  engine_cc: null,
  cover_url: "",
  daily_rate_paise: 250_000,
  rent_paise: 250_000,
  platform_fee_paise: 12_500,
  deposit_paise: 300_000,
  km_limit_per_day: 300,
  delivery_available: true,
  area: "Madhapur",
  city: "Hyderabad",
  distance_km: null,
  rating: null,
  rating_count: 0,
};
const vehicle = {
  ...card,
  year: 2023,
  colour: "White",
  photos: [],
  features: ["AIR_CONDITIONING", "BLUETOOTH"],
  helmet_count: 0,
  helmet_sizes: "",
  description: "",
  extra_km_paise: 1_200,
  late_fee_per_hour_paise: 15_000,
  available: true,
  host: { name: "Sri Sai Rentals", member_since: "2026-01-05T10:00:00+05:30", vehicle_count: 3 },
  hours: {
    is_set: true,
    summary: "Every day",
    closed_dates: [],
    days: Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      day_name: "",
      is_open: true,
      opens_at: "08:00",
      closes_at: "19:00",
    })),
  },
  busy: [],
  blocked_days: [],
  terms: { grace_minutes: 60, free_cancel_hours: 0, late_cancel_refund_percent: 0, minimum_age: 21 },
  area_latitude: null,
  area_longitude: null,
  ratings: { average: null, count: 0, stars: [0, 0, 0, 0, 0] },
  partner_ratings: { average: null, count: 0, stars: [0, 0, 0, 0, 0] },
  reviews: [],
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

const answer = (found: object[], one: object = ok(vehicle)) =>
  mockClient.GET.mockImplementation((path: string) =>
    Promise.resolve(path === VEHICLE ? one : ok({ count: found.length, results: found })),
  );
const lastQuery = () => mockClient.GET.mock.calls.at(-1)?.[1].params.query;

beforeEach(() => {
  mockClient.GET.mockReset();
  mockDismissTo.mockClear();
  cameIntoSelfDriveFrom("rides");
  resetSearch();
});

describe("finding a vehicle", () => {
  it("shows the free vehicles with the whole price", async () => {
    answer([card]);
    await show(<SelfDriveBrowseScreen />);
    expect(await screen.findByText("1 car available")).toBeTruthy();
    expect(screen.getByText("Automatic · Petrol · 5 seats")).toBeTruthy();
    expect(screen.getByText("+ ₹125 fee · ₹3,000 refundable deposit")).toBeTruthy();
  });

  it("goes Back to the Rental tab of Rides by name, not one step through history", async () => {
    answer([card]);
    await show(<SelfDriveBrowseScreen />);
    await fireEvent.press(await screen.findByLabelText("Back"));
    expect(mockDismissTo).toHaveBeenCalledWith("/rides/start?tab=RENTAL");
  });

  it("goes Back to Rentals when the customer came in from there", async () => {
    mockClient.GET.mockImplementation((path: string) =>
      Promise.resolve(ok(path.endsWith("/access") ? { open: true } : { count: 1, results: [card] })),
    );
    await show(
      <>
        <SelfDriveEntry />
        <SelfDriveBrowseScreen />
      </>,
    );
    await fireEvent.press(await screen.findByLabelText("Self-drive. Cars, bikes and scooters by the day"));
    await fireEvent.press(screen.getByLabelText("Back"));
    expect(mockDismissTo).toHaveBeenLastCalledWith("/rentals");
  });

  it("searches again for another kind and another length", async () => {
    answer([card]);
    await show(<SelfDriveBrowseScreen />);
    await screen.findByText("1 car available");
    await fireEvent.press(screen.getByRole("radio", { name: "3 days" }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ kind: "CAR", days: 3 }));
    await fireEvent.press(screen.getByRole("tab", { name: "Bikes" }));
    await waitFor(() => expect(lastQuery()).toMatchObject({ kind: "BIKE", days: 3 }));
  });

  it("tells an empty day from filters that match nothing", async () => {
    answer([]);
    await show(<SelfDriveBrowseScreen />);
    expect(await screen.findByText("No vehicles for these dates.")).toBeTruthy();
    await act(() => updateSearch({ filters: { fuel: "DIESEL" } }));
    expect(await screen.findByText("No vehicles match these filters.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("No vehicles for these dates.")).toBeTruthy();
  });
});

describe("the vehicle page", () => {
  it("shows the rates, and asks how the vehicle will be collected", async () => {
    answer([card]);
    await show(<SelfDriveVehicleScreen vehicleId="creta" />);
    expect(await screen.findByText("₹12/km")).toBeTruthy();
    expect(screen.getByText("Exact address after payment")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Book now" }));
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining("/rentals/self-drive/handover?vehicle=creta"));
  });

  it("explains the refund when the cancellation line is pressed", async () => {
    answer([card]);
    await show(<SelfDriveVehicleScreen vehicleId="creta" />);
    await fireEvent.press(await screen.findByRole("button", { name: "Free cancellation until you get the vehicle." }));
    expect(await screen.findByText("Cancel and get all your money back.")).toBeTruthy();
    expect(screen.getByText("Only your deposit comes back, minus any charges.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Got it" }));
    await waitFor(() => expect(screen.queryByText("Cancel and get all your money back.")).toBeNull());
  });

  it("offers other dates instead of a booking when it is taken", async () => {
    answer([card], ok({ ...vehicle, available: false }));
    await show(<SelfDriveVehicleScreen vehicleId="creta" />);
    expect(await screen.findByText("Unavailable for these dates.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Book now" })).toBeNull();
    expect(screen.getByRole("button", { name: "Change dates" })).toBeTruthy();
  });

  it("says so when the vehicle was taken off sale", async () => {
    answer([card], failed(404));
    await show(<SelfDriveVehicleScreen vehicleId="creta" />);
    expect(await screen.findByText("This vehicle is no longer listed.")).toBeTruthy();
  });
});

describe("before launch", () => {
  it("shows a closed page and no way in", async () => {
    mockClient.GET.mockResolvedValue(ok({ open: false }));
    await show(
      <>
        <SelfDriveGate>
          <SelfDriveBrowseScreen />
        </SelfDriveGate>
        <SelfDriveEntry />
      </>,
    );
    expect(await screen.findByText("Self-drive rentals aren’t open yet.")).toBeTruthy();
    expect(screen.queryByText("Cars, bikes and scooters by the day")).toBeNull();
    expect(mockClient.GET).not.toHaveBeenCalledWith("/api/v1/rentals/vehicles", expect.anything());
  });
});
