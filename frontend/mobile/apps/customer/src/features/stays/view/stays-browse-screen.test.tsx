import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";

import StaysRoute from "../../../../app/(tabs)/stays/index";

const mockPush = jest.fn();
let mockStatus = "signedOut";
let mockStays: unknown[] = [];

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
  fetchStays: () => Promise.resolve(mockStays),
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
  min_price_paise: 650000,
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
  });

  it("matches the website's page: count beside the title, card lines, website text size", async () => {
    const view = await renderRoute();

    const count = await view.findByText("1 property available");
    expect(view.getAllByText("1 property available")).toHaveLength(1);
    expect(count.props.maxFontSizeMultiplier).toBe(1);

    expect(view.getByText("Stays")).toBeTruthy();
    expect(view.getByText(PG.title).props.numberOfLines).toBe(2);
    expect(view.getByText(PG.location_text).props.numberOfLines).toBe(1);
    expect(view.getByText("Starts at")).toBeTruthy();
    expect(view.getByText("Check Dates")).toBeTruthy();
  });

  it("hides Bookings from a signed-out visitor, as the website does", async () => {
    const view = await renderRoute();
    await view.findByText("1 property available");
    expect(view.queryByText("Bookings")).toBeNull();
  });

  it("shows Bookings to a signed-in customer and opens their stay bookings", async () => {
    mockStatus = "signedIn";
    const view = await renderRoute();
    await view.findByText("1 property available");
    await fireEvent.press(view.getByText("Bookings"));
    expect(mockPush).toHaveBeenCalledWith("/activity?type=stays");
  });

  it("uses the website's empty state", async () => {
    mockStays = [];
    const view = await renderRoute();

    expect(await view.findByText("No stay properties found")).toBeTruthy();
    expect(view.getByText("0 properties available")).toBeTruthy();
    expect(view.getByText("Reset Filters")).toBeTruthy();
  });
});
