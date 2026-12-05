import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { group, unit } from "@/features/bookings/fixtures";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };

vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { NextStepBar } = await import("./next-step-bar");

function ok<T>(data: T) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

function visit(id: string, status: string) {
  return {
    id,
    status,
    version: 1,
    partner_display_name: "Rohith",
    customer_choice_until: null,
    more_time: { pending: null, arriving_by: null },
    work_tasks: [],
    completion: null,
    server_now: "2026-08-04T11:30:00Z",
  };
}

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  for (const method of Object.values(client)) method.mockReset();
});

/** Answers each visit read with the status the test gives for that booking id. */
function serveVisits(statuses: Record<string, string>) {
  client.GET.mockImplementation((_path: string, init: { params: { path: { booking_id: string } } }) => {
    const id = init.params.path.booking_id;
    return Promise.resolve(ok(visit(id, statuses[id] ?? "CONFIRMED")));
  });
}

function paid(units: ReturnType<typeof unit>[]) {
  return group({ status: "BOOKED", order_id: "order-1", recovery_action: "NONE", units });
}

describe("NextStepBar", () => {
  it("leads to the visit page when the work is waiting to be confirmed", async () => {
    serveVisits({ "b-1": "COMPLETION_SUBMITTED" });
    render(<NextStepBar group={paid([unit({ status: "BOOKED", booking_id: "b-1", booking_status: "COMPLETION_SUBMITTED" })])} />, {
      wrapper,
    });

    const bar = await screen.findByRole("link", { name: "Check Rohith's work & confirm" });
    expect(bar).toHaveAttribute("href", "/bookings/group-1/visits/b-1");
    expect(screen.queryByText(/^\+\d/)).toBeNull();
  });

  it("shows the most urgent step first and counts the rest", async () => {
    serveVisits({ "b-1": "COMPLETION_SUBMITTED", "b-2": "ARRIVED" });
    render(
      <NextStepBar
        group={paid([
          unit({ status: "BOOKED", booking_id: "b-1", booking_status: "COMPLETION_SUBMITTED" }),
          unit({ id: "fu-2", position: 1, status: "BOOKED", booking_id: "b-2", booking_status: "ARRIVED" }),
        ])}
      />,
      { wrapper },
    );

    const bar = await screen.findByRole("link", {
      name: "Visit 2 · Rohith is at your door. Share code, and 1 more to do",
    });
    expect(bar).toHaveAttribute("href", "/bookings/group-1/visits/b-2");
    expect(screen.getByText("+1")).toBeInTheDocument();
  });

  it("renders nothing when there is nothing to do", async () => {
    serveVisits({ "b-1": "CONFIRMED" });
    const { container } = render(
      <NextStepBar group={paid([unit({ status: "BOOKED", booking_id: "b-1", booking_status: "CONFIRMED" })])} />,
      { wrapper },
    );

    await vi.waitFor(() => expect(client.GET).toHaveBeenCalled());
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(container).toBeEmptyDOMElement();
  });
});
