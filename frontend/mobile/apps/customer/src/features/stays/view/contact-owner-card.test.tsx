import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react-native";
import { ContactOwnerCard } from "./contact-owner-card";
import { Text } from "@vsolve/mobile-ui";

let mockStatus = "signedIn";
const mockCheckout = jest.fn();
const mockApple = jest.fn();
const mockShop = { active: false, products: [] as { plan_id: string; displayPrice: string }[] };
const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (s: { status: string }) => string) => select({ status: mockStatus }),
  useCompleteOrOpenCheckout: () => mockCheckout,
  buyFromAppStore: (...args: unknown[]) => mockApple(...args),
  restoreAppStorePurchases: jest.fn(),
  useAppStoreShop: () => ({
    active: mockShop.active, isLoading: false, isError: false,
    find: ({ plan_id }: { plan_id: string }) => mockShop.products.find((row) => row.plan_id === plan_id),
  }),
  getApiClient: () => ({ GET: mockGet, POST: mockPost }),
}));
jest.mock("@vsolve/api-client", () => ({ request: (fn: () => unknown) => fn(), isApiRequestError: () => false }));
jest.mock("@/features/session/customer-login-sheet", () => ({
  CustomerLoginSheet: ({ open }: { open: boolean }) => {
    const { Text: Label } = jest.requireActual("react-native");
    return open ? <Label>Login opened</Label> : null;
  },
}));

const unlocked = {
  unlock_state: { is_unlocked: true, next_action: "UNLOCKED" },
  contact: {
    property_name: "Lakeview PG", owner_name: "Host", phone: "+919000000000",
    whatsapp: "+919000000000", address: "42 Lakeview Road",
  },
};

beforeEach(() => {
  mockStatus = "signedIn";
  mockGet.mockReset();
  mockPost.mockReset();
  mockCheckout.mockReset();
  mockApple.mockReset();
  mockShop.active = false;
  mockShop.products = [];
});

async function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <ContactOwnerCard propertyId="p1">
        <Text>Enquire</Text>
      </ContactOwnerCard>
    </QueryClientProvider>,
  );
}

it("opens login before showing contact details to a guest", async () => {
  mockStatus = "signedOut";
  mockGet.mockResolvedValue({ unlock_state: { next_action: "SIGN_IN" } });
  await renderCard();
  await fireEvent.press(await screen.findByText("Contact Owner"));
  expect(screen.getByText("Login opened")).toBeTruthy();
  expect(mockPost).not.toHaveBeenCalled();
});

