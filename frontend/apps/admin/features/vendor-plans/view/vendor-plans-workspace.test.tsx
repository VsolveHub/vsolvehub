import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { VendorPlansWorkspace } = await import("./vendor-plans-workspace");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });

const SERVICES = [
  { id: "svc-plumb", name: "Plumbing Helper", slug: "plumbing-helper", subcategory_name: "Skilled Trades" },
];

const PLANS = [
  {
    id: "plan-1",
    service: null,
    service_name: null,
    service_slug: null,
    code: "enterprise",
    name: "Enterprise Plan",
    price_paise: 499900,
    duration_days: 90,
    max_active_listings: 50,
    premium_capabilities: ["FEATURED_PLACEMENT"],
    premium_price_paise: 50000,
    details: "Full visibility",
    is_active: true,
  },
  {
    id: "plan-2",
    service: "svc-plumb",
    service_name: "Plumbing Helper",
    service_slug: "plumbing-helper",
    code: "trade-pro",
    name: "Trade Pro",
    price_paise: 149900,
    duration_days: 30,
    max_active_listings: 10,
    premium_capabilities: [],
    premium_price_paise: 0,
    details: "",
    is_active: true,
  },
];

function renderPlans() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <VendorPlansWorkspace />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  for (const method of Object.values(client)) method.mockReset();
  client.GET.mockResolvedValue(ok({ plans: PLANS, services: SERVICES }));
});

describe("VendorPlansWorkspace", () => {
  it("filters plans by service using the labelled dropdown and edits a selected plan", async () => {
    renderPlans();

    expect(await screen.findByText("Enterprise Plan")).toBeInTheDocument();
    expect(screen.getByText("Trade Pro")).toBeInTheDocument();

    const filter = screen.getByLabelText("Filter plans by service");
    fireEvent.change(filter, { target: { value: "svc-plumb" } });
    expect(screen.queryByText("Enterprise Plan")).not.toBeInTheDocument();
    expect(screen.getByText("Trade Pro")).toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "GLOBAL" } });
    expect(screen.getByText("Enterprise Plan")).toBeInTheDocument();
    expect(screen.queryByText("Trade Pro")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Enterprise Plan/i }));
    expect(screen.getByRole("heading", { name: "Edit plan" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("Enterprise Plan");

    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(screen.getByRole("heading", { name: "New plan" })).toBeInTheDocument();
    expect(screen.getByLabelText("Service")).toHaveValue("");
  });

  it("creates a new plan through the form", async () => {
    client.POST.mockResolvedValue(ok({ ...PLANS[0], id: "plan-3", code: "starter-plus", name: "Starter Plus" }));
    renderPlans();

    await screen.findByText("Enterprise Plan");
    fireEvent.change(screen.getByLabelText("Service"), { target: { value: "svc-plumb" } });
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "starter-plus" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Starter Plus" } });
    fireEvent.change(screen.getByLabelText("Plan price (₹)"), { target: { value: "999" } });
    fireEvent.change(screen.getByLabelText("Premium add-on (₹)"), { target: { value: "199" } });

    fireEvent.click(screen.getByRole("button", { name: "Create plan" }));

    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith("/api/v1/ops/vendor-subscription-plans", {
        body: {
          service: "svc-plumb",
          code: "starter-plus",
          name: "Starter Plus",
          price_paise: 99900,
          duration_days: 30,
          max_active_listings: 3,
          premium_capabilities: [],
          premium_price_paise: 19900,
          details: "",
          is_active: true,
        },
      }),
    );
  });
});
