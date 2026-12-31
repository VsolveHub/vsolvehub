import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/mobile-ui";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { VehicleCalendar } from "./vehicle-calendar";
import { VehicleFleet } from "./vehicle-fleet";
import { VehiclePage } from "./vehicle-page";

const mockClient = { GET: jest.fn(), POST: jest.fn(), PATCH: jest.fn(), PUT: jest.fn(), DELETE: jest.fn() };
jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("@vsolve/mobile-core"),
  getApiClient: () => mockClient,
}));
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true };
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
}));

const ok = (data: unknown) => ({ data, response: { status: 200, ok: true } });
const VEHICLES = "/api/v1/partner/rentals/vehicles";
const ONE = "/api/v1/partner/rentals/vehicles/{vehicle_id}";
const CALENDAR = "/api/v1/partner/rentals/vehicles/{vehicle_id}/calendar";
const ACTION = "/api/v1/partner/rentals/vehicles/{vehicle_id}/action";

const paper = (kind: string, state = "CHECKING", expires_on: string | null = "2099-05-31") => ({
  kind,
  state,
  expires_on,
  paper_id: state === "MISSING" ? null : `paper-${kind}`,
  reason: "",
});

const creta = {
  id: "creta",
  title: "Hyundai Creta",
  kind: "CAR",
  state: "DRAFT",
  make: "Hyundai",
  model: "Creta",
  year: 2025,
  registration_number: "TS 09 AB 1234",
  colour: "White",
  fuel: "PETROL",
  gearbox: "AUTOMATIC",
  body_type: "SUV",
  seats: 5,
  engine_cc: null,
  features: [],
  helmet_count: 0,
  helmet_sizes: "",
  photos: ["FRONT", "REAR", "LEFT", "RIGHT"].map((angle) => ({
    url: `https://img.test/${angle}.jpg`,
    angle,
  })),
  papers: [paper("REGISTRATION"), paper("INSURANCE"), paper("POLLUTION"), paper("PERMIT")],
  daily_rate_paise: 250000,
  deposit_paise: 300000,
  km_limit_per_day: 300,
  extra_km_paise: 1200,
  late_fee_per_hour_paise: 15000,
  pickup_address_line: "12, Main Road",
  pickup_area: "Madhapur",
  pickup_city: "Hyderabad",
  pickup_pincode: "500081",
  pickup_latitude: "17.448294",
  pickup_longitude: "78.391487",
  delivery_available: false,
  go_live_when_approved: true,
  has_open_booking: false,
  reason: "",
  todo: [],
};

let vehicle: typeof creta;

async function show(screenToShow: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <QueryClientProvider client={queryClient}>
        <ToastProvider>{screenToShow}</ToastProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  vehicle = creta;
  mockClient.GET.mockImplementation((path: string) =>
    Promise.resolve(ok(path === ONE ? vehicle : path === VEHICLES ? [vehicle] : { open: true })),
  );
});

describe("the vehicle list", () => {
  it("pauses a live vehicle from its card", async () => {
    vehicle = { ...creta, state: "LIVE" };
    mockClient.POST.mockResolvedValue(ok({ ...vehicle, state: "PAUSED" }));
    await show(<VehicleFleet />);
    fireEvent.press(await screen.findByRole("switch"));
    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith(ACTION, {
        params: { path: { vehicle_id: "creta" } },
        body: { action: "pause" },
      }),
    );
  });

  it("shows no Live switch before approval", async () => {
    await show(<VehicleFleet />);
    expect(await screen.findByText("Hyundai Creta")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
  });
});

describe("adding a vehicle", () => {
  it("stays on the papers step while one is missing", async () => {
    vehicle = { ...creta, papers: [paper("REGISTRATION"), paper("INSURANCE", "MISSING", null)] };
    await show(<VehiclePage vehicleId="creta" page="papers" />);
    fireEvent.press(await screen.findByText("Continue"));
    expect(await screen.findByText("Upload this paper.")).toBeTruthy();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it("saves the price in paise and goes on to the preview", async () => {
    mockClient.PATCH.mockResolvedValue(ok(vehicle));
    await show(<VehiclePage vehicleId="creta" page="price" />);
    fireEvent.changeText(await screen.findByDisplayValue("2500"), "2,750");
    fireEvent.press(await screen.findByText("Preview listing"));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/rentals/vehicles/creta/preview"));
    expect(mockClient.PATCH).toHaveBeenCalledWith(
      ONE,
      expect.objectContaining({ body: expect.objectContaining({ daily_rate_paise: 275000 }) }),
    );
  });

  it("sends the listing for approval from the preview", async () => {
    mockClient.POST.mockResolvedValue(ok({ ...vehicle, state: "IN_REVIEW" }));
    await show(<VehiclePage vehicleId="creta" page="preview" />);
    fireEvent.press(await screen.findByText("Submit for approval"));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/rentals/vehicles/creta/status"));
  });
});

describe("a listing that needs changes", () => {
  it("shows what Operations wrote and waits until it is fixed", async () => {
    vehicle = {
      ...creta,
      state: "CHANGES_NEEDED",
      reason: "The rear photo is blurred.",
      todo: ["PHOTOS"] as never[],
    };
    await show(<VehiclePage vehicleId="creta" page="status" />);
    expect(await screen.findByText("The rear photo is blurred.")).toBeTruthy();
    fireEvent.press(screen.getByText("Send for approval again"));
    expect(mockClient.POST).not.toHaveBeenCalled();
  });
});

describe("deleting", () => {
  it("is not offered while the vehicle is booked", async () => {
    vehicle = { ...creta, state: "LIVE", has_open_booking: true };
    await show(<VehiclePage vehicleId="creta" page="edit" />);
    fireEvent.press(await screen.findByText("Delete vehicle"));
    expect(screen.queryByText("Delete this vehicle?")).toBeNull();
  });
});

describe("the vehicle calendar", () => {
  const calendar = {
    first_day: "2027-01-10",
    last_day: "2027-07-09",
    booked_days: ["2027-01-14"],
    blocks: [{ day: "2027-01-22", reason: "SERVICING" }],
  };
  const change = (body: object) => [
    CALENDAR,
    { params: { path: { vehicle_id: "creta" } }, body },
  ];

  it("blocks the chosen free days", async () => {
    mockClient.POST.mockResolvedValue(ok(calendar));
    mockClient.GET.mockImplementation((path: string) =>
      Promise.resolve(ok(path === CALENDAR ? calendar : [vehicle])),
    );
    await show(<VehicleCalendar />);
    fireEvent.press(await screen.findByRole("button", { name: "17 Jan, Free" }));
    fireEvent.press(await screen.findByRole("button", { name: "Block dates" }));
    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith(
        ...change({ action: "block", days: ["2027-01-17"], reason: "SERVICING" }),
      ),
    );
  });

  it("frees a blocked day and never sends a booked one", async () => {
    mockClient.POST.mockResolvedValue(ok({ ...calendar, blocks: [] }));
    mockClient.GET.mockImplementation((path: string) =>
      Promise.resolve(ok(path === CALENDAR ? calendar : [vehicle])),
    );
    await show(<VehicleCalendar />);
    fireEvent.press(await screen.findByRole("button", { name: "14 Jan, Booked" }));
    expect(await screen.findByText("Booked dates can\u2019t be blocked.")).toBeTruthy();
    expect(mockClient.POST).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole("button", { name: "22 Jan, Blocked" }));
    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith(
        ...change({ action: "free", days: ["2027-01-22"], reason: "SERVICING" }),
      ),
    );
  });
});
