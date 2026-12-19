import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { BROWSE_PAGE_SIZE } from "@vsolve/query/native";

import { fetchListing, fetchListings } from "../queries";
import { ListingsBrowseScreen } from "./listings-browse-screen";

let mockParams: { service?: string; apply?: string } = {};
const mockSetParams = jest.fn((params: typeof mockParams) => {
  mockParams = { ...mockParams, ...params };
});
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: mockSetParams }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) => select({ status: "signedOut" }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/lib/responsive", () => ({
  useIsDesktop: () => false,
  useIsLargeDesktop: () => false,
}));
jest.mock("./desktop-listings-browse", () => ({ DesktopListingsBrowse: () => null }));
jest.mock("./job-apply-panel", () => ({
  JobApplyPanel: ({ listing }: { listing: { title: string } | null }) => {
    const { Text } = jest.requireActual("react-native");
    return listing ? <Text>{`Job panel: ${listing.title}`}</Text> : null;
  },
}));
jest.mock("../../stays/use-saved-items", () => ({
  useSavedItems: () => ({ ids: [], isSaved: () => false, toggle: jest.fn() }),
}));
jest.mock("../queries", () => ({
  fetchListings: jest.fn(),
  fetchListing: jest.fn(),
  fetchJobOptions: jest.fn(async () => ({ cities: [], work_modes: [], job_types: [] })),
  fetchMyApplications: jest.fn(async () => []),
}));
jest.mock("../seeker-queries", () => ({
  fetchMyJobProfile: jest.fn(async () => null),
  fetchJobsForYou: jest.fn(async () => []),
}));

const mockListings = fetchListings as jest.Mock;

async function renderScreen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await render(
    <QueryClientProvider client={client}>
      <ListingsBrowseScreen />
    </QueryClientProvider>,
  );
}

describe("ListingsBrowseScreen on a phone", () => {
  beforeEach(() => {
    mockParams = {};
    mockSetParams.mockClear();
    mockListings.mockReset();
    jest.mocked(fetchListing).mockReset();
  });

  it("filters the list by service and opens the job named in the apply link", async () => {
    mockParams = { service: "healthcare", apply: "nurse" };
    const nurse = { id: "n", slug: "nurse", title: "Staff Nurse", job_category: "healthcare" };
    mockListings.mockResolvedValue([nurse, { id: "s", slug: "sales", title: "Sales Associate", job_category: "retail" }]);
    jest.mocked(fetchListing).mockResolvedValue(nurse as Awaited<ReturnType<typeof fetchListing>>);

    await renderScreen();

    expect(await screen.findByText("Job panel: Staff Nurse")).toBeOnTheScreen();
    expect(await screen.findByText("Staff Nurse")).toBeOnTheScreen();
    expect(screen.queryByText("Sales Associate")).toBeNull();
  });

  it("opens a job from the card and updates the apply link", async () => {
    mockListings.mockResolvedValue([{ id: "n", slug: "nurse", title: "Staff Nurse", job_category: "healthcare" }]);
    await renderScreen();

    await fireEvent.press(await screen.findByLabelText("View job"));

    expect(mockSetParams).toHaveBeenCalledWith({ apply: "nurse" });
    expect(screen.getByText("Job panel: Staff Nurse")).toBeOnTheScreen();
    expect(fetchListing).not.toHaveBeenCalled();
  });

  it("shows the real count and the salary the server sent", async () => {
    mockListings.mockResolvedValue([
      {
        id: "1",
        slug: "qa",
        title: "Lead QA Engineer",
        salary_min_paise: 120000000,
        salary_max_paise: 180000000,
        salary_period: "YEARLY",
      },
    ]);

    await renderScreen();

    expect(await screen.findByText("₹12,00,000 – ₹18,00,000/yr")).toBeOnTheScreen();
    expect(screen.queryByText("1,245")).toBeNull();
    expect(screen.getByText("Find jobs")).toBeOnTheScreen();
    // Shown signed out too: that screen asks the visitor to log in.
    expect(screen.getByText("My Applications")).toBeOnTheScreen();
    expect(screen.getByLabelText("Saved jobs (0)")).toBeOnTheScreen();
  });

  it("says so when the list cannot load", async () => {
    mockListings.mockRejectedValue(new Error("Network down"));

    await renderScreen();

    expect(await screen.findByText("Could not load job listings")).toBeOnTheScreen();
  });

  it("retries from the error card", async () => {
    mockListings.mockRejectedValueOnce(new Error("Network down")).mockResolvedValue([]);

    await renderScreen();
    await fireEvent.press(await screen.findByText("Try again"));

    expect(await screen.findByText("No career listings match these filters")).toBeOnTheScreen();
  });

  it("loads further pages until the chosen category has a job", async () => {
    const shop = Array.from({ length: BROWSE_PAGE_SIZE }, (_, i) => ({
      id: `s${i}`,
      slug: `s${i}`,
      title: "Sales Associate",
    }));
    mockListings.mockImplementation(async ({ offset }: { offset?: number }) =>
      offset ? [{ id: "n", slug: "n", title: "Staff Nurse" }] : shop,
    );

    await renderScreen();
    await screen.findByText("Find jobs");
    await fireEvent.press(screen.getByText("Healthcare"));

    expect(await screen.findByText("Staff Nurse")).toBeOnTheScreen();
  });
});
