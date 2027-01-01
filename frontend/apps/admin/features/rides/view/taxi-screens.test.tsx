import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ok } from "@/features/shared/fixtures";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { RideDetail } = await import("./ride-detail");
const { RideList } = await import("./ride-list");
const { RateCards } = await import("./rate-cards");
const { CaptainsList } = await import("./captains-list");

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

const page = (results: unknown[]) => ok({ next: null, previous: null, results });

const RIDE_CARD = {
  id: "card-1",
  service_area_id: "area-1",
  service_area_name: "Hyderabad",
  vehicle_type: "CAB",
  kind: "RIDE",
  max_parcel_weight_grams: null,
  parcel_size_label: "",
  base_fare_paise: 6000,
  included_distance_m: 2000,
  per_km_paise: 1600,
  per_minute_paise: 150,
  minimum_fare_paise: 8000,
  free_waiting_minutes: 3,
  waiting_per_minute_paise: 200,
  rental_2h_paise: null,
  rental_4h_paise: null,
  rental_8h_paise: null,
  round_trip_per_km_paise: null,
  round_trip_min_km_per_day: null,
  is_active: true,
  version: 1,
  created_at: "2026-11-20T10:00:00Z",
};

function rentalRide(extra: Record<string, unknown> = {}) {
  return {
    id: "ride-1",
    kind: "RENTAL",
    state: "IN_TRIP",
    vehicle_type: "CAB",
    pickup: { latitude: "17.44", longitude: "78.35", address: "Gachibowli" },
    drop: { latitude: null, longitude: null, address: "" },
    route_polyline: "",
    fare_paise: 84900,
    waiting_paise: 0,
    final_fare_paise: null,
    payment_method: "CASH_OR_UPI",
    payment_status: "DUE",
    created_at: "2026-11-28T00:00:00Z",
    captain_assigned_at: null,
    captain_arrived_at: null,
    started_at: null,
    completed_at: null,
    cancelled_by: "",
    cancel_reason: "",
    emergency_number: "112",
    pickup_at: "2026-11-28T00:30:00Z",
    rental_hours: 4,
    round_trip: false,
    return_at: null,
    fare_lines: [
      { code: "PACKAGE", text: "4 h package", amount_paise: 84900 },
      { code: "EXTRA_KM", text: "5 extra km", amount_paise: 6000 },
    ],
    rental: { hours: 4, included_km: 40, used_minutes: 90, used_km: 12 },
    service_area_id: "area-1",
    rider: { name: "Priya", phone_number: "+919990000003" },
    captain: { name: "Ravi", phone_number: "+919000077701" },
    vehicle: { vehicle_type: "CAB", registration_number: "TS09AB1234", make_model: "Dzire", colour: "White" },
    otp_attempts: 0,
    dispatch_round: 1,
    no_captain_found_at: null,
    parcel: null,
    ratings: {},
    transitions: [],
    offers: [],
    ...extra,
  };
}

function captain(approval: string) {
  return {
    partner_id: "partner-1",
    name: "Ravi",
    phone_number: "+919000077701",
    approval,
    vehicle: { vehicle_type: "CAB", registration_number: "TS09AB1234", make_model: "Dzire", colour: "White" },
    fee_due_paise: 900,
    on_duty: false,
    rides_completed: 0,
    rating: null,
    cancels: 0,
  };
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  for (const method of Object.values(client)) method.mockReset();
});

afterEach(() => {
  queryClient.clear();
});

describe("rental and outstation rate cards (§7.1)", () => {
  it("a rental card shows only its boxes and sends only them", async () => {
    client.GET.mockResolvedValue(ok([RIDE_CARD]));
    client.POST.mockResolvedValue(ok({ ...RIDE_CARD, id: "card-2", kind: "RENTAL" }));
    render(<RateCards />, { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "Add rate card" }));
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText(/^For/), { target: { value: "RENTAL" } });
    const vehicles = within(within(dialog).getByLabelText(/^Vehicle/)).getAllByRole("option").map((o) => o.textContent);
    expect(vehicles).toContain("Tempo Traveller");
    expect(vehicles).not.toContain("Bike");
    expect(within(dialog).queryByLabelText(/^Base fare/)).not.toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/^Area/), { target: { value: "area-1" } });
    fireEvent.change(within(dialog).getByLabelText(/^Vehicle/), { target: { value: "CAB" } });
    fireEvent.change(within(dialog).getByLabelText(/^4 h package/), { target: { value: "849" } });
    fireEvent.change(within(dialog).getByLabelText(/^Extra per km/), { target: { value: "12" } });
    fireEvent.change(within(dialog).getByLabelText(/^Extra per minute/), { target: { value: "2" } });
    fireEvent.change(within(dialog).getByLabelText(/^Free waiting/), { target: { value: "0" } });
    fireEvent.change(within(dialog).getByLabelText(/^Waiting per minute/), { target: { value: "0" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add card" }));

    await waitFor(() => expect(client.POST).toHaveBeenCalledTimes(1));
    expect(client.POST.mock.calls[0]![1].body).toEqual({
      service_area_id: "area-1",
      vehicle_type: "CAB",
      kind: "RENTAL",
      rental_4h_paise: 84900,
      per_km_paise: 1200,
      per_minute_paise: 200,
      free_waiting_minutes: 0,
      waiting_per_minute_paise: 0,
    });
  });

  it("an outstation card has the round trip boxes and no base fare", async () => {
    client.GET.mockResolvedValue(ok([RIDE_CARD]));
    render(<RateCards />, { wrapper });
    fireEvent.click(await screen.findByRole("button", { name: "Add rate card" }));
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText(/^For/), { target: { value: "OUTSTATION" } });

    expect(within(dialog).getByLabelText(/^One way per km/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Round trip minimum km a day/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/^Base fare/)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/package/)).not.toBeInTheDocument();
  });

  it("lists a rental card's packages, not a base fare of zero", async () => {
    client.GET.mockResolvedValue(
      ok([{ ...RIDE_CARD, id: "card-3", kind: "RENTAL", base_fare_paise: 0, rental_2h_paise: 49900, rental_4h_paise: 84900 }]),
    );
    render(<RateCards />, { wrapper });

    expect(await screen.findByText(/^2 h ₹499 · 4 h ₹849/)).toBeInTheDocument();
  });
});

