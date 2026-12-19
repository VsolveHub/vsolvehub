import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";

import StaysRoute from "../../../../app/(tabs)/stays/index";

const mockPush = jest.fn();
let mockStatus = "signedOut";
let mockStays: unknown[] = [];
type FetchParams = { offset?: number; limit?: number; price_period?: string };
const mockFetchStays = jest.fn((_params?: FetchParams) => Promise.resolve(mockStays));

// A 360-wide Android phone with its text size one step up, as on the owner's phone.
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: 360, height: 800, scale: 3, fontScale: 1.15 }),
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (selector: (state: { status: string }) => unknown) => selector({ status: mockStatus }),
}));
jest.mock("@/features/catalog/category-artwork", () => ({ resolveImageUrl: () => null }));
jest.mock("@/features/catalog/client-queries", () => ({ useCategories: () => ({ data: [] }) }));
jest.mock("../queries", () => ({
  fetchStays: (params?: FetchParams) => mockFetchStays(params),
  fetchStayTaxonomy: () => Promise.resolve([]),
}));
jest.mock("../use-saved-items", () => ({
  useSavedItems: () => ({ isSaved: () => false, toggle: jest.fn() }),
}));
jest.mock("./stay-sidebar-filters", () => ({ StaySidebarFilters: () => null }));
jest.mock("./stay-detail-drawer", () => ({ StayDetailDrawer: () => null }));

const PG = {
  id: "s1",
  slug: "sunrise-pg",
  title: "Sunrise Ladies PG with meals, near the metro station",
  location_text: "Madhapur, Hyderabad",
  host_name: "Sunrise Stays",
  price_period: "MONTH",
  starting_price: { period: "MONTH", amount_paise: 650000 },
  structured_fields: { tenant_preference: "BACHELOR_FEMALE" },
  average_rating: null,
  distance_km: null,
  media: [],
  units: [],
  amenities: [],
};

let client: QueryClient;

function renderRoute() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <StaysRoute />
    </QueryClientProvider>,
  );
}

describe("Stays at phone width", () => {
  afterEach(() => client.clear());

  beforeEach(() => {
    jest.clearAllMocks();
    mockStatus = "signedOut";
    mockStays = [PG];
    mockFetchStays.mockImplementation(() => Promise.resolve(mockStays));
  });

  it("matches the website's page: count beside the title, card lines, website text size", async () => {
    const view = await renderRoute();

    const count = await view.findByText("1 property available");
    expect(view.getAllByText("1 property available")).toHaveLength(1);
    expect(count.props.maxFontSizeMultiplier).toBe(1);

    expect(view.getByText("Stays")).toBeTruthy();
    expect(view.getByText(PG.title).props.numberOfLines).toBe(2);
    expect(view.getByText(PG.location_text).props.numberOfLines).toBe(1);
    expect(view.getByText("Women")).toBeTruthy();
    expect(view.getByText("New")).toBeTruthy();
    expect(view.getByText("Starts at")).toBeTruthy();
    // The server's starting price, in the host's own period; never worked out on the phone.
    expect(view.getByText("₹6,500/month")).toBeTruthy();
    expect(view.getByText("Enquire")).toBeTruthy();
  });

  it("reserves the measured Featured pill inline and stacks it on narrow cards", async () => {
    mockStays = [{ ...PG, is_featured: true }];
    const view = await renderRoute();
    const badge = await view.findByText("Featured");
    expect(badge.parent?.props.className).toContain("rounded-full");
    const pill = badge.parent!;
    const box = pill.parent!.parent!;
    await fireEvent(pill, "layout", { nativeEvent: { layout: { width: 86, height: 20 } } });
    await fireEvent(box, "layout", { nativeEvent: { layout: { width: 155 } } });
    expect(pill.parent?.props.className).toContain("absolute");
    expect(view.getByText(PG.title).children[0]).toMatchObject({ props: { style: { width: 92, height: 20 } } });
    await fireEvent(box, "layout", { nativeEvent: { layout: { width: 90 } } });
    expect(pill.parent?.props.className).not.toContain("absolute");
    expect(view.getByText(PG.title).props.numberOfLines).toBe(2);
    expect(view.getByText("Enquire")).toBeTruthy();
  });

  it("hides My stays from a signed-out visitor, as the website does", async () => {
    const view = await renderRoute();
    await view.findByText("1 property available");
    expect(view.queryByText("My stays")).toBeNull();
  });

  it("shows My stays to a signed-in customer and opens their stays", async () => {
    mockStatus = "signedIn";
    const view = await renderRoute();
    await view.findByText("1 property available");
    await fireEvent.press(view.getByText("My stays"));
    expect(mockPush).toHaveBeenCalledWith("/stays/mine");
  });

  it("asks the server for the chosen price period, as the website does", async () => {
    const view = await renderRoute();
    await view.findByText("1 property available");
    expect(mockFetchStays.mock.calls[0]?.[0]?.price_period).toBeUndefined();

    await fireEvent.press(view.getByText("All periods"));
    expect(view.getByTestId("select-dropdown")).toBeTruthy();
    await fireEvent.press(view.getByText("Per month"));

    expect(await view.findByText("Per month")).toBeTruthy();
    expect(mockFetchStays).toHaveBeenLastCalledWith(
      expect.objectContaining({ price_period: "MONTH", offset: 0 }),
    );
  });

  it("uses the website's empty state", async () => {
    mockStays = [];
    const view = await renderRoute();

    expect(await view.findByText("No stay properties found")).toBeTruthy();
    expect(view.getByText("0 properties available")).toBeTruthy();
    expect(view.getByText("Reset Filters")).toBeTruthy();
  });

  it("opens the filters sheet and loads more stays across pages", async () => {
    const firstPage = Array.from({ length: 24 }, (_, idx) => ({
      ...PG,
      id: `s-${idx + 1}`,
      slug: `sunrise-pg-${idx + 1}`,
      title: `Sunrise PG ${idx + 1}`,
    }));
    const secondPage = [{ ...PG, id: "s-25", slug: "sunrise-pg-25", title: "Sunrise PG 25" }];
    mockFetchStays.mockImplementation((params) =>
      Promise.resolve(params?.offset === 24 ? secondPage : firstPage),
    );

    const view = await renderRoute();
    expect(await view.findByText("24 properties available")).toBeTruthy();

    await fireEvent.press(view.getByLabelText("Filters"));
    expect(view.getByText("Filter Stays")).toBeTruthy();
    expect(view.getByText("Show Results")).toBeTruthy();
    await fireEvent.press(view.getByText("Show Results"));

    await fireEvent.press(view.getByText("Show more stays"));
    expect(await view.findByText("25 properties available")).toBeTruthy();
    expect(view.getByText("Sunrise PG 25")).toBeTruthy();
  });
});
