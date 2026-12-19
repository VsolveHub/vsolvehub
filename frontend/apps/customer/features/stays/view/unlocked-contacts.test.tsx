import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const client = { GET: vi.fn() };
vi.mock("@/lib/api/browser", () => ({ getApiClient: () => client }));

const { UnlockedContacts } = await import("./unlocked-contacts");

const ok = (data: unknown) => ({ data, response: new Response(null, { status: 200 }) });
const PLAN = {
  id: "p1",
  code: "basic",
  name: "Basic",
  credits: 3,
  validity_days: 90,
  price_paise: 9900,
  price: { base_paise: 9900, gst_rate_bps: 1800, gst_paise: 1782, total_paise: 11682 },
};
const UNLOCK = {
  id: "u1",
  property_slug: "pg",
  public_title: "PG in Hyderabad",
  still_listed: true,
  created_at: "2026-12-17T10:00:00Z",
  flagged_at: null,
  contact: { property_name: "Lakeview PG", owner_name: "Sai", phone: "+919900000044", whatsapp: "+919900000044", address: "" },
};

function show(balance: object) {
  client.GET.mockImplementation((path: string) =>
    Promise.resolve(
      ok(
        path.endsWith("contact-plans")
          ? [PLAN]
          : path.endsWith("contact-packages")
            ? []
          : path.endsWith("balance")
            ? { free_remaining: 0, plan_credits_remaining: 0, plan_name: "", plan_ends_at: null, ...balance }
            : { next: null, previous: null, results: [UNLOCK] },
      ),
    ),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UnlockedContacts enabled />
    </QueryClientProvider>,
  );
}

/** True when the plans heading comes before the first unlocked owner on the page. */
const plansFirst = async () => {
  const heading = await screen.findByRole("heading", { name: "Contact plans" });
  const owner = await screen.findByText("Lakeview PG");
  return Boolean(heading.compareDocumentPosition(owner) & Node.DOCUMENT_POSITION_FOLLOWING);
};

beforeEach(() => {
  client.GET.mockReset();
});

describe("contact plans in My stays", () => {
  it("shows prices with + GST and no tax amount, before free contacts run out", async () => {
    show({ free_remaining: 2 });
    expect(await screen.findByText("₹99 + GST")).toBeInTheDocument();
    expect(screen.queryByText(/17\.82|18%/)).toBeNull();
    expect(screen.getByRole("link", { name: "Find a property" })).toHaveAttribute("href", "/stays");
    expect(await plansFirst()).toBe(true);
  });

  it("puts the unlocked owners first for someone with contacts left in a plan", async () => {
    show({ plan_credits_remaining: 2, plan_name: "Basic", plan_ends_at: "2027-03-01T00:00:00Z" });
    expect(await screen.findByText("Basic: 2 contacts left")).toBeInTheDocument();
    expect(await plansFirst()).toBe(false);
  });
});
