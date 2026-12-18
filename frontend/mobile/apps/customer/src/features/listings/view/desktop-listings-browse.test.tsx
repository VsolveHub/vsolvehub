import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { fetchJobOptions, fetchListing, fetchListings, fetchMyApplications } from "../queries";
import { fetchJobsForYou, fetchMyJobProfile } from "../seeker-queries";
import { DesktopListingsBrowse } from "./desktop-listings-browse";

let mockAuthStatus: "signedIn" | "signedOut" = "signedIn";
const mockPush = jest.fn();
const mockToggleSaved = jest.fn();
let mockSavedIds: string[] = [];

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({}),
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAuthStore: (select: (state: { status: string }) => unknown) =>
    select({ status: mockAuthStatus }),
  apiBaseUrl: () => "https://api.example.test",
}));
jest.mock("expo-image", () => ({
  Image: () => null,
}));
jest.mock("@/features/session/view/desktop-site-footer", () => ({
  DesktopSiteFooter: () => null,
}));
jest.mock("@/features/session/customer-login-sheet", () => ({
  CustomerLoginSheet: () => null,
}));
jest.mock("../../stays/use-saved-items", () => ({
  useSavedItems: () => ({
    ids: mockSavedIds,
    isSaved: (id: string) => mockSavedIds.includes(id),
    toggle: mockToggleSaved,
  }),
}));
jest.mock("../queries", () => ({
  fetchListings: jest.fn(),
  fetchListing: jest.fn(),
  fetchJobOptions: jest.fn(),
  fetchMyApplications: jest.fn(),
}));
jest.mock("../seeker-queries", () => ({
  fetchMyJobProfile: jest.fn(),
  fetchJobsForYou: jest.fn(),
  fetchMyMatch: jest.fn(async () => null),
  newSkillsFrom: () => [],
  quickApply: jest.fn(),
  MATCH_LOOK: {
    STRONG: { label: "Strong match", tone: "success" },
    GOOD: { label: "Good match", tone: "info" },
    OTHER: { label: "Some match", tone: "neutral" },
  },
}));

const mockFetchListings = fetchListings as jest.Mock;
const mockFetchListing = fetchListing as jest.Mock;
const mockFetchJobOptions = fetchJobOptions as jest.Mock;
const mockFetchMyApplications = fetchMyApplications as jest.Mock;
const mockFetchMyJobProfile = fetchMyJobProfile as jest.Mock;
const mockFetchJobsForYou = fetchJobsForYou as jest.Mock;

const SAMPLE_LISTINGS = [
  {
    id: "job-1",
    slug: "tally-operator",
    title: "Tally Operator",
    job_category: "Accounts & Finance",
    location_text: "Sangareddy",
    job_type: "FULL_TIME",
    shift: "DAY_SHIFT",
    salary_min_paise: 1200000,
    salary_max_paise: 2000000,
    salary_period: "MONTHLY",
    employer: {
      name: "Apex Staffing Solutions",
      kind: "",
      locality: "",
      is_verified: true,
      logo_url: "",
      industry_label: "",
      size_label: "",
    },
  },
  {
    id: "job-2",
    slug: "lead-qa-engineer",
    title: "Lead QA Engineer — Featured",
    job_category: "IT & Software",
    location_text: "Hyderabad / Hybrid",
    job_type: "FULL_TIME",
    shift: "DAY_SHIFT",
    experience_band: "5_PLUS",
    salary_min_paise: 120000000,
    salary_max_paise: 180000000,
    salary_period: "YEARLY",
    employer: {
      name: "Apex Staffing Solutions",
      kind: "",
      locality: "",
      is_verified: true,
      logo_url: "",
      industry_label: "",
      size_label: "",
    },
  },
  {
    id: "job-3",
    slug: "full-stack-dev",
    title: "Experienced Full Stack Developer",
    job_category: "IT & Software",
    location_text: "Hyderabad, Telangana",
    job_type: "FULL_TIME",
    shift: "DAY_SHIFT",
    experience_band: "3_PLUS",
    structured_fields: { experience_years: "3+ years" },
    salary_min_paise: 80000000,
    salary_max_paise: 140000000,
    salary_period: "YEARLY",
    employer: {
      name: "Apex Staffing Solutions",
      kind: "",
      locality: "",
      is_verified: true,
      logo_url: "",
      industry_label: "",
      size_label: "",
    },
  },
];

async function renderDesktop() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await render(
    <QueryClientProvider client={client}>
      <DesktopListingsBrowse />
    </QueryClientProvider>,
  );
}

