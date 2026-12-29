// Ported from frontend/apps/partner/features/stays/view/plan-panel.tsx and plan-payments.tsx.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { ApiRequestError } from "@vsolve/api-client";
import { PlanPanel, PlanStrip } from "./plan-panel";
import { PlanPayments } from "./plan-payments";
import { PlanLimitLink } from "./plan-limit-link";
import type { ReactElement } from "react";

const mockPush = jest.fn();
const mockTrial = jest.fn();
const mockCheckout = jest.fn();
const mockBuy = jest.fn();
const mockBuySlot = jest.fn();
const mockAssign = jest.fn();
const mockPdf = jest.fn();
const mockSharePdf = jest.fn();
jest.mock("../pdf-document", () => ({
  SharingUnavailableError: class SharingUnavailableError extends Error {},
  sharePdf: (...args: unknown[]) => mockSharePdf(...args),
}));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
const mockShop = { active: false, products: [] as Record<string, unknown>[] };
const mockApple = jest.fn();
const mockRestore = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({
  useCompleteOrOpenCheckout: () => mockCheckout,
  buyFromAppStore: (...args: unknown[]) => mockApple(...args),
  restoreAppStorePurchases: () => mockRestore(),
  useAppStoreShop: () => ({
    active: mockShop.active, isLoading: false, isError: false,
    find: (match: Record<string, unknown>) =>
      mockShop.products.find((row) => Object.keys(match).every((key) => row[key] === match[key])),
  }),
}));
jest.mock("../plan-queries", () => ({
  ...jest.requireActual("../plan-queries"),
  startHostTrial: () => mockTrial(),
  buyHostPlan: (...args: unknown[]) => mockBuy(...args),
  buyFeaturedSlot: (...args: unknown[]) => mockBuySlot(...args),
  assignFeaturedSlot: (...args: unknown[]) => mockAssign(...args),
  fetchHostDocumentPdf: (...args: unknown[]) => mockPdf(...args),
}));

const plan = {
  id: "starter", name: "Starter", max_rooms: 10, max_properties: 2, capabilities: [],
  period_prices: ["MONTHLY", "QUARTERLY", "ANNUAL"].map((period, i) => ({
    period, base_paise: 10000 * (i + 1), gst_rate_bps: 1800,
    gst_paise: 1800 * (i + 1), total_paise: 11800 * (i + 1),
  })),
};
const free = {
  subscription: null, available_plans: [plan], featured_options: [],
  trial_available: true, trial_plan_name: "Starter", trial_days: 30,
  free_property_limit: 1, free_room_limit: 2,
  usage: { active_properties: 1, property_limit: 1, active_rooms: 2, room_limit: 2 },
};
let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: {
    queries: { retry: false, gcTime: Infinity, staleTime: Infinity }, mutations: { gcTime: Infinity },
  } });
  client.setQueryData(["partner-stays", "plan"], free);
  client.setQueryData(["partner-stays", "featured-slots"], []);
});
afterEach(async () => { mockShop.active = false; mockShop.products = []; await cleanup(); client.clear(); jest.clearAllMocks(); });
const mount = (child: ReactElement) => render(<QueryClientProvider client={client}>{child}</QueryClientProvider>);

it("links both usage and a server limit refusal to the plans tab", async () => {
  const error = new ApiRequestError(409, {
    code: "plan_room_limit_reached", message: "Limit", details: null, retryable: false, request_id: "r",
  });
  await mount(<><PlanStrip /><PlanLimitLink error={error} /></>);
  expect(screen.getByText(/1 of 1 active properties.*2 of 2 rooms/)).toBeTruthy();
  const links = screen.getAllByText("See plans");
  expect(links).toHaveLength(2);
  for (const link of links) await fireEvent.press(link);
  expect(mockPush.mock.calls).toEqual([["/stays?tab=plan"], ["/stays?tab=plan"]]);
});

it("shows base prices plus GST and sends the selected period to checkout", async () => {
  mockBuy.mockResolvedValue({ payment_attempt_id: "attempt" });
  mockCheckout.mockResolvedValue({ mode: "pending" });
  await mount(<PlanPanel properties={[]} />);
  for (const [name, amount] of [["Monthly", "100"], ["3 months", "200"], ["Yearly", "300"]] as const) {
    const option = screen.getByRole("radio", { name });
    await fireEvent.press(option);
    expect(screen.getByRole("radio", { name, checked: true })).toBeTruthy();
    expect(screen.getByText(new RegExp(amount + " /"))).toBeTruthy();
  }
  expect(screen.getByText("+ GST")).toBeTruthy();
  expect(screen.queryByText(/54 GST .*18%/)).toBeNull();
  await fireEvent.press(screen.getByText("Choose Starter"));
  await waitFor(() => expect(mockCheckout).toHaveBeenCalledWith("attempt"));
  expect(mockBuy).toHaveBeenCalledWith("starter", "ANNUAL");
});

