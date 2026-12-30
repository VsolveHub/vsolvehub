import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { VehicleCharges } = await import("./vehicle-charges");

const DECIDE = "/api/v1/ops/rentals/vehicles/charges/{charge_id}/decision";
const row = {
  booking_id: "b1", reference: "VR1A2B3C4D", vehicle_title: "Hyundai Creta", registration_number: "TS 09 AB 1234",
  customer_name: "Rahul", partner_name: "Sri Sai Rentals", deposit_paise: 300000, before: null, after: null,
  charge: {
    id: "c1", kind: "DAMAGE", amount_paise: 120000, note: "Bumper", status: "DISPUTED", approved_paise: null,
    dispute_reason: "TOO_HIGH", dispute_note: "", decision_note: "", evidence: [],
  },
};

function show() {
  client.GET.mockResolvedValue({ data: [row], response: new Response(null, { status: 200 }) });
  client.POST.mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <VehicleCharges />
    </QueryClientProvider>,
  );
}
beforeEach(() => vi.clearAllMocks());

it("never approves more than was asked", async () => {
  show();
  const amount = await screen.findByLabelText(/Amount to approve/);
  fireEvent.change(amount, { target: { value: "1500" } });
  fireEvent.click(screen.getByRole("button", { name: "Approve amount" }));
  expect(await screen.findByText(/Enter up to/)).toBeInTheDocument();
  expect(client.POST).not.toHaveBeenCalled();
});

it("approves part of a claim", async () => {
  show();
  fireEvent.change(await screen.findByLabelText(/Amount to approve/), { target: { value: "600" } });
  fireEvent.click(screen.getByRole("button", { name: "Approve amount" }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(DECIDE, {
      params: { path: { charge_id: "c1" } },
      body: { approved_paise: 60000, note: "" },
    }),
  );
});

it("dismisses a claim with nothing approved", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss charge" }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(DECIDE, {
      params: { path: { charge_id: "c1" } },
      body: { approved_paise: 0, note: "" },
    }),
  );
});
