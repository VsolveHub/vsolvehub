import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { FinancialAlerts } from "./financial-alerts";

const client = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

it("lists alerts and requires a note before resolving", async () => {
  const alert = {
    id: "11111111-1111-4111-8111-111111111111", title: "Refund failed",
    status: "OPEN", created_at: "2026-12-17T10:00:00Z",
    payment_purpose: "A9_STAY_SUBSCRIPTION", payment_amount_paise: 23482,
    refund_amount_paise: 23482, parties: {}, context: {},
  };
  client.GET.mockResolvedValue({ data: { results: [alert], next: null, previous: null }, response: new Response() });
  client.POST.mockResolvedValue({ data: { ...alert, status: "RESOLVED" }, response: new Response() });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><FinancialAlerts /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Refund failed" }));
  const resolve = screen.getByRole("button", { name: "Mark resolved" });
  expect(resolve).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Resolution note"), { target: { value: "Confirmed with provider" } });
  fireEvent.click(resolve);
  await waitFor(() => expect(client.POST).toHaveBeenCalledWith(
    "/api/v1/operations/financial-exceptions/{alert_id}/resolve",
    { params: { path: { alert_id: alert.id } }, body: { note: "Confirmed with provider" } },
  ));
});

it("shows the order, booking and partner an alert touches, with links", async () => {
  const alert = {
    id: "22222222-2222-4222-8222-222222222222", title: "Refund after the partner was paid",
    status: "OPEN", created_at: "2026-12-17T10:00:00Z",
    payment_purpose: "BOOKING_GROUP", payment_amount_paise: 80000,
    refund_amount_paise: 80000, context: {},
    parties: {
      customers: [{ id: "c1", name: "Asha" }],
      orders: [{ id: "aaaaaaaa-1111-4111-8111-111111111111", customer_name: "Asha", status: "REFUNDING", total_paise: 80000 }],
      partners: [{ id: "p1", display_name: "Ravi Plumbing" }],
      bookings: [{ id: "bbbbbbbb-2222-4222-8222-222222222222", kind: "home_service", status: "CONFIRMED", partner_name: "Ravi Plumbing" }],
    },
  };
  client.GET.mockResolvedValue({ data: { results: [alert], next: null, previous: null }, response: new Response() });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><FinancialAlerts /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: alert.title }));
  expect(await screen.findByText(/Order aaaaaaaa/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Refund this order" })).toHaveProperty(
    "href", expect.stringContaining("/finance?order=aaaaaaaa-1111-4111-8111-111111111111"),
  );
  expect(screen.getByRole("link", { name: "Open" })).toHaveProperty(
    "href", expect.stringContaining("/operations/visits?id=bbbbbbbb-2222-4222-8222-222222222222"),
  );
  expect(screen.getAllByRole("link", { name: "Ravi Plumbing" }).length).toBeGreaterThan(0);
});