describe("DesktopListingsBrowse", () => {
  beforeEach(() => {
    mockAuthStatus = "signedIn";
    mockSavedIds = [];
    mockPush.mockReset();
    mockToggleSaved.mockReset();
    mockFetchListings.mockReset().mockResolvedValue(SAMPLE_LISTINGS);
    mockFetchListing.mockReset().mockResolvedValue(SAMPLE_LISTINGS[0]);
    mockFetchJobOptions.mockReset().mockResolvedValue({
      cities: ["Hyderabad", "Sangareddy"],
      work_modes: [
        { value: "ON_SITE", label: "At the workplace" },
        { value: "WORK_FROM_HOME", label: "Work from home" },
        { value: "FIELD", label: "Field work" },
      ],
      job_types: [
        { value: "FULL_TIME", label: "Full time" },
        { value: "PART_TIME", label: "Part time" },
      ],
    });
    mockFetchMyApplications.mockReset().mockResolvedValue([]);
    mockFetchMyJobProfile.mockReset().mockResolvedValue(null);
    mockFetchJobsForYou.mockReset().mockResolvedValue([]);
  });

  it("renders the desktop web portal layout with hero, sidebar categories, filters, and opportunity cards", async () => {
    await renderDesktop();

    expect(
      await screen.findByText("Find verified jobs across Telangana & Andhra Pradesh"),
    ).toBeOnTheScreen();
    expect(screen.getByText("Every employer phone & ID verified")).toBeOnTheScreen();
    expect(screen.getByText("Apply direct — employer calls you")).toBeOnTheScreen();
    expect(screen.getByText("Free for candidates, always")).toBeOnTheScreen();
    expect(screen.getByText("Saved (0)")).toBeOnTheScreen();
    expect(screen.getByText("My Applications (0)")).toBeOnTheScreen();
    expect(await screen.findByText("Make your job profile once")).toBeOnTheScreen();
    expect(screen.getByText("Create profile")).toBeOnTheScreen();

    // Sidebar categories & filters
    expect(screen.getByText("Job categories")).toBeOnTheScreen();
    expect(screen.getByText("IT & Software")).toBeOnTheScreen();
    expect(screen.getByText("Accounts & Finance")).toBeOnTheScreen();
    expect(await screen.findByText("At the workplace")).toBeOnTheScreen();
    expect(screen.getByText("₹20,000+")).toBeOnTheScreen();

    // Opportunity cards & real pay formatting
    expect(await screen.findByText("Tally Operator")).toBeOnTheScreen();
    expect(screen.getByText("₹12,000 – ₹20,000")).toBeOnTheScreen();
    expect(screen.getByText("per month")).toBeOnTheScreen();
    expect(screen.getByText("Lead QA Engineer — Featured")).toBeOnTheScreen();
    expect(screen.getByText("₹12,00,000 – ₹18,00,000")).toBeOnTheScreen();
    expect(screen.getByText("Full time · Day shift · 5+ years")).toBeOnTheScreen();
    expect(screen.getByText("Comfortable")).toBeOnTheScreen();
    expect(screen.getByText("Compact")).toBeOnTheScreen();
  });

  it("filters by sidebar category, toggles density, updates sort, and opens the right-side apply drawer", async () => {
    await renderDesktop();
    expect(await screen.findByText("Tally Operator")).toBeOnTheScreen();

    await fireEvent.press(screen.getByText("Accounts & Finance"));
    expect(screen.getByText("Tally Operator")).toBeOnTheScreen();
    expect(screen.queryByText("Lead QA Engineer — Featured")).toBeNull();

    // Reset all filters restores full feed
    await fireEvent.press(screen.getByLabelText("Reset all filters"));
    expect(screen.getByText("Lead QA Engineer — Featured")).toBeOnTheScreen();

    // Density toggle
    const compactBtn = screen.getByRole("radio", { name: "Compact" });
    await fireEvent.press(compactBtn);
    expect(compactBtn.props.accessibilityState?.checked).toBe(true);

    // Work mode checkbox filter + salary preset
    await fireEvent.press(screen.getByRole("checkbox", { name: "At the workplace" }));
    await fireEvent.press(screen.getByText("₹20,000+"));
    await waitFor(() =>
      expect(mockFetchListings).toHaveBeenCalledWith(
        expect.objectContaining({ work_mode: "ON_SITE", min_salary: 2000000 }),
      ),
    );

    // Open sort menu and pick Pay: high to low
    await fireEvent.press(screen.getByLabelText("Sort by: Latest posted"));
    await fireEvent.press(screen.getByText("Pay: high to low"));
    await waitFor(() =>
      expect(mockFetchListings).toHaveBeenCalledWith(
        expect.objectContaining({ sort: "salary_high" }),
      ),
    );

    // Open Apply drawer
    await fireEvent.press(await screen.findByLabelText("Apply for Tally Operator"));
    expect(await screen.findByText("Job details & application")).toBeOnTheScreen();
    expect(screen.getByText("Full Page Details")).toBeOnTheScreen();
  });

  it("hides personal counters and job profile prompt when signed out", async () => {
    mockAuthStatus = "signedOut";
    await renderDesktop();

    expect(await screen.findByText("Tally Operator")).toBeOnTheScreen();
    expect(screen.queryByText(/Saved \(/)).toBeNull();
    expect(screen.queryByText(/My Applications/)).toBeNull();
    expect(screen.queryByText("Make your job profile once")).toBeNull();
  });

  it("shows error state when listings fail to load", async () => {
    mockFetchListings.mockRejectedValue(new Error("Network down"));
    await renderDesktop();

    expect(await screen.findByText("Could not load job listings")).toBeOnTheScreen();
  });
});
