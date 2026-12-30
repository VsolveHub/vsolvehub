import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@vsolve/ui";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { DisputeDetail, DisputesTab } from "./disputes";
import { RouteDetail } from "./routes";
import { SharedTripDetail } from "./trip-detail";

const BASE = "/api/v1/operations/shared-trips";

const api = vi.hoisted(() => {
  const sent: { method: string; path: string; init: { body?: unknown; params?: unknown } | undefined }[] = [];
  const answers: Record<string, unknown> = {};
  const ok = (data: unknown) => Promise.resolve({ data, response: new Response(null, { status: 200 }) });
  const send = (method: string) => (path: string, init?: { body?: unknown; params?: unknown }) => {
    sent.push({ method, path, init });
    return ok(answers[path] ?? {});
  };
  return { sent, answers, client: { GET: (path: string) => ok(answers[path]), POST: send("POST"), PUT: send("PUT") } };
});

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => api.client }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }) }));

const show = (node: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>{node}</ToastProvider>
    </QueryClientProvider>,
  );

const person = (name: string) => ({ name, phone_number: "+919000000001" });
const passenger = {
  id: "b1", code: "SB1", person: person("Meena Rao"), from_town: "Hyderabad", to_town: "Suryapet",
  status: "BOOKED", seats: 2, boarded_seats: null, children: 0, refunded: false, pin_locked: true,
  fare_paise: 60_000, platform_fee_paise: 4_900, traveller_phone: "",
};
const trip = {
  id: "r1", code: "SR1", status: "AT_STOP", from_town: "Hyderabad", to_town: "Vijayawada",
  departs_at: "2027-01-14T01:00:00Z", women_only: false, open_sos: [], stops: [], sections: [], seats_offered: 3,
  driver: person("Arjun Mehta"), car_name: "Honda City", car_colour: "White", car_registration: "TS09EF1000",
  car_photo_url: null, instant: true, pets: false, smoking: false, large_bags: true, driver_earns_paise: 60_000,
  meeting_note: "", cancelled_by: "", cancel_reason: "", refund_if_cancelled_paise: 64_900, passengers: [passenger],
  history: [{ at: "2027-01-14T00:30:00Z", event: "Set off", about: "", by: "Arjun Mehta", side: "DRIVER" }],
};

beforeEach(() => {
  api.sent.length = 0;
  for (const path of Object.keys(api.answers)) delete api.answers[path];
});

it("cancels a trip only with a reason, and names who is refunded", async () => {
  api.answers[`${BASE}/rides/{ride_id}/`] = trip;
  show(<SharedTripDetail rideId="r1" />);

  fireEvent.click(await screen.findByRole("button", { name: "Force cancel" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Meena Rao")).toBeInTheDocument();
  expect(within(dialog).getByText(/Call the driver before you cancel/)).toBeInTheDocument();
  const confirm = within(dialog).getByRole("button", { name: "Cancel trip" });
  expect(confirm).toBeDisabled();

  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "The car broke down" } });
  fireEvent.click(confirm);

  await waitFor(() => expect(api.sent).toHaveLength(1));
  expect(api.sent[0]).toMatchObject({
    path: `${BASE}/rides/{ride_id}/cancel/`,
    init: { params: { path: { ride_id: "r1" } }, body: { reason: "The car broke down" } },
  });
});

