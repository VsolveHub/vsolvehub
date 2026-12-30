import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { RoadCases } = await import("./road-cases");

const BASE = "/api/v1/ops/rentals/vehicles/cases/{incident_id}";
const row = {
  id: "c1", number: "RH1A2B3C4D", kind: "ACCIDENT", status: "OPEN", description: "Hit from behind",
  report_number: "", place: "Gachibowli", latitude: null, longitude: null, partner_helping_at: null,
  created_at: "2026-01-14T08:00:00Z", photos: [], booking_id: "b1", reference: "VR1A2B3C4D",
  vehicle_title: "Honda City", registration_number: "TS 09 EF 3401", customer_name: "Vikram",
  customer_phone: "+919000000009", partner_name: "Sri Sai Rentals", partner_phone: "+919000000001",
  owner_id: null, owner_name: "", resolution: "", closing_note: "", resolved_at: null, entries: [],
};

function show(change: object = {}) {
  client.GET.mockResolvedValue({ data: [{ ...row, ...change }], response: new Response(null, { status: 200 }) });
  client.POST.mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RoadCases />
    </QueryClientProvider>,
  );
}
beforeEach(() => vi.clearAllMocks());

it("takes a new case before it can be resolved", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Take case" }));
  expect(screen.queryByRole("button", { name: "Resolve case" })).toBeNull();
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(`${BASE}/take`, { params: { path: { incident_id: "c1" } } }),
  );
});

it("resolves only with a reason", async () => {
  show({ status: "TAKEN", owner_id: "u1", owner_name: "Asha" });
  const resolve = await screen.findByRole("button", { name: "Resolve case" });
  expect(resolve).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Towed to a garage" }));
  fireEvent.click(resolve);
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(`${BASE}/resolve`, {
      params: { path: { incident_id: "c1" } },
      body: { resolution: "TOWED", note: "" },
    }),
  );
});
