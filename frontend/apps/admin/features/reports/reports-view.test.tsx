import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ToastProvider } from "@vsolve/ui";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { rangeDates } from "./date-ranges";

const client = vi.hoisted(() => ({ GET: vi.fn(), POST: vi.fn() }));
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const router = vi.hoisted(() => ({ replace: vi.fn() }));
const address = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/operations/reports",
  useSearchParams: () => new URLSearchParams(address.search),
}));

const { ReportsView, statusTone } = await import("./reports-view");

function ok<T>(data: T) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

const CATALOG = [
  {
    id: "bookings",
    name: "Bookings",
    group: "Services",
    description: "Home-service visits: who booked, which service, the partner and the order value.",
    filters: [
      { key: "date_start", label: "From", kind: "date", options: [] },
      { key: "date_end", label: "To", kind: "date", options: [] },
      {
        key: "service",
        label: "Service",
        kind: "choice",
        options: Array.from({ length: 20 }, (_, i) => ({
          value: `svc-${i}`,
          label: i === 3 ? "Tap Repair & Leakage" : `Service ${i}`,
          group: i < 10 ? "Plumbing" : "Electrical",
        })),
      },
      {
        key: "status",
        label: "Status",
        kind: "choice",
        options: [
          { value: "CONFIRMED", label: "Confirmed", group: "" },
          { value: "IN_PROGRESS", label: "In progress", group: "" },
        ],
      },
      { key: "partner", label: "Partner", kind: "partner", options: [] },
    ],
    columns: [],
  },
  {
    id: "payments",
    name: "Payments",
    group: "Money",
    description: "Every payment attempt.",
    filters: [],
    columns: [],
  },
];

const PREVIEW = {
  report_id: "bookings",
  name: "Bookings",
  columns: [
    { key: "reference", label: "Reference", kind: "ref", sortable: false },
    { key: "partner", label: "Partner", kind: "text", sortable: false },
    { key: "status", label: "Status", kind: "status", sortable: true },
    { key: "order_total_paise", label: "Order total", kind: "money", sortable: true },
  ],
  totals: [{ key: "count", label: "Bookings", kind: "number", value: 1 }],
  rows: [
    {
      id: "6779f873-0000",
      reference: "6779F873",
      partner: "Demo Partner · +919505410010",
      status: "Confirmed",
      order_total_paise: 15800,
    },
  ],
  total_rows_count: 1,
  offset: 0,
  limit: 50,
  export_row_limit: 5000,
};

let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.GET.mockReset();
  router.replace.mockReset();
  address.search = "";
  client.GET.mockImplementation(async (path: string) => {
    if (path === "/api/v1/ops/reports/") return ok(CATALOG);
    if (path === "/api/v1/ops/reports/presets/") return ok([]);
    if (path === "/api/v1/ops/reports/partner-options/") return ok([]);
    return ok(PREVIEW);
  });
});

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

