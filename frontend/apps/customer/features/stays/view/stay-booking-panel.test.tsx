import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StayBookingPanel } from "./stay-booking-panel";

const mocks = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn(), handoff: vi.fn() }));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => mocks }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/features/session/queries", () => ({ useCustomerSession: () => ({ isAnonymous: false }) }));
vi.mock("@/features/payment/standalone-handoff", () => ({ completeOrOpenCheckout: mocks.handoff }));

function ok(data: unknown) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

const space = {
  id: "space-1", room: "room-1", room_number: "101", room_type: "Double sharing",
  floor: "1st floor", label: "Bed 1", kind: "BED", rates: { MONTH: 900000 },
  capacity: 1, is_active: true,
};
const quote = {
  starts_at: "2027-01-15T14:00:00Z", ends_at: "2027-02-15T14:00:00Z",
  period: "MONTH", length: 1, rent_paise: 900000, deposit_paise: 200000,
  due_now_paise: 425000, balance_paise: 675000, approval: "INSTANT",
  payment_enabled: true, payment_mode: "SANDBOX",
};
const booking = {
  id: "booking-1", property_title: "Demo PG", status: "PAYMENT_PENDING",
  payment_attempt: "attempt-1", due_now_paise: 425000,
};
let client: QueryClient;

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  mocks.GET.mockImplementation((path: string) => Promise.resolve(ok(path.includes("/spaces") ? [space] : booking)));
  mocks.POST.mockImplementation((path: string) => Promise.resolve(ok(path.endsWith("booking-quote") ? quote : booking)));
  mocks.handoff.mockResolvedValue({ mode: "checkout" });
});

afterEach(() => client.clear());

async function reviewBooking() {
  render(<QueryClientProvider client={client}><StayBookingPanel propertyId="property-1" /></QueryClientProvider>);
  await screen.findByRole("option", { name: /101.*Bed 1/ });
  fireEvent.change(screen.getByRole("combobox", { name: /Room \/ unit \/ bed/ }), { target: { value: "space-1" } });
  fireEvent.change(screen.getByLabelText(/Check-in \/ move-in date & time/), { target: { value: "2027-01-15T14:00" } });
  fireEvent.change(screen.getByLabelText(/Guest name/), { target: { value: "Demo Guest" } });
  fireEvent.change(screen.getByLabelText(/Phone/), { target: { value: "+919900000001" } });
  fireEvent.click(screen.getByRole("button", { name: "Check availability & price" }));
  await screen.findByRole("heading", { name: "Review your booking" });
}

describe("deterministic stay checkout", () => {
  it("discloses test mode and keeps booking disabled without sandbox credentials", async () => {
    mocks.POST.mockResolvedValue(ok({ ...quote, payment_enabled: false, payment_mode: "CLOSED" }));
    await reviewBooking();
    expect(screen.getByText(/This is not a live accommodation booking/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book now" })).toBeDisabled();
    expect(mocks.handoff).not.toHaveBeenCalled();
    expect(mocks.POST.mock.calls.every(([path]) => path.endsWith("booking-quote"))).toBe(true);
  });

  it("requests owner approval without opening a payment provider", async () => {
    const awaiting = { ...booking, status: "AWAITING_APPROVAL", payment_attempt: null };
    mocks.POST.mockImplementation((path: string) => Promise.resolve(ok(path.endsWith("booking-quote") ? { ...quote, approval: "OWNER" } : awaiting)));
    mocks.GET.mockImplementation((path: string) => Promise.resolve(ok(path.includes("/spaces") ? [space] : awaiting)));
    await reviewBooking();
    fireEvent.click(screen.getByRole("button", { name: "Request owner approval" }));
    await screen.findByRole("heading", { name: "Awaiting owner approval" });
    expect(mocks.handoff).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /^Pay / })).not.toBeInTheDocument();
    const body = mocks.POST.mock.calls.find(([path]) => path === "/api/v1/stays/book")?.[1]?.body;
    expect(body).toMatchObject({ property_id: "property-1", space_id: "space-1", guest_name: "Demo Guest", guest_count: 1 });
    expect(body.request_key).toEqual(expect.any(String));
  });

  it("shows confirmation only after the server reports captured payment", async () => {
    let captured = false;
    mocks.GET.mockImplementation((path: string) => Promise.resolve(ok(path.includes("/spaces") ? [space] : { ...booking, status: captured ? "CONFIRMED" : "PAYMENT_PENDING" })));
    mocks.handoff.mockImplementation(async () => { captured = true; return { mode: "checkout" }; });
    await reviewBooking();
    fireEvent.click(screen.getByRole("button", { name: "Book now" }));
    await screen.findByRole("heading", { name: "Complete your payment" });
    expect(screen.queryByRole("heading", { name: "Booking confirmed" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Pay / }));
    await screen.findByRole("heading", { name: "Booking confirmed" });
    expect(mocks.handoff).toHaveBeenCalledWith("attempt-1", { businessName: "V Solve Hub" });
  });

  it("does not treat opening or closing checkout as payment confirmation", async () => {
    await reviewBooking();
    fireEvent.click(screen.getByRole("button", { name: "Book now" }));
    await screen.findByRole("heading", { name: "Complete your payment" });
    fireEvent.click(screen.getByRole("button", { name: /^Pay / }));
    await waitFor(() => expect(mocks.handoff).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Pay / })).toBeEnabled());
    expect(screen.queryByRole("heading", { name: "Booking confirmed" })).not.toBeInTheDocument();
  });
});