it("unlocks a passenger's PIN", async () => {
  api.answers[`${BASE}/rides/{ride_id}/`] = trip;
  show(<SharedTripDetail rideId="r1" />);

  fireEvent.click(await screen.findByRole("button", { name: "Unlock PIN" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Unlock PIN" }));

  await waitFor(() => expect(api.sent).toHaveLength(1));
  expect(api.sent[0]!.init).toMatchObject({ params: { path: { booking_id: "b1" } } });
});

it("a finished trip can't be cancelled", async () => {
  api.answers[`${BASE}/rides/{ride_id}/`] = { ...trip, status: "COMPLETED" };
  show(<SharedTripDetail rideId="r1" />);

  expect(await screen.findByText("Passengers and payments")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Force cancel" })).toBeNull();
});

it("shows the records beside a dispute, and keeps the charge with a reason", async () => {
  api.answers[`${BASE}/disputes/{dispute_id}/`] = {
    id: "d1", kind: "NO_SHOW", status: "OPEN", code: "SD1", created_at: "2027-01-14T05:00:00Z",
    details: "I was at the stop.", passenger: person("Meena Rao"), driver: person("Arjun Mehta"),
    booking_code: "SB1", booking_status: "NO_SHOW", ride_id: "r1", ride_code: "SR1", refund_paise: 64_900,
    fare_paise: 60_000, platform_fee_paise: 4_900, held_paise: 60_000, decided_at: null, decision_note: "",
    decided_by_name: null,
    facts: {
      arrived_at: "2027-01-14T00:50:00Z", arrived_distance_m: 40, waited_minutes: 3, wait_needed_minutes: 5,
      boarded_seats: null, seats: 2, wrong_pins: 0, messages_from_passenger: 1, messages_from_driver: 0,
      paid_paise: 64_900, pickup_town: "Hyderabad", planned_at: "2027-01-14T01:00:00Z",
    },
  };
  show(<DisputeDetail disputeId="d1" />);

  expect(await screen.findByText("3 minutes, 5 needed")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Keep the charge" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "The records are clear" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Keep the charge" }));

  await waitFor(() => expect(api.sent).toHaveLength(1));
  expect(api.sent[0]!.init!.body).toEqual({ refund: false, note: "The records are clear" });
});

it("only a refund that failed can be sent again", async () => {
  const refund = {
    id: "f1", passenger_name: "Meena Rao", ride_id: "r1", ride_code: "SR1", reference: "RF1", state: "FAILED",
    reason_code: "shared_ride_cancelled", created_at: "2027-01-14T05:00:00Z", amount_paise: 64_900, can_retry: true,
  };
  api.answers[`${BASE}/disputes/`] = { next: null, results: [] };
  api.answers[`${BASE}/refunds/`] = { next: null, results: [refund, { ...refund, id: "f2", state: "SENT", can_retry: false }] };
  show(<DisputesTab />);

  expect(await screen.findByText("No open disputes")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Refunds" }));
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Send again" }));

  await waitFor(() => expect(api.sent).toHaveLength(1));
  expect(api.sent[0]!.init).toMatchObject({ params: { path: { refund_id: "f1" } } });
});

it("adds a stop in its place along the route, and refuses one past the end", async () => {
  const stop = (town: string, km: number) => ({
    town, meeting_point: `${town} bus stand`, latitude: 17.3, longitude: 78.5, km_from_start: km,
    suggested_paise: km * 153, maximum_paise: km * 180,
  });
  api.answers[`${BASE}/routes/`] = [
    { id: "t1", road_name: "NH 65", is_active: true, stops: [stop("Hyderabad", 0), stop("Vijayawada", 275)] },
  ];
  show(<RouteDetail routeId="t1" />);

  fireEvent.click(await screen.findByRole("button", { name: "Add a stop" }));
  const dialog = await screen.findByRole("dialog");
  const type = (label: RegExp, value: string) =>
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
  type(/Town/, "Suryapet");
  type(/Meeting point/, "Hi-Tech bus stand");
  type(/Location/, "17.1405, 79.6236");
  type(/Distance from Hyderabad/, "300");
  fireEvent.click(within(dialog).getByRole("button", { name: "Add stop" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("from 1 to 274 km");
  expect(api.sent).toHaveLength(0);

  type(/Distance from Hyderabad/, "135");
  fireEvent.click(within(dialog).getByRole("button", { name: "Add stop" }));
  await waitFor(() => expect(api.sent).toHaveLength(1));
  const body = api.sent[0]!.init!.body as { stops: { town: string; latitude: string }[] };
  expect(body.stops.map(({ town }) => town)).toEqual(["Hyderabad", "Suryapet", "Vijayawada"]);
  expect(body.stops[1]!.latitude).toBe("17.140500");
});
