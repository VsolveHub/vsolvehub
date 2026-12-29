import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";

import { UnlockedContacts } from "./unlocked-contacts";

let mockBalance: object = {};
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

jest.mock("expo-router", () => ({
  Link: ({ children }: { children: unknown }) => {
    const { Text } = jest.requireActual("react-native");
    return typeof children === "string" ? <Text>{children}</Text> : children;
  },
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAppStoreShop: () => ({ active: false, isLoading: false, isError: false, find: () => undefined }),
  getApiClient: () => ({
    GET: async (url: string) => ({
      response: { ok: true, status: 200 },
      data: url.endsWith("contact-plans")
        ? [PLAN]
        : url.includes("contact-packages")
          ? []
          : url.endsWith("balance")
            ? { free_remaining: 0, plan_credits_remaining: 0, plan_name: "", plan_ends_at: null, ...mockBalance }
            : { results: [UNLOCK], next: null },
    }),
  }),
}));

async function show(balance: object) {
  mockBalance = balance;
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UnlockedContacts enabled />
    </QueryClientProvider>,
  );
}

/** Index of the plans heading and the first owner in the rendered text, top to bottom. */
async function order() {
  await screen.findByText("Contact plans");
  await screen.findByText("Lakeview PG", { exact: false });
  const text = JSON.stringify(screen.toJSON());
  return { plans: text.indexOf("Contact plans"), owner: text.indexOf("Lakeview PG") };
}

describe("contact plans in My stays", () => {
  it("shows prices with + GST and no tax amount, before free contacts run out", async () => {
    await show({ free_remaining: 2 });
    expect(await screen.findByText("₹99 + GST")).toBeTruthy();
    expect(screen.queryByText(/17\.82|18%/)).toBeNull();
    expect(screen.getByText("Find a property")).toBeTruthy();
    const { plans, owner } = await order();
    expect(plans).toBeLessThan(owner);
  });

  it("puts the unlocked owners first for someone with contacts left in a plan", async () => {
    await show({ plan_credits_remaining: 2, plan_name: "Basic", plan_ends_at: "2027-03-01T00:00:00Z" });
    expect(await screen.findByText("Basic: 2 contacts left")).toBeTruthy();
    const { plans, owner } = await order();
    expect(owner).toBeLessThan(plans);
  });
});