it("starts a trial only when the server offers it", async () => {
  await mount(<PlanPanel properties={[]} />);
  await fireEvent.press(screen.getByText("Try Starter free for 30 days"));
  await waitFor(() => expect(mockTrial).toHaveBeenCalledTimes(1));
});

it("shows the current plan, hides an ineligible trial and assigns a slot to a published property", async () => {
  client.setQueryData(["partner-stays", "plan"], { ...free, trial_available: false, subscription: { plan, period: "TRIAL" } });
  client.setQueryData(["partner-stays", "featured-slots"], [{ id: "slot", source: "INCLUDED", property: null }]);
  await mount(<PlanPanel properties={[
    { id: "p", title: "Published house", public_state: "PUBLISHED" },
    { id: "d", title: "Hidden house", public_state: "DRAFT" },
  ] as never} />);
  expect(screen.queryByText("Try Starter free for 30 days")).toBeNull();
  expect(screen.getByText("Free trial")).toBeTruthy();
  expect(screen.getByText("Renew")).toBeTruthy();
  await fireEvent.press(screen.getByText("No property"));
  expect(screen.queryByText("Hidden house")).toBeNull();
  await fireEvent.press(screen.getByText("Published house"));
  await waitFor(() => expect(mockAssign).toHaveBeenCalledWith("slot", "p"));
});

it("shows both payment types and nets partial refunds without rounding away paise", async () => {
  const shared = {
    paid_at: "2026-12-03T09:00:00Z", amount_paise: 10000, base_paise: 8475, gst_paise: 1525,
    refunded_paise: 0, document_id: null, invoice_number: null, credit_notes: [],
  };
  const reference = "ref".repeat(40);
  client.setQueryData(["partner-stays", "payments"], [
    { ...shared, kind: "PLAN", id: "p", item: "Starter", reference },
    { ...shared, kind: "FEATURED_SLOT", id: "s", reference: "ref2", refunded_paise: 2250 },
  ]);
  await mount(<PlanPayments />);
  expect(screen.getByText(/Total paid .*177.50/)).toBeTruthy();
  expect(screen.getByText(/22.50 refunded/)).toBeTruthy();
  expect(screen.getByText("Ref " + reference)).toBeTruthy();
  expect(screen.getAllByText("Paid 03/12/2026")).toHaveLength(2);
  expect(screen.getByText("Featured slot")).toBeTruthy();
});

it("shows the GST split and downloads the invoice and the credit note", async () => {
  mockPdf.mockReset();
  mockSharePdf.mockReset();
  mockPdf.mockResolvedValue(new ArrayBuffer(4));
  client.setQueryData(["partner-stays", "payments"], [{
    kind: "PLAN", id: "p", item: "Starter", reference: "pay_1", paid_at: "2026-12-17T09:00:00Z",
    amount_paise: 23482, base_paise: 19900, gst_paise: 3582, refunded_paise: 11741,
    document_id: "doc-1", invoice_number: "STY-2026-27-1",
    credit_notes: [{ id: "cn-1", number: "STY-CN-2026-27-1" }],
  }]);
  await mount(<PlanPayments />);

  expect(screen.getByText(/199.*\+ GST .*35\.82.* = .*234\.82/)).toBeTruthy();
  await fireEvent.press(screen.getByRole("link", { name: "STY-2026-27-1 · Download invoice" }));
  await waitFor(() => expect(mockPdf).toHaveBeenCalledWith("doc-1"));
  await waitFor(() => expect(mockSharePdf).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByRole("link", { name: "STY-CN-2026-27-1 · Download credit note" }));
  await waitFor(() => expect(mockPdf).toHaveBeenCalledWith("cn-1"));
});

it("offers no download for a payment that has no document yet", async () => {
  client.setQueryData(["partner-stays", "payments"], [{
    kind: "PLAN", id: "old", item: "Starter", reference: "pay_old", paid_at: "2026-12-01T09:00:00Z",
    amount_paise: 23482, base_paise: 0, gst_paise: 0, refunded_paise: 0,
    document_id: null, invoice_number: null, credit_notes: [],
  }]);
  await mount(<PlanPayments />);
  expect(screen.queryByText(/Download invoice/)).toBeNull();
});

it("offers the invoice when the server supplies a document ID without an invoice number", async () => {
  client.setQueryData(["partner-stays", "payments"], [{
    kind: "PLAN", id: "p", item: "Starter", reference: "pay_1", paid_at: "2026-12-17T09:00:00Z",
    amount_paise: 23482, base_paise: 19900, gst_paise: 3582, refunded_paise: 0,
    document_id: "doc-1", invoice_number: null, credit_notes: [],
  }]);
  await mount(<PlanPayments />);
  expect(screen.getByRole("link", { name: "Download invoice" })).toBeTruthy();
});

