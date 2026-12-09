import { render } from "@testing-library/react-native";
import { Dimensions } from "react-native";

import { ServiceScreen } from "./service-screen";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({ category: "technician" }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: "signedOut" }),
}));
jest.mock("@/features/account/queries", () => ({ useCustomerCoins: () => ({ data: undefined }) }));
jest.mock("@/features/checkout/queries", () => {
  const idle = () => ({ mutate: jest.fn(), isPending: false });
  return {
    useCart: () => ({ data: undefined, isLoading: false }),
    useAddCartItem: idle,
    useUpdateCartItem: idle,
    useRemoveCartItem: idle,
  };
});
jest.mock("@/features/catalog/category-artwork", () => ({ resolveImageUrl: () => null }));
jest.mock("@/features/catalog/icon-catalogue/service-icon-view", () => ({ ServiceIcon: () => null }));
jest.mock("@/features/catalog/recently-viewed", () => ({ recordViewed: jest.fn() }));
jest.mock("@/features/catalog/view/add-to-cart-button", () => ({ AddToCartButton: () => null }));
jest.mock("@/features/catalog/view/fit-out-picker", () => ({ FitOutServicePicker: () => null }));
jest.mock("@/features/catalog/view/process-steps", () => ({ ProcessSteps: () => null }));

const mockRelated = ["Door Repair", "Window Repair", "Lock Fitting"].map((name, index) => ({
  id: `r${index}`,
  slug: `related-${index}`,
  name,
  short_description: `${name} at your address.`,
  subcategory_slug: "carpenter",
  category_slug: "technician",
  icon_key: "wrench",
  cover: null,
  starting_price: { amount_paise: 19900, currency: "INR" },
  request_archetypes: [] as string[],
  bookable_variant_id: `v${index}`,
}));

const mockService = {
  id: "s1",
  slug: "cupboard-hinge-repair",
  name: "Cupboard / Hinge Repair",
  short_description: "Repair cupboard shutters, hinges and drawer channels.",
  description: "",
  subcategory_slug: "carpenter",
  category_slug: "technician",
  icon_key: "wrench",
  cover: null,
  starting_price: { amount_paise: 29900, currency: "INR" },
  request_archetypes: [] as string[],
  bookable_variant_id: "v-main",
  variants: [],
  policies: [],
  media: [],
};

jest.mock("@/features/catalog/client-queries", () => ({
  useServiceDetail: () => ({ isPending: false, isError: false, data: mockService, refetch: jest.fn() }),
  useCategories: () => ({
    isPending: false,
    isError: false,
    data: [{ slug: "technician", name: "Technician", image_url: "" }],
    refetch: jest.fn(),
  }),
  useCategoryServices: () => ({ isPending: false, isError: false, data: mockRelated, refetch: jest.fn() }),
  usePromoBanners: () => ({ data: [] }),
}));

function atWidth(width: number) {
  Dimensions.set({ window: { width, height: 900, scale: 1, fontScale: 1 } });
}

describe("ServiceScreen", () => {
  it("words the assurance tiles as the website does", async () => {
    atWidth(390);
    const view = await render(<ServiceScreen serviceSlug="cupboard-hinge-repair" />);

    expect(view.getByText("Price shown before you pay")).toBeTruthy();
    expect(view.getByText("Extra work only with your approval")).toBeTruthy();
  });

  it("shows related services as a sideways row on a phone", async () => {
    atWidth(390);
    const view = await render(<ServiceScreen serviceSlug="cupboard-hinge-repair" />);

    expect(view.getByTestId("related-services-row").props.horizontal).toBe(true);
    expect(view.queryByTestId("related-services-grid")).toBeNull();
    expect(view.getByText("Lock Fitting")).toBeTruthy();
    expect(view.getByText("View all")).toBeTruthy();
  });

  it("shows related services as a grid from 640px", async () => {
    atWidth(768);
    const view = await render(<ServiceScreen serviceSlug="cupboard-hinge-repair" />);

    expect(view.getByTestId("related-services-grid")).toBeTruthy();
    expect(view.queryByTestId("related-services-row")).toBeNull();
    expect(view.getByText("View all Technician services")).toBeTruthy();
  });
});
