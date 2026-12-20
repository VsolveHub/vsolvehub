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
jest.mock("@vsolve/mobile-core", () => ({ webBaseUrl: () => "https://www.vsolvehub.test" }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));

type MockCancellation = { data: unknown; isLoading: boolean; isError: boolean };
const mockCancellationPolicy = {
  code: "technician-default",
  version: 3,
  effective_from: "2026-12-01T00:00:00Z",
  bands: [
    { code: "free", condition_text: "More than 24 hrs before", fee: { amount_paise: 0, currency: "INR" } },
    { code: "late", condition_text: "24 hrs to 2 hrs before", fee: { amount_paise: 4900, currency: "INR" } },
  ],
  reschedule_free_notice_hours: 4,
  quality_dispute_window_hours: 48,
};
let mockCancellation: MockCancellation = { data: mockCancellationPolicy, isLoading: false, isError: false };
jest.mock("@/features/legal/queries", () => ({ useCancellationPolicy: () => mockCancellation }));

const EMPTY_DETAIL = {
  name: "Mason",
  starting_price: null as { amount_paise: number; currency: string } | null,
  request_archetypes: [] as string[],
  variants: [] as unknown[],
  policies: [] as unknown[],
  media: [],
  description: "",
};
let mockDetail: typeof EMPTY_DETAIL = EMPTY_DETAIL;

const FULL_DETAIL = {
  ...EMPTY_DETAIL,
  starting_price: { amount_paise: 29900, currency: "INR" },
  variants: [
    {
      id: "v1",
      name: "Standard service",
      description: "",
      image_url: "",
      starting_price: { amount_paise: 29900, currency: "INR" },
      task_lines: [],
      equipment: ["screwdriver set", "drill"],
    },
  ],
  policies: [
    { id: "p1", kind: "CUSTOMER_PROVIDES", title: "", text: "Power point", display_order: 1 },
    { id: "p2", kind: "FAQ", title: "Are spare parts included?", text: "No, they are quoted first.", display_order: 1 },
    { id: "p3", kind: "PROCESS", title: "Fix the fault", text: "The professional repairs what was found.", display_order: 2 },
    { id: "p4", kind: "PROCESS", title: "Check the problem", text: "The professional looks at the issue first.", display_order: 1 },
  ],
};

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
  useServiceDetail: () => ({ isLoading: false, data: mockDetail }),
}));

describe("CategoryScreen at phone width", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDetail = EMPTY_DETAIL;
    mockCancellation = { data: mockCancellationPolicy, isLoading: false, isError: false };
  });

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
    expect(view.getByText("View full service details")).toBeTruthy();
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it("shows the tools, keep-ready items, cancellation fees and questions the server sent", async () => {
    mockDetail = FULL_DETAIL;
    const view = await render(<CategoryScreen categorySlug="construction" />);
    await fireEvent.press(view.getByText("Add"));

    expect(view.getByText("The professional brings")).toBeTruthy();
    expect(view.getByText("Screwdriver set")).toBeTruthy();
    expect(view.getByText("Drill")).toBeTruthy();
    expect(view.getByText("Please keep ready")).toBeTruthy();
    expect(view.getByText("Power point")).toBeTruthy();
    expect(view.getByText("Cancellation policy")).toBeTruthy();
    expect(view.getByText("More than 24 hrs before")).toBeTruthy();
    expect(view.getByText("Free")).toBeTruthy();
    expect(view.getByText("₹49")).toBeTruthy();
    expect(view.getByText("Reschedule free up to 4 hrs before.")).toBeTruthy();
    expect(view.getByText("Common questions")).toBeTruthy();
    expect(view.getByText("Are spare parts included?")).toBeTruthy();

    await fireEvent.press(view.getByText("See all questions →"));
    expect(mockPush).toHaveBeenCalledWith("/catalog/construction/mason?section=questions");
  });

  it("shows the service page's process steps under Our process, before the tools", async () => {
    mockDetail = FULL_DETAIL;
    const view = await render(<CategoryScreen categorySlug="construction" />);
    await fireEvent.press(view.getByText("Add"));

    expect(view.getByText("Our process")).toBeTruthy();
    expect(view.getByText("Check the problem")).toBeTruthy();
    expect(view.getByText("The professional looks at the issue first.")).toBeTruthy();
    expect(view.getByText("Fix the fault")).toBeTruthy();
    // Right after the included card, ahead of the visit-needs sections; steps in display order.
    const order = view
      .getAllByText(/^(Our process|Check the problem|Fix the fault|The professional brings)$/)
      .map((node) => String(node.props.children));
    expect(order).toEqual(["Our process", "Check the problem", "Fix the fault", "The professional brings"]);
    // Not the service page's heading.
    expect(view.queryByText("How it works")).toBeNull();
  });

  it("hides the sections that have no data", async () => {
    const view = await render(<CategoryScreen categorySlug="construction" />);
    await fireEvent.press(view.getByText("Add"));

    expect(view.queryByText("Our process")).toBeNull();
    expect(view.queryByText("The professional brings")).toBeNull();
    expect(view.queryByText("Please keep ready")).toBeNull();
    // No priced options: the priced-visit ladder does not apply.
    expect(view.queryByText("Cancellation policy")).toBeNull();
  });

  it("hides the cancellation section when the policy fails to load", async () => {
    mockDetail = FULL_DETAIL;
    mockCancellation = { data: undefined, isLoading: false, isError: true };
    const view = await render(<CategoryScreen categorySlug="construction" />);
    await fireEvent.press(view.getByText("Add"));

    expect(view.queryByText("Cancellation policy")).toBeNull();
    expect(view.queryByText("Free")).toBeNull();
    expect(view.getByText("The professional brings")).toBeTruthy();
  });

  it("shows skeleton rows while the cancellation policy loads", async () => {
    mockDetail = FULL_DETAIL;
    mockCancellation = { data: undefined, isLoading: true, isError: false };
    const view = await render(<CategoryScreen categorySlug="construction" />);
    await fireEvent.press(view.getByText("Add"));

    expect(view.getByText("Cancellation policy")).toBeTruthy();
    expect(view.getByTestId("cancellation-terms-loading")).toBeTruthy();
  });
});
