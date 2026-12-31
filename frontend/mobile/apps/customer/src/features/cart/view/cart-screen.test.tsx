import { fireEvent, render } from "@testing-library/react-native";

import { CartScreen } from "./cart-screen";

const mockPush = jest.fn();
let mockStatus = "signedOut";
let mockCartQuery: Record<string, unknown> = {};
const mockMerge = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (selector: (state: { status: string }) => unknown) => selector({ status: mockStatus }),
}));

jest.mock("@/lib/responsive", () => ({ useIsDesktop: () => false }));

jest.mock("@/features/session/view/desktop-site-footer", () => ({ DesktopSiteFooter: () => null }));

jest.mock("@/features/catalog/client-queries", () => ({
  useServiceDetail: () => ({ isPending: false, data: null }),
}));

jest.mock("@/features/catalog/category-artwork", () => ({ resolveImageUrl: () => null }));

jest.mock("./cart-suggestions", () => ({ CartSuggestions: () => null }));

jest.mock("@/features/checkout/queries", () => {
  const idle = () => ({ mutate: jest.fn(), reset: jest.fn(), isPending: false, isError: false, error: null });
  return {
    useCart: () => mockCartQuery,
    useAddCartItem: idle,
    useUpdateCartItem: idle,
    useRemoveCartItem: idle,
    useMergeCart: () => ({ ...idle(), mutate: mockMerge }),
    useCartSuggestions: () => ({ data: [], refetch: jest.fn() }),
  };
});

const CART = {
  version: 3,
  items: [
    {
      id: "line-1",
      version: 1,
      service_name: "Cupboard / Hinge Repair",
      service_slug: "cupboard-hinge-repair",
      variant_name: "Standard service",
      quantity: 1,
      amount: { amount_paise: 29900 },
    },
  ],
  estimate: {
    visits: [
      {
        key: "visit-1",
        label: "Carpenter",
        cart_item_ids: ["line-1"],
        subtotal: { amount_paise: 29900 },
        minimum_visit_topup: { amount_paise: 0 },
        platform_fee: { amount_paise: 2900 },
        tax: { amount_paise: 5003 },
        total: { amount_paise: 32800 },
      },
    ],
    subtotal: { amount_paise: 29900 },
    minimum_visit_topup: { amount_paise: 0 },
    platform_fee: { amount_paise: 2900 },
    platform_fee_per_visit: { amount_paise: 2900 },
    tax: { amount_paise: 5003 },
    total: { amount_paise: 32800 },
  },
};

beforeEach(() => {
  mockPush.mockClear();
  mockMerge.mockClear();
  mockCartQuery = { data: CART, isPending: false, isError: false, error: null, refetch: jest.fn() };
});

test("signed out, the cart asks the customer to log in and goes on to checkout after", async () => {
  mockStatus = "signedOut";
  const view = await render(<CartScreen />);

  expect(view.queryByText("Proceed to checkout")).toBeNull();
  expect(view.getByText("Your cart is saved and will still be here after you log in.")).toBeTruthy();

  await fireEvent.press(view.getByText("Log in to continue"));

  expect(mockPush).toHaveBeenCalledWith("/login?next=%2Fcheckout");
  // No slot picker opens from the cart: it would ask for times before there is an address.
  expect(view.queryByText("Select service slots")).toBeNull();
});

test("signed in, the cart goes straight to checkout, where address and times are picked", async () => {
  mockStatus = "signedIn";
  const view = await render(<CartScreen />);

  expect(view.queryByText("Log in to continue")).toBeNull();
  await fireEvent.press(view.getByText("Proceed to checkout"));

  expect(mockPush).toHaveBeenCalledWith("/checkout");
  expect(view.queryByText("Select service slots")).toBeNull();
});

test("a cart that could not merge on its own after logging in asks what to keep", async () => {
  mockStatus = "signedIn";
  mockCartQuery = {
    data: undefined,
    isPending: false,
    isError: true,
    error: {
      code: "cart_merge_conflict",
      details: {
        customer_cart_version: 4,
        session_cart_version: 2,
        conflicts: [{ kind: "EXACT_DUPLICATE", customer_item_id: "c-1", session_item_id: "s-1" }],
      },
    },
    refetch: jest.fn(),
  };
  const view = await render(<CartScreen />);

  expect(view.getByText("You already had a booking started")).toBeTruthy();
  expect(view.queryByText("Could not load your cart")).toBeNull();

  await fireEvent.press(view.getByText("Keep both"));
  await fireEvent.press(view.getByText("Merge my bookings"));

  expect(mockMerge).toHaveBeenCalledWith(
    {
      expectedCustomerCartVersion: 4,
      expectedSessionCartVersion: 2,
      decisions: [{ sessionItemId: "s-1", action: "KEEP_BOTH" }],
    },
    expect.anything(),
  );
});