describe("ReportsView", () => {
  it("offers dropdowns in plain words and no archetype", async () => {
    render(<ReportsView />, { wrapper });

    const status = await screen.findByLabelText("Status");
    expect(within(status).getByRole("option", { name: "In progress" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Service" })).toBeInTheDocument();
    expect(screen.queryByText(/archetype/i)).not.toBeInTheDocument();
  });

  it("shows readable rows: a reference, a name, a status label and rupees", async () => {
    render(<ReportsView />, { wrapper });

    expect(await screen.findByText("Demo Partner · +919505410010")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /6779F873/ })).toBeInTheDocument();
    // In the table, not the Status dropdown's option of the same name.
    expect(within(screen.getByRole("table")).getByText("Confirmed")).toBeInTheDocument();
    expect(screen.queryByText(/MASK/)).not.toBeInTheDocument();
  });

  it("opens on last 7 days and asks the server for it", async () => {
    render(<ReportsView />, { wrapper });
    await screen.findByText("Demo Partner · +919505410010");

    const rangeGroup = screen.getByRole("group", { name: "Date range" });
    expect(within(rangeGroup).getAllByRole("button").map((btn) => btn.textContent)).toEqual(["Today", "Last 7 days"]);
    expect(within(rangeGroup).getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "true");
    expect(within(rangeGroup).getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "false");

    const expected = rangeDates("last_7_days");
    expect(screen.getByLabelText("From")).toHaveValue(expected.date_start);
    expect(screen.getByLabelText("To")).toHaveValue(expected.date_end);
    const call = client.GET.mock.calls.find(([path]) => path === "/api/v1/ops/reports/{report_id}/");
    expect(call?.[1].params.query.date_start).toBe(expected.date_start);
    expect(call?.[1].params.query.date_end).toBe(expected.date_end);
  });

  it("switches between Today and Last 7 days quick buttons", async () => {
    const view = render(<ReportsView />, { wrapper });
    await screen.findByText("Demo Partner · +919505410010");

    const rangeGroup = screen.getByRole("group", { name: "Date range" });
    fireEvent.click(within(rangeGroup).getByRole("button", { name: "Today" }));

    const today = rangeDates("today");
    const lastUrl = router.replace.mock.calls.at(-1)?.[0] ?? "";
    expect(lastUrl).toContain(`date_start=${today.date_start}`);
    expect(lastUrl).toContain(`date_end=${today.date_end}`);

    // Mirror the URL update that Next's router performs in the browser.
    address.search = `report=bookings&date_start=${today.date_start}&date_end=${today.date_end}`;
    view.rerender(<ReportsView />);
    expect(within(rangeGroup).getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
    expect(within(rangeGroup).getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps a chosen status in the address", async () => {
    render(<ReportsView />, { wrapper });

    fireEvent.change(await screen.findByLabelText("Status"), { target: { value: "IN_PROGRESS" } });

    const [url] = router.replace.mock.calls.at(-1) ?? [];
    expect(url).toContain("report=bookings");
    expect(url).toContain("status=IN_PROGRESS");
  });

  it("finds a service by typing part of its name", async () => {
    render(<ReportsView />, { wrapper });
    const service = await screen.findByRole("combobox", { name: "Service" });

    fireEvent.focus(service);
    fireEvent.change(service, { target: { value: "tap" } });
    fireEvent.click(screen.getByRole("option", { name: "Tap Repair & Leakage" }));

    expect(router.replace.mock.calls.at(-1)?.[0]).toContain("service=svc-3");
  });

  it("groups reports under Money, Services and Marketplace", async () => {
    render(<ReportsView />, { wrapper });

    const categories = await screen.findByRole("tablist", { name: "Report categories" });
    expect(within(categories).getByRole("tab", { name: "Services" })).toHaveAttribute("aria-selected", "true");
    expect(within(categories).getByRole("tab", { name: "Money" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Services reports" })).toBeInTheDocument();

    fireEvent.click(within(categories).getByRole("tab", { name: "Money" }));
    expect(router.replace.mock.calls.at(-1)?.[0]).toContain("report=payments");
  });

  it("offers last 30 days and clear filters in the empty state", async () => {
    client.GET.mockImplementation(async (path: string) => {
      if (path === "/api/v1/ops/reports/") return ok(CATALOG);
      if (path === "/api/v1/ops/reports/presets/") return ok([]);
      if (path === "/api/v1/ops/reports/partner-options/") return ok([]);
      return ok({ ...PREVIEW, rows: [], total_rows_count: 0, totals: [{ key: "count", label: "Bookings", kind: "number", value: 0 }] });
    });
    render(<ReportsView />, { wrapper });

    expect(await screen.findByText("No bookings in this period")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show last 30 days" }));
    expect(router.replace.mock.calls.at(-1)?.[0]).toContain("date_start=");
    const clearButtons = screen.getAllByRole("button", { name: "Clear filters" });
    expect(clearButtons).toHaveLength(2);
    fireEvent.click(clearButtons[1]!);
    expect(router.replace.mock.calls.at(-1)?.[0]).toBe("/operations/reports?report=bookings");
  });
});

describe("statusTone", () => {
  it("colours statuses by meaning", () => {
    expect(statusTone("Completed")).toBe("success");
    expect(statusTone("Cancelled")).toBe("danger");
    expect(statusTone("In progress")).toBe("warning");
    expect(statusTone("Partially refunded")).toBe("danger");
  });
});
