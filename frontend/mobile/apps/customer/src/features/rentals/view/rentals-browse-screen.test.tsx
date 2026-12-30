import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";

import RentalsRoute from "../../../../app/(tabs)/rentals/index";

const mockPush = jest.fn();
let mockStatus = "signedOut";
let mockRentals: unknown[] = [];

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
  fetchRentals: () => Promise.resolve(mockRentals),
  fetchRentalTaxonomy: () => Promise.resolve([]),
}));
jest.mock("@/features/self-drive/self-drive-gate", () => ({ SelfDriveEntry: () => null }));
jest.mock("../use-saved-items", () => ({
  useSavedItems: () => ({ isSaved: () => false, toggle: jest.fn() }),
}));
jest.mock("./rental-sidebar-filters", () => ({ RentalSidebarFilters: () => null }));
jest.mock("./rental-detail-drawer", () => ({ RentalDetailDrawer: () => null }));

const DRILL = {
  id: "r1",
  slug: "bosch-drill",
  title: "Bosch GSB 500W impact drill with a long name that wraps",
  description: "Light hammer drill for brick, wood and metal, with bits and a carry case.",
  daily_rate_paise: 29900,
  deposit_paise: 100000,
  location_text: "Madhapur, Hyderabad",
  media: [],
};

let client: QueryClient;

function renderRoute() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <RentalsRoute />
    </QueryClientProvider>,
  );
}

describe("Rentals at phone width", () => {
  afterEach(() => client.clear());

  beforeEach(() => {
    jest.clearAllMocks();
    mockStatus = "signedOut";
    mockRentals = [DRILL];
  });

  it("matches the website's page: count beside the title, two-line card text, website text size", async () => {
    const view = await renderRoute();

    const count = await view.findByText("1 item available");
    // Shown once, beside the category's name, as on the website (no second count row).
    expect(view.getAllByText("1 item available")).toHaveLength(1);
    // The phone's larger text setting does not enlarge this page, as Chrome does not.
    expect(count.props.maxFontSizeMultiplier).toBe(1);

    expect(view.getByText("Rentals")).toBeTruthy();
    expect(view.getByText(DRILL.title).props.numberOfLines).toBe(2);
    expect(view.getByText(DRILL.description).props.numberOfLines).toBe(2);
    expect(view.getByText("Daily rate")).toBeTruthy();
    expect(view.getByText("Rent Now")).toBeTruthy();
  });

  it("hides Bookings from a signed-out visitor, as the website does", async () => {
    const view = await renderRoute();
    await view.findByText("1 item available");
    expect(view.queryByText("Bookings")).toBeNull();
  });

  it("shows Bookings to a signed-in customer and opens their rental bookings", async () => {
    mockStatus = "signedIn";
    const view = await renderRoute();
    await view.findByText("1 item available");
    await fireEvent.press(view.getByText("Bookings"));
    expect(mockPush).toHaveBeenCalledWith("/activity?type=rentals");
  });

  it("uses the website's empty state", async () => {
    mockRentals = [];
    const view = await renderRoute();

    expect(await view.findByText("No equipment rentals found")).toBeTruthy();
    expect(view.getByText("0 items available")).toBeTruthy();
    expect(view.getByText("Reset Filters")).toBeTruthy();
  });
});
