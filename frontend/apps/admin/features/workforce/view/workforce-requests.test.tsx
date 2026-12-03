import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Stuck requests are a filter on the Requests list. The old Stuck tab showed only each queue's
 * depth, and opening a member meant pasting its request id.
 */

const search = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/operations/requests",
  useSearchParams: () => new URLSearchParams(search.value),
}));

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { WorkforceRequests } = await import("./workforce-requests");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });

const QUEUES = {
  queues: [
    { code: "unmatched", queue_label: "Matching with nobody invited", depth: 2, oldest_at: "2026-11-01T10:00:00Z", recovery_action: "rematch" },
    { code: "inactive", queue_label: "Engagement with no movement for a fortnight", depth: 1, oldest_at: "2026-10-01T10:00:00Z", recovery_action: "" },
    { code: "unreconciled", queue_label: "Booking fee awaiting the provider", depth: 0, oldest_at: null, recovery_action: "reconcile_payment" },
  ],
};

const SAMPLE_ROWS = [
  {
    id: "req-1234567890abcdef",
    service_name: "Construction helpers · Helpers by the day",
    area: "Hyderabad 500032",
    submitted_at: "2026-10-28T06:00:00Z",
    created_at: "2026-10-28T06:00:00Z",
    requested_start: "2026-10-29T06:00:00Z",
    customer_name: "Rajesh",
    customer_phone: "+919640169854",
    vendor_display_name: null,
    engagement_total_paise: null,
    archetype: "A3_TIME_BLOCK",
    status: "DRAFT",
  },
  {
    id: "req-fedcba0987654321",
    service_name: "Interior fit-out project · Fit-out, priced on site",
    area: "Hyderabad 500032",
    submitted_at: "2026-10-28T06:00:00Z",
    created_at: "2026-10-28T06:00:00Z",
    requested_start: null,
    customer_name: "Ananya",
    customer_phone: "+919876543210",
    vendor_display_name: "Sri Sai Interiors",
    engagement_total_paise: 1450000,
    archetype: "A5_CUSTOM_PROJECT",
    status: "ENGAGED",
  },
];

function requestQueries(): Record<string, unknown>[] {
  return client.GET.mock.calls
    .filter(([path]) => path === "/api/v1/operations/requests/")
    .map(([, init]) => (init as { params: { query: Record<string, unknown> } }).params.query);
}

function renderList() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <WorkforceRequests />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  search.value = "";
  for (const method of Object.values(client)) method.mockReset();
  client.GET.mockImplementation((path: string) => {
    if (path === "/api/v1/operations/queues/") return Promise.resolve(ok(QUEUES));
    if (path === "/api/v1/operations/requests/") return Promise.resolve(ok({ results: [], next: null }));
    return Promise.resolve(ok({}));
  });
});

describe("stuck requests on the Requests list", () => {
  it("shows only queues with something in them", async () => {
    renderList();

    expect(await screen.findByRole("button", { name: /Matching with nobody invited/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /no movement for a fortnight/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Booking fee awaiting/ })).not.toBeInTheDocument();
  });

  it("lists one queue's requests on the server and says what clears them", async () => {
    renderList();

    fireEvent.click(await screen.findByRole("button", { name: /Matching with nobody invited/ }));

    await waitFor(() => expect(requestQueries().at(-1)).toMatchObject({ stuck: "unmatched" }));
    // A stuck queue replaces the stage filter: it is already "open and past a deadline".
    expect(requestQueries().at(-1)).not.toHaveProperty("open");
    expect(screen.getByText("Open a request to rematch it.")).toBeInTheDocument();
  });

  it("says when only a person can decide", async () => {
    renderList();

    fireEvent.click(await screen.findByRole("button", { name: /no movement for a fortnight/ }));

    expect(await screen.findByText(/No automatic fix for these/)).toBeInTheDocument();
  });

  it("ignores a ?stuck= code the server does not list", async () => {
    search.value = "stuck=not-a-queue";
    renderList();

    await waitFor(() => expect(requestQueries().length).toBeGreaterThan(0));
    expect(requestQueries().every((query) => !("stuck" in query))).toBe(true);
    expect(requestQueries().at(-1)).toMatchObject({ open: true });
    expect(screen.queryByRole("button", { name: "Show all requests" })).not.toBeInTheDocument();
  });

  it("goes back to the full list", async () => {
    search.value = "stuck=unmatched";
    renderList();

    await waitFor(() => expect(requestQueries()[0]).toMatchObject({ stuck: "unmatched" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show all requests" }));

    await waitFor(() => expect(requestQueries().at(-1)).toMatchObject({ open: true }));
    expect(requestQueries().at(-1)).not.toHaveProperty("stuck");
  });
});

describe("unified WorkforceRequests table and filters", () => {
  it("renders request rows with customer, vendor, agreed value, badges, and Open links", async () => {
    client.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/operations/queues/") return Promise.resolve(ok({ queues: [] }));
      if (path === "/api/v1/operations/requests/") return Promise.resolve(ok({ results: SAMPLE_ROWS, next: null }));
      return Promise.resolve(ok({}));
    });

    renderList();

    const firstTitle = await screen.findByRole("link", {
      name: "Construction helpers · Helpers by the day",
    });
    expect(firstTitle).toHaveAttribute("href", "/operations/requests/req-1234567890abcdef");
    expect(screen.getByText("Rajesh")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+919640169854" })).toHaveAttribute(
      "href",
      "tel:+919640169854",
    );
    expect(screen.getByText("Not chosen yet")).toBeInTheDocument();
    expect(screen.getByText("Sri Sai Interiors")).toBeInTheDocument();
    expect(screen.getByText("₹14,500")).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Open/ })).toHaveLength(2);
  });

  it("filters by kind, searches inline, and clears search with Reset filters", async () => {
    renderList();

    fireEvent.click(await screen.findByRole("button", { name: "Crew hire" }));
    await waitFor(() =>
      expect(requestQueries().at(-1)).toMatchObject({ open: true, archetype: "A3_TIME_BLOCK" }),
    );

    const searchBox = screen.getByLabelText("Search requests");
    fireEvent.change(searchBox, { target: { value: "Rajesh" } });
    await waitFor(
      () => expect(requestQueries().at(-1)).toMatchObject({ open: true, archetype: "A3_TIME_BLOCK", q: "Rajesh" }),
      { timeout: 1500 },
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(searchBox).toHaveValue("");

    fireEvent.click(await screen.findByRole("button", { name: "Reset filters" }));
    await waitFor(() => expect(requestQueries().at(-1)).toEqual({ open: true }));
  });
});
