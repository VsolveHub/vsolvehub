import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const { RentalBookings } = await import("./rental-bookings");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });
const CLEAR = "/api/v1/ops/rentals/vehicles/bookings/{booking_id}/licence-mismatch/clear";

const LICENCE = "/api/v1/ops/rentals/vehicles/bookings/{booking_id}/licence";

const details = {
  reference: "VR1A2B3C4D", registration_number: "TS 09 AB 1234", licence_added: true,
  licence_mismatch: true, ended_by: "", cancel_reason: "",
};
const row = {
  id: "b1", status: "CONFIRMED", asset: { title: "Hyundai Creta" }, customer_name: "Rahul", partner_name: "Sri Sai Rentals",
  pickup_or_delivery_mode: "PICKUP", amount_due_paise: 825000, vehicle_details: details,
  vehicle: { starts_at: "2026-01-14T04:30:00Z", ends_at: "2026-01-16T04:30:00Z", days: 2 },
};

function show(results: unknown[]) {
  client.GET.mockResolvedValue(ok({ next: null, previous: null, results }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RentalBookings />
    </QueryClientProvider>,
  );
}
beforeEach(() => vi.clearAllMocks());

it("resolves a licence mismatch only after a confirmation", async () => {
  client.POST.mockResolvedValue({ data: undefined, response: new Response(null, { status: 204 }) });
  show([row]);
  expect(await screen.findByText("Licence mismatch")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "View details" }));
  fireEvent.click(await screen.findByRole("button", { name: "Mark as resolved" }));
  expect(client.POST).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Resolve mismatch" }));
  await waitFor(() =>
    expect(client.POST).toHaveBeenCalledWith(CLEAR, { params: { path: { booking_id: "b1" } } }),
  );
});

it("opens the reported licence only when it is asked for", async () => {
  show([row]);
  fireEvent.click(await screen.findByRole("button", { name: "View details" }));
  const view = await screen.findByRole("button", { name: "View licence" });
  expect(client.GET).not.toHaveBeenCalledWith(LICENCE, expect.anything());
  client.GET.mockResolvedValue(
    ok({
      customer_name: "Rahul Kumar", licence_number: "TS0920180002481", expires_on: "2032-05-31",
      date_of_birth: "1997-03-02", licence_class: "LMV", front_url: "https://files.test/front", back_url: null,
    }),
  );
  fireEvent.click(view);
  expect(await screen.findByText("TS0920180002481")).toBeInTheDocument();
  expect(client.GET).toHaveBeenLastCalledWith(LICENCE, { params: { path: { booking_id: "b1" } } });
  expect(screen.getByAltText("Front of the licence")).toBeInTheDocument();
  expect(screen.getByText("Can’t be opened right now")).toBeInTheDocument();
});

it("offers nothing to resolve on other bookings, tools included", async () => {
  show([{ ...row, vehicle_details: { ...details, licence_mismatch: false } }, { ...row, id: "b2", vehicle: null, vehicle_details: null }]);
  const [first, second] = await screen.findAllByRole("button", { name: "View details" });
  expect(screen.queryByText("Licence mismatch")).toBeNull();
  for (const button of [first!, second!]) {
    fireEvent.click(button);
    expect(await screen.findByText("Booking details")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as resolved" })).toBeNull();
  }
});
