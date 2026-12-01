import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { CommercialPolicyWorkspace } = await import("./commercial-policy-workspace");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });

const seedPolicy = {
  id: "policy-1",
  version: 1,
  status: "ACTIVE",
  approval_reference: "DEV SEED — not an owner decision. BE-5A supplier/tax/fee policy",
  effective_from: "2026-01-01T00:00:00Z",
  effective_until: null,
  approved_at: "2026-01-01T00:00:00Z",
  supplier_of_record: "PARTNER",
  material_supplier_of_record: "PARTNER",
  visit_supplier_of_record: "VSOLVE",
  tax_basis: "EXCLUSIVE",
  tax_rates_bps: {
    labour: 1800,
    "pet-care-service": 1800,
    "services-standard": 1800,
  },
  material_tax_category: "services-standard",
  charge_tax_categories: {},
  platform_fee_treatment: "CUSTOMER",
  platform_fee_bps: 200,
  platform_fee_tax_bps: 1800,
  commission_bps: 500,
  commission_basis: "PARTNER_QUOTE",
  withholding_bps: 0,
  withholding_basis: "NONE",
};

const categories = [
  {
    code: "services-standard",
    service_count: 14,
    crew_and_project_service_count: 14,
    example_services: ["Full home painting"],
  },
  {
    code: "pet-care-service",
    service_count: 4,
    crew_and_project_service_count: 0,
    example_services: ["Dog grooming"],
  },
];

function mockWorkspaceRequests(overrides?: { rental?: unknown; policies?: unknown[] }) {
  client.GET.mockImplementation(async (path: string) => {
    if (path === "/api/v1/operations/commercial-policies/") {
      return ok(overrides?.policies ?? [seedPolicy]);
    }
    if (path === "/api/v1/operations/commercial-policies/tax-categories/") {
      return ok(categories);
    }
    if (path === "/api/v1/ops/rentals/platform-fee") {
      return ok(overrides?.rental ?? { percent: 0, current: null, upcoming: [], history: [] });
    }
    throw new Error(`Unexpected GET ${path}`);
  });
}

function renderWorkspace() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <CommercialPolicyWorkspace />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  for (const method of Object.values(client)) method.mockReset();
});

describe("CommercialPolicyWorkspace", () => {
  it("shows unified active policies, worked ₹10,000 example, and accurate GST category usage", async () => {
    mockWorkspaceRequests();
    renderWorkspace();

    expect(await screen.findByText("In force now, by service")).toBeInTheDocument();
    expect(screen.getByText(/Crew & project jobs: Test values — not approved by the owner/)).toBeInTheDocument();
    expect(screen.getByText("v1 · In force")).toBeInTheDocument();
    expect(screen.getByText("No fee set")).toBeInTheDocument();

    // Worked ₹10,000 example totals
    expect(screen.getByText("₹12,078.48")).toBeInTheDocument();
    expect(screen.getByText("₹11,210")).toBeInTheDocument();
    expect(screen.getByText("₹826")).toBeInTheDocument();

    // GST category usage distinguishes unused vs active catalog services vs crew & projects
    expect(screen.getByText("Unused")).toBeInTheDocument();
    expect(screen.getByText(/\b4 services/)).toBeInTheDocument();
    expect(screen.getByText("Crew & projects")).toBeInTheDocument();
  });

  it("opens the Crew & projects drawer, updates live preview, validates, and activates version 2", async () => {
    mockWorkspaceRequests();
    const v2Policy = {
      ...seedPolicy,
      id: "policy-2",
      version: 2,
      approval_reference: "FIN-2026-14",
      commission_bps: 600,
    };
    client.POST.mockResolvedValue(ok(v2Policy));

    renderWorkspace();
    fireEvent.click(await screen.findByRole("button", { name: "Change…" }));

    const drawer = await screen.findByRole("dialog", { name: "New version 2" });
    const commInput = within(drawer).getByLabelText("Commission");
    fireEvent.change(commInput, { target: { value: "6" } });

    // 6% commission of ₹11,800 = ₹708 -> Partner gets ₹11,092, Vsolve keeps ₹708 + ₹236 = ₹944
    expect(within(drawer).getByText("₹11,092")).toBeInTheDocument();
    expect(within(drawer).getByText("₹944")).toBeInTheDocument();

    // Missing approval reference triggers inline error
    fireEvent.click(within(drawer).getByRole("button", { name: /Review and activate version 2/ }));
    expect(await within(drawer).findByRole("alert")).toHaveTextContent(/approval reference/i);

    fireEvent.change(within(drawer).getByLabelText(/Approval reference/), {
      target: { value: "FIN-2026-14" },
    });
    fireEvent.click(within(drawer).getByRole("button", { name: /Review and activate version 2/ }));

    const confirmDialog = await screen.findByRole("dialog", { name: "Activate version 2" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Activate" }));

    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith(
        "/api/v1/operations/commercial-policies/activate/",
        expect.objectContaining({
          body: expect.objectContaining({
            version: 2,
            approval_reference: "FIN-2026-14",
            commission_bps: 600,
          }),
        }),
      ),
    );
  });

  it("opens the Rentals drawer directly from the unified table", async () => {
    mockWorkspaceRequests();
    client.POST.mockResolvedValue(
      ok({
        percent: 2,
        current: {
          id: "rf-1",
          version: 1,
          percent: 2,
          effective_from: "2026-12-01T00:00:00Z",
          approval_reference: "FIN-2026-14",
          created_by_name: "Ops",
          created_at: "2026-12-01T00:00:00Z",
        },
        upcoming: [],
        history: [],
      }),
    );

    renderWorkspace();
    fireEvent.click(await screen.findByRole("button", { name: "Set fee…" }));

    const drawer = await screen.findByRole("dialog", { name: "Change the fee" });
    fireEvent.change(within(drawer).getByLabelText(/Percent/), { target: { value: "2" } });
    fireEvent.change(within(drawer).getByLabelText(/Approval reference/), {
      target: { value: "FIN-2026-14" },
    });
    fireEvent.click(within(drawer).getByRole("button", { name: "Review change" }));

    const confirmDialog = await screen.findByRole("dialog", { name: "Set the rental fee to 2%?" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Add version" }));

    await waitFor(() =>
      expect(client.POST).toHaveBeenCalledWith("/api/v1/ops/rentals/platform-fee", {
        body: { percent: 2, approval_reference: "FIN-2026-14" },
      }),
    );
  });
});