it("uses the website GST presentation for featured options and the home summary", async () => {
  client.setQueryData(["partner-stays", "plan"], {
    ...free, trial_available: false,
    featured_options: [
      { days: 7, base_paise: 3900, gst_paise: 702, total_paise: 4602 },
      { days: 30, base_paise: 9900, gst_paise: 1782, total_paise: 11682 },
    ],
  });
  await mount(<><PlanPanel properties={[]} /><PlanStrip /></>);
  expect(screen.getByText("Feature for 7 days \u00b7 \u20b939 + GST")).toBeTruthy();
  expect(screen.getByText("Feature for 30 days \u00b7 \u20b999 + GST")).toBeTruthy();
  expect(screen.getByText(/Plans from .*100 \+ GST a month/)).toBeTruthy();
  expect(screen.queryByText("Try Starter free for 30 days")).toBeNull();
});

it("recognizes the purchased slot when another slot has expired and the count is unchanged", async () => {
  client.setQueryData(["partner-stays", "plan"], {
    ...free,
    featured_options: [{ days: 7, base_paise: 3900, gst_paise: 702, total_paise: 4602 }],
  });
  client.setQueryData(["partner-stays", "featured-slots"], [{ id: "old", source: "PAID" }]);
  mockBuySlot.mockResolvedValue({ payment_attempt_id: "weekly-attempt" });
  mockCheckout.mockImplementation(async () => {
    client.setQueryData(["partner-stays", "featured-slots"], [
      { id: "weekly", source: "PAID", payment_attempt_id: "weekly-attempt" },
    ]);
    return { mode: "checkout", ended: "paid" };
  });
  await mount(<PlanPanel properties={[]} />);
  const buyButton = { name: "Feature for 7 days \u00b7 \u20b939 + GST" };
  await fireEvent.press(screen.getByRole("button", buyButton));
  await waitFor(() => expect(mockCheckout).toHaveBeenCalledWith("weekly-attempt"));
  await waitFor(() => expect(screen.getByRole("button", buyButton)).toBeEnabled());
  expect(mockBuySlot).toHaveBeenCalledWith(7);
});

it("highlights only the plan with the most included featured slots", async () => {
  client.setQueryData(["partner-stays", "plan"], {
    ...free, available_plans: [
      { ...plan, id: "growth", name: "Growth", included_featured_slots: 1 },
      { ...plan, id: "premium", name: "Premium", included_featured_slots: 3 },
    ],
  });
  await mount(<PlanPanel properties={[]} />);
  const column = (name: string) => {
    let node = screen.getByText(name).parent;
    while (node && !node.props.className?.includes("rounded-card border p-4")) node = node.parent;
    if (!node) throw new Error(`Missing plan card: ${name}`);
    return node;
  };
  expect(column("Premium").props.className).toContain("border-action");
  expect(column("Growth").props.className).not.toContain("border-action");
});

describe("on iPhone", () => {
  const monthly = {
    product_id: "com.vsolvehub.partner.hostplan.x.monthly", kind: "HOST_PLAN", plan_id: "starter",
    period: "MONTHLY", days: null, displayPrice: "₹129.00",
  };

  it("sells only what Apple sells, at Apple's price, and never opens Razorpay", async () => {
    mockShop.active = true;
    mockShop.products = [monthly];
    mockApple.mockResolvedValue("delivered");
    await mount(<PlanPanel properties={[]} />);
    expect(screen.getByText("₹129.00 / month")).toBeTruthy();
    expect(screen.queryByText("+ GST")).toBeNull();
    expect(screen.queryByRole("radio", { name: "Yearly" })).toBeNull();
    await fireEvent.press(screen.getByText("Choose Starter"));
    await waitFor(() => expect(mockApple).toHaveBeenCalledWith(monthly));
    expect(mockBuy).not.toHaveBeenCalled();
    expect(mockCheckout).not.toHaveBeenCalled();
  });

  it("offers no paid plan while Apple has none on sale", async () => {
    mockShop.active = true;
    await mount(<><PlanStrip /><PlanPanel properties={[]} /></>);
    expect(screen.queryByText("Choose Starter")).toBeNull();
    expect(screen.queryByText("See plans")).toBeNull();
  });

  it("tells a buyer who has paid not to pay again", async () => {
    mockShop.active = true;
    mockShop.products = [monthly];
    mockApple.mockResolvedValue("processing");
    await mount(<PlanPanel properties={[]} />);
    await fireEvent.press(screen.getByText("Choose Starter"));
    expect(await screen.findByText(/Do not pay again/)).toBeTruthy();
  });

  it("restores purchases", async () => {
    mockShop.active = true;
    mockRestore.mockResolvedValue(0);
    await mount(<PlanPanel properties={[]} />);
    await fireEvent.press(screen.getByText("Restore purchases"));
    expect(await screen.findByText(/Nothing to restore/)).toBeTruthy();
  });
});