it("does not spend plan credit if the guest cancels", async () => {
  mockGet.mockResolvedValue({ unlock_state: { next_action: "USE_PLAN", plan_name: "Basic", plan_credits_remaining: 3 } });
  await renderCard();
  await fireEvent.press(await screen.findByText("Contact Owner"));
  expect(screen.getByText(/3 contacts left in your Basic/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Not now"));
  expect(screen.queryByText("Unlock")).toBeNull();
  expect(mockPost).not.toHaveBeenCalled();
});

it("offers plans at zero balance and only shows details after server capture", async () => {
  const locked = { unlock_state: { next_action: "BUY_PLAN", free_remaining: 0, plan_credits_remaining: 0 } };
  const plan = { id: "basic", name: "Basic", credits: 3, validity_days: 90,
    price: { base_paise: 9900, gst_paise: 1782, gst_rate_bps: 1800, total_paise: 11682 } };
  let captured = false;
  mockGet.mockImplementation(async (url: string) => url.endsWith("contact-plans") ? [plan] : captured ? unlocked : locked);
  mockPost.mockResolvedValue({ payment_attempt_id: "attempt" });
  mockCheckout.mockImplementation(async () => {
    captured = true;
    return { mode: "checkout" };
  });
  await renderCard();
  await fireEvent.press(await screen.findByText("Contact Owner"));
  expect(await screen.findByText("Basic")).toBeTruthy();
  expect(screen.queryByText("42 Lakeview Road")).toBeNull();
  expect(mockPost).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText(/Pay ₹116.82/));
  expect(await screen.findByText("42 Lakeview Road")).toBeTruthy();
  expect(mockCheckout).toHaveBeenCalledWith("attempt");
  expect(mockPost).toHaveBeenCalledWith("/api/v1/me/stay-contact-plans", expect.objectContaining({
    body: { plan_id: "basic", property_id: "p1" },
  }));
});

it("keeps details hidden when checkout is pending and allows retry", async () => {
  const plan = { id: "basic", name: "Basic", credits: 3, validity_days: 90,
    price: { base_paise: 9900, gst_paise: 1782, gst_rate_bps: 1800, total_paise: 11682 } };
  mockGet.mockImplementation(async (url: string) => url.endsWith("contact-plans") ? [plan] :
    { unlock_state: { next_action: "BUY_PLAN", free_remaining: 0 } });
  mockPost.mockResolvedValue({ payment_attempt_id: "attempt" });
  mockCheckout.mockResolvedValue({ mode: "pending" });
  await renderCard();
  await fireEvent.press(await screen.findByText("Contact Owner"));
  await fireEvent.press(await screen.findByText(/Pay ₹116.82/));
  expect(await screen.findByText(/Payment is still getting ready/)).toBeTruthy();
  expect(screen.queryByText("42 Lakeview Road")).toBeNull();
  expect(screen.queryByText("Enquire")).toBeNull();
  expect(screen.getByRole("button", { name: /Pay ₹116.82/ })).toBeEnabled();
  expect(mockPost).toHaveBeenCalledTimes(1);
});

it("shows an already unlocked owner without spending another credit", async () => {
  mockGet.mockResolvedValue(unlocked);
  await renderCard();
  expect(await screen.findByText("42 Lakeview Road")).toBeTruthy();
  for (const label of ["Call", "WhatsApp", "Get directions", "Enquire"]) {
    expect(screen.getByText(label)).toBeTruthy();
  }
  expect(screen.queryByText("Contact Owner")).toBeNull();
  expect(mockPost).not.toHaveBeenCalled();
});

it("requires confirmation and refreshes the contact before showing the enquiry form", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  mockGet
    .mockResolvedValueOnce({ unlock_state: { next_action: "USE_FREE", free_remaining: 2 } })
    .mockResolvedValue({
      unlock_state: { is_unlocked: true },
      contact: { property_name: "Lakeview PG", phone: "+919000000000", whatsapp: "" },
    });
  await render(
    <QueryClientProvider client={client}>
      <ContactOwnerCard propertyId="p1">
        <Text>Enquire</Text>
      </ContactOwnerCard>
    </QueryClientProvider>,
  );
  await fireEvent.press(await screen.findByText("Contact Owner"));
  expect(screen.queryByText("Enquire")).toBeNull();
  expect(mockPost).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Unlock"));
  await waitFor(() =>
    expect(mockPost).toHaveBeenCalledWith("/api/v1/stays/{property_id}/unlock", {
      params: { path: { property_id: "p1" } },
    }),
  );
  expect(await screen.findByText("Lakeview PG")).toBeTruthy();
  expect(screen.getByText("Enquire")).toBeTruthy();
  await cleanup();
  client.clear();
});

it("sells contacts through Apple on iPhone, and says they do not expire", async () => {
  const price = { base_paise: 9900, gst_paise: 1782, gst_rate_bps: 1800, total_paise: 11682 };
  const plans = [
    { id: "basic", name: "Basic", credits: 3, validity_days: 90, price },
    { id: "unsold", name: "Not at Apple", credits: 9, validity_days: 90, price },
  ];
  let captured = false;
  mockShop.active = true;
  mockShop.products = [{ plan_id: "basic", displayPrice: "₹119.00" }];
  mockGet.mockImplementation(async (url: string) => url.endsWith("contact-plans") ? plans : captured ? unlocked :
    { unlock_state: { next_action: "BUY_PLAN", free_remaining: 0 } });
  mockApple.mockImplementation(async () => {
    captured = true;
    return "delivered";
  });
  await renderCard();
  await fireEvent.press(await screen.findByText("Contact Owner"));
  expect(await screen.findByText("3 owner contacts")).toBeTruthy();
  expect(screen.queryByText("Not at Apple")).toBeNull();
  expect(screen.getByText(/do not expire/)).toBeTruthy();
  await fireEvent.press(screen.getByText(/Pay ₹119.00/));
  expect(await screen.findByText("42 Lakeview Road")).toBeTruthy();
  expect(mockApple).toHaveBeenCalledWith(expect.objectContaining({ plan_id: "basic" }), { propertyId: "p1" });
  expect(mockPost).not.toHaveBeenCalled();
  expect(mockCheckout).not.toHaveBeenCalled();
});
