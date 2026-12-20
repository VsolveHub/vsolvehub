import { render } from "@testing-library/react-native";
import { Dimensions } from "react-native";

import { ServiceScreen } from "./service-screen";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({ category: "technician" }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: "signedOut" }),
  webBaseUrl: () => "https://www.vsolvehub.test",
}));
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
  variants: [] as unknown[],
  policies: [] as unknown[],
  media: [],
};

const PRICED_OPTION = {
  id: "v-main",
  code: "standard",
  name: "Standard service",
  description: "",
  image_url: "",
  fulfilment_archetype: "A1_TASK_VISIT",
  starting_price: { amount_paise: 29900, currency: "INR" },
  minimum_service_subtotal: { amount_paise: 29900, currency: "INR" },
  task_lines: [],
  required_skill_code: "carpenter",
  questions: [],
  equipment: ["screwdriver set", "drill", "Drill "],
};

const FULL_POLICIES = [
  { id: "p1", kind: "INCLUDED", title: "", text: "Labour for the approved repair", display_order: 1 },
  { id: "p2", kind: "GOOD_TO_KNOW", title: "", text: "Extra work is approved by you first.", display_order: 1 },
  { id: "p3", kind: "CUSTOMER_PROVIDES", title: "", text: "Ladder or stool", display_order: 2 },
  { id: "p4", kind: "CUSTOMER_PROVIDES", title: "", text: "Power point", display_order: 1 },
  { id: "p5", kind: "FAQ", title: "What if the hinge needs replacing?", text: "It is quoted first.", display_order: 1 },
];

/** Runs `body` with the service's options and lines swapped, then puts the empty ones back. */
async function withService(changes: Partial<typeof mockService>, body: () => Promise<void>) {
  const saved = { variants: mockService.variants, policies: mockService.policies };
  Object.assign(mockService, changes);
  try {
    await body();
  } finally {
    Object.assign(mockService, saved);
  }
}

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
  beforeEach(() => {
    mockCancellation = { data: mockCancellationPolicy, isLoading: false, isError: false };
  });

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

  it("shows the tools, keep-ready items, Please note and cancellation fees from the server", async () => {
    atWidth(390);
    await withService({ variants: [PRICED_OPTION], policies: FULL_POLICIES }, async () => {
      const view = await render(<ServiceScreen serviceSlug="cupboard-hinge-repair" />);

      expect(view.getByText("The professional brings")).toBeTruthy();
      expect(view.getByText("Screwdriver set")).toBeTruthy();
      // "drill" and "Drill " are one tool.
      expect(view.getAllByText("Drill")).toHaveLength(1);
      expect(view.getByText("Please keep ready")).toBeTruthy();
      expect(view.getByText("Power point")).toBeTruthy();
      expect(view.getByText("Ladder or stool")).toBeTruthy();
      expect(view.getByText("Please note")).toBeTruthy();
      expect(view.queryByText("Good to know")).toBeNull();
      expect(view.getByText("Cancellation policy")).toBeTruthy();
      expect(view.getByText("₹49")).toBeTruthy();
      expect(view.getByText("Reschedule free up to 4 hrs before.")).toBeTruthy();
      // Written questions lead the list.
      expect(view.getByText("What if the hinge needs replacing?")).toBeTruthy();
    });
  });

  it("hides every new section when the service has no data for it", async () => {
    atWidth(390);
    const view = await render(<ServiceScreen serviceSlug="cupboard-hinge-repair" />);

    expect(view.queryByText("The professional brings")).toBeNull();
    expect(view.queryByText("Please keep ready")).toBeNull();
    expect(view.queryByText("Please note")).toBeNull();
    // No priced options, so the priced-visit ladder does not apply.
    expect(view.queryByText("Cancellation policy")).toBeNull();
  });

  it("hides the cancellation section when the policy fails to load", async () => {
    atWidth(390);
    mockCancellation = { data: undefined, isLoading: false, isError: true };
    await withService({ variants: [PRICED_OPTION], policies: FULL_POLICIES }, async () => {
      const view = await render(<ServiceScreen serviceSlug="cupboard-hinge-repair" />);

      expect(view.queryByText("Cancellation policy")).toBeNull();
      expect(view.queryByText("₹49")).toBeNull();
      expect(view.getByText("The professional brings")).toBeTruthy();
    });
  });
});
