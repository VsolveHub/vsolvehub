import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const search = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/operations/home-services",
  useSearchParams: () => new URLSearchParams(search.value),
}));

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { HomeBookings } = await import("./home-bookings");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });

const SAMPLE_BOOKINGS = [
  {
    id: "book-1234567890abcdef",
    services: ["Switch / Socket Repair"],
    area: "Hyderabad 500032",
    scheduled_start: "2026-10-16T08:30:00Z",
    is_late: true,
    payout_hold: false,
    needs_redispatch: false,
    status: "CONFIRMED",
    customer_name: "Rajesh",
    customer_phone: "+919640169854",
    partner_display_name: "Suresh Electricals",
    partner_phone: "+919900112233",
    total_paise: 49900,
  },
  {
    id: "book-fedcba0987654321",
    services: ["Bathroom Deep Cleaning"],
    area: "Hyderabad 500032",
    scheduled_start: "2026-10-18T10:00:00Z",
    is_late: false,
    payout_hold: true,
    needs_redispatch: true,
    status: "COMPLETED",
    customer_name: "Demo Customer",
    customer_phone: "+919000000001",
    partner_display_name: "",
    partner_phone: "",
    total_paise: 129900,
  },
];

function bookingQueries(): Record<string, unknown>[] {
  return client.GET.mock.calls
    .filter(([path]) => path === "/api/v1/operations/bookings/")
    .map(([, init]) => (init as { params: { query: Record<string, unknown> } }).params.query);
}

function renderBookings() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HomeBookings />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  search.value = "";
  for (const method of Object.values(client)) method.mockReset();
  client.GET.mockImplementation((path: string) => {
    if (path === "/api/v1/operations/bookings/") {
      return Promise.resolve(ok({ results: [], next: null }));
    }
    return Promise.resolve(ok({}));
  });
});

describe("HomeBookings unified list and filters", () => {
  it("renders bookings with contacts, flags, formatted price, and Open links", async () => {
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/operations/bookings/") {
        return Promise.resolve(ok({ results: SAMPLE_BOOKINGS, next: null }));
      }
      return Promise.resolve(ok({}));
    });

    renderBookings();

    const firstTitle = await screen.findByRole("link", { name: "Switch / Socket Repair" });
    expect(firstTitle).toHaveAttribute("href", "/operations/visits?id=book-1234567890abcdef");
    expect(screen.getByText("Rajesh")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+919640169854" })).toHaveAttribute(
      "href",
      "tel:+919640169854",
    );
    expect(screen.getByText("Suresh Electricals")).toBeInTheDocument();
    expect(screen.getByText("₹499")).toBeInTheDocument();
    expect(screen.getByText("Not assigned")).toBeInTheDocument();
    expect(screen.getByText("Payout on hold")).toBeInTheDocument();
    expect(screen.getByText("Needs a partner")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Open/ })).toHaveLength(2);
  });

  it("filters by stage, Running late, search, and date range, and resets filters cleanly", async () => {
    renderBookings();

    fireEvent.click(await screen.findByRole("button", { name: "Upcoming" }));
    await waitFor(() => expect(bookingQueries().at(-1)).toMatchObject({ status: "CONFIRMED,EN_ROUTE" }));

    fireEvent.click(screen.getByRole("button", { name: "Running late" }));
    await waitFor(() => expect(bookingQueries().at(-1)).toMatchObject({ late: true }));

    fireEvent.change(screen.getByLabelText("Search visits"), { target: { value: "Rajesh" } });
    await waitFor(() => expect(bookingQueries().at(-1)).toMatchObject({ q: "Rajesh" }), {
      timeout: 1500,
    });

    fireEvent.change(screen.getByLabelText("Visit from"), { target: { value: "2026-10-01" } });
    await waitFor(() =>
      expect(bookingQueries().at(-1)).toMatchObject({ date_from: "2026-10-01" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear dates" }));
    expect(screen.getByLabelText("Visit from")).toHaveValue("");

    fireEvent.click(await screen.findByRole("button", { name: "Reset filters" }));
    await waitFor(() => expect(bookingQueries().at(-1)).toEqual({}));
  });

  it("pulls the other date back so the range never ends before it starts", async () => {
    renderBookings();

    const from = await screen.findByLabelText("Visit from");
    const to = screen.getByLabelText("Visit to");
    fireEvent.change(to, { target: { value: "2026-10-05" } });
    fireEvent.change(from, { target: { value: "2026-10-09" } });

    expect(to).toHaveValue("2026-10-09");
    expect(from).toHaveValue("2026-10-09");
  });

  it("opens pre-filtered from ?stage= and ?late=true query params", async () => {
    search.value = "stage=needs_help&late=true";
    renderBookings();

    await waitFor(() =>
      expect(bookingQueries()[0]).toMatchObject({
        status: "DISPUTED,RECOVERY_REQUIRED",
        late: true,
      }),
    );
  });
});
