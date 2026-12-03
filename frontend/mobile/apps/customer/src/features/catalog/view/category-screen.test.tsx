import { fireEvent, render } from "@testing-library/react-native";

import { CategoryScreen } from "./category-screen";

const mockPush = jest.fn();
const mockNavigate = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, navigate: mockNavigate, replace: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/lib/responsive", () => ({ useIsDesktop: () => false }));
jest.mock("@/features/catalog/category-artwork", () => ({ resolveImageUrl: () => null }));
jest.mock("@/features/catalog/icon-catalogue/service-icon-view", () => ({ ServiceIcon: () => null }));
jest.mock("@/features/catalog/view/add-to-cart-button", () => ({ AddToCartButton: () => null }));
jest.mock("@/features/catalog/view/service-screen", () => ({ PolicyList: () => null }));
jest.mock("./tile-desktop-split-pane", () => ({ TileDesktopSplitPane: () => null }));
jest.mock("@/features/checkout/queries", () => ({ useCart: () => ({ data: undefined }) }));

const mockService = {
  id: "s1",
  slug: "mason",
  name: "Mason",
  short_description: "Masons by the day for your site.",
  subcategory_slug: "labour",
  icon_key: "wrench",
  cover: null,
  starting_price: { amount_paise: 149900, currency: "INR" } as { amount_paise: number; currency: string } | null,
  request_archetypes: [] as string[],
  bookable_variant_id: null,
};

jest.mock("@/features/catalog/client-queries", () => ({
  useCategories: () => ({
    isPending: false,
    isError: false,
    data: [
      {
        slug: "construction",
        name: "Construction",
        subcategories: [{ slug: "labour", name: "Construction labour", description: "", icon_key: "wrench", image_url: "" }],
      },
    ],
    refetch: jest.fn(),
  }),
  useCategoryServices: () => ({ isPending: false, isError: false, data: [mockService], refetch: jest.fn() }),
  useServiceDetail: () => ({ isLoading: false, data: { variants: [], policies: [], media: [], description: "" } }),
}));

describe("CategoryScreen at phone width", () => {
  beforeEach(() => jest.clearAllMocks());

  it("matches the web header and card text", async () => {
    const view = await render(<CategoryScreen categorySlug="construction" />);

    expect(view.getByText("Home")).toBeTruthy();
    expect(view.queryByText("Back")).toBeNull();
    expect(view.getByText("1 service")).toBeTruthy();
    // As on the website (line-clamp-2): the card shows two lines of the description.
    expect(view.getByText("Masons by the day for your site.").props.numberOfLines).toBe(2);
    // One line beside Add, at the website's size whatever the phone's text setting.
    expect(view.getByText("Starts at ₹1,499").props.maxFontSizeMultiplier).toBe(1);

    await fireEvent.press(view.getByLabelText("Back to home"));
    expect(mockNavigate).toHaveBeenCalledWith("/");
  });

  it("calls a crew service Day hire, not a sentence", async () => {
    const saved = { starting_price: mockService.starting_price, request_archetypes: mockService.request_archetypes };
    Object.assign(mockService, { starting_price: null, request_archetypes: ["A3_TIME_BLOCK"] });
    try {
      const view = await render(<CategoryScreen categorySlug="construction" />);
      expect(view.getByText("Day hire")).toBeTruthy();
      expect(view.queryByText(/published rate/)).toBeNull();
    } finally {
      Object.assign(mockService, saved);
    }
  });

  it("opens the service from the card, and the options sheet from Add", async () => {
    const view = await render(<CategoryScreen categorySlug="construction" />);

    await fireEvent.press(view.getByTestId("service-card-mason"));
    expect(mockPush).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByText("Add"));
    expect(view.getByText("Available options & pricing")).toBeTruthy();
    expect(view.getByText("View full service details, process & FAQs")).toBeTruthy();
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});
