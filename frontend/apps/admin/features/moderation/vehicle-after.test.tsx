import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { VehicleFines } = await import("./vehicle-fines");
const { VehicleReviews } = await import("./vehicle-reviews");

const DECIDE = "/api/v1/ops/rentals/vehicles/fines/{fine_id}/decision";
const VISIBILITY = "/api/v1/ops/rentals/vehicles/reviews/{review_id}/visibility";
const fine = {
  booking_id: "b1", reference: "VR1A2B3C4D", vehicle_title: "Hyundai Creta", registration_number: "TS 09 AB 1234",
  customer_name: "Rahul", partner_name: "Sri Sai Rentals", handed_over_at: null, returned_at: null,
  fine: {
    id: "f1", kind: "TRAFFIC", occurred_at: "2026-01-15T08:50:00Z", place: "Madhapur", amount_paise: 50000,
    status: "DISPUTED", due_paise: 0, approved_paise: null, dispute_note: "Not me", decision_note: "", photos: [],
  },
};
const review = {
  id: "r1", name: "Ananya R.", score: 1, comment: "Rude words", reply: "", created_at: "2026-01-20T08:00:00Z",
  vehicle_title: "Hyundai Creta", partner_name: "Sri Sai Rentals", hidden: false, hidden_reason: "",
};

function show(page: React.ReactNode, data: unknown) {
  client.GET.mockResolvedValue({ data, response: new Response(null, { status: 200 }) });
  client.POST.mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {page}
    </QueryClientProvider>,
  );
}
beforeEach(() => vi.clearAllMocks());

it("dismisses a disputed fine", async () => {
  show(<VehicleFines />, [fine]);
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss charge" }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(DECIDE, {
      params: { path: { fine_id: "f1" } },
      body: { approved_paise: 0, note: "" },
    }),
  );
});

it("hides a review only with a reason", async () => {
  show(<VehicleReviews />, [review]);
  fireEvent.click(await screen.findByRole("button", { name: "Hide review" }));
  expect(await screen.findByText("Say why it is hidden.")).toBeInTheDocument();
  expect(client.POST).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText(/Why hide it/), { target: { value: "Abusive" } });
  fireEvent.click(screen.getByRole("button", { name: "Hide review" }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(VISIBILITY, {
      params: { path: { review_id: "r1" } },
      body: { hidden: true, reason: "Abusive" },
    }),
  );
});