describe("booked trips in the rides list (§7.2)", () => {
  it("the Booked filter asks for booked trips and shows the pickup time", async () => {
    client.GET.mockResolvedValue(page([]));
    render(<RideList />, { wrapper });
    await screen.findByText("No rides going right now");

    client.GET.mockResolvedValue(
      page([
        {
          id: "a",
          kind: "OUTSTATION",
          state: "BOOKED",
          vehicle_type: "SUV",
          service_area_id: "area-1",
          rider_name: "Priya",
          captain_name: null,
          fare_paise: 450000,
          final_fare_paise: null,
          payment_status: "DUE",
          created_at: "2026-11-27T10:00:00Z",
          cancelled_by: "",
          pickup_at: "2026-11-28T00:30:00Z",
        },
      ]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Booked" }));

    const table = within(await screen.findByRole("table"));
    expect(table.getByText(/^Pickup /)).toHaveTextContent("Pickup 28 Nov 2026, 6:00");
    expect(table.getAllByText("Booked")).toHaveLength(2); // the column and the state
    expect(table.getByText("Outstation")).toBeInTheDocument();
    expect(table.getByText("Not assigned")).toBeInTheDocument();
    expect(client.GET.mock.calls.at(-1)![1].params.query).toMatchObject({ booked: true, state: undefined });
  });
});

describe("a rental's detail (§7.3)", () => {
  it("shows the pickup time, package, use and the bill", async () => {
    client.GET.mockResolvedValue(ok(rentalRide()));
    render(<RideDetail rideId="ride-1" />, { wrapper });

    expect(await screen.findByText("Cab rental")).toBeInTheDocument();
    expect(screen.getByText("Pickup only")).toBeInTheDocument();
    expect(screen.getByText("4 h · 40 km")).toBeInTheDocument();
    expect(screen.getByText("1 h 30 m of 4 h · 12 of 40 km")).toBeInTheDocument();
    expect(screen.getByText("Pickup time")).toBeInTheDocument();
    expect(screen.getByText("5 extra km")).toBeInTheDocument();
    expect(screen.getByText("₹60")).toBeInTheDocument();
  });

  it("says an outstation round trip and its return", async () => {
    client.GET.mockResolvedValue(
      ok(
        rentalRide({
          kind: "OUTSTATION",
          vehicle_type: "SUV",
          drop: { latitude: "17.0", longitude: "79.0", address: "Warangal" },
          rental_hours: null,
          rental: null,
          round_trip: true,
          return_at: "2026-11-29T12:30:00Z",
          fare_lines: [],
        }),
      ),
    );
    render(<RideDetail rideId="ride-1" />, { wrapper });

    expect(await screen.findByText("SUV outstation")).toBeInTheDocument();
    expect(screen.getByText("Warangal")).toBeInTheDocument();
    expect(screen.getByText(/^Round trip, back 29 Nov 2026/)).toBeInTheDocument();
    expect(screen.queryByText("Bill")).not.toBeInTheDocument();
  });
});

describe("a captain's vehicle type (§7.4, D4)", () => {
  it("changes during the review", async () => {
    client.GET.mockResolvedValue(page([captain("UNDER_REVIEW")]));
    client.PATCH.mockResolvedValue(ok({ ...captain("UNDER_REVIEW").vehicle, vehicle_type: "SUV" }));
    render(<CaptainsList />, { wrapper });

    fireEvent.click(await screen.findByRole("button", { name: "Change type" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/^Vehicle type/), { target: { value: "SUV" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save type" }));

    await waitFor(() => expect(client.PATCH).toHaveBeenCalledTimes(1));
    const [path, init] = client.PATCH.mock.calls[0]!;
    expect(path).toBe("/api/v1/operations/rides/captains/{partner_id}/vehicle/");
    expect(init).toMatchObject({ params: { path: { partner_id: "partner-1" } }, body: { vehicle_type: "SUV" } });
  });

  it("cannot change once approved", async () => {
    client.GET.mockResolvedValue(page([captain("APPROVED")]));
    render(<CaptainsList />, { wrapper });

    expect(await screen.findByText("Ravi")).toBeInTheDocument();
    expect(screen.getByText("₹9")).toBeInTheDocument(); // the daily fee still to pay
    expect(screen.queryByRole("button", { name: "Change type" })).not.toBeInTheDocument();
  });
});
