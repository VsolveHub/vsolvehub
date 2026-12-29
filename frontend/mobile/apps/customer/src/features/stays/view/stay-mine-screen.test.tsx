import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { CONTACT_BALANCE_KEY, CONTACT_PACKAGES_KEY, MY_UNLOCKS_KEY } from "../contact-queries";
import type { StayEnquiry, StayVisit } from "../model";
import { StayMineScreen } from "./stay-mine-screen";

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
let mockStatus = "signedIn";
const mockEnquiryPage = jest.fn();
const mockVisitPage = jest.fn();
const mockCancelEnquiry = jest.fn();
const mockCancelVisit = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock("@vsolve/mobile-core", () => ({
  useAppStoreShop: () => ({ active: false, isLoading: false, isError: false, find: () => undefined }),
  getApiClient: () => ({
    GET: async (url: string) => ({
      response: { ok: true, status: 200 },
      data: url.endsWith("/stay-unlocks")
        ? { results: [], next: null }
        : url.includes("contact-packages") || url.endsWith("contact-plans")
          ? []
          : { free_remaining: 2 },
    }),
  }),
  useAuthStore: (selector: (state: { status: string }) => unknown) => selector({ status: mockStatus }),
}));
jest.mock("@/features/session/customer-login-sheet", () => ({ CustomerLoginSheet: () => null }));
jest.mock("../queries", () => ({
  ...jest.requireActual("../queries"),
  fetchMyStayEnquiriesPage: (cursor?: string) => mockEnquiryPage(cursor),
  fetchMyStayVisitsPage: (cursor?: string) => mockVisitPage(cursor),
  cancelStayEnquiry: (id: string) => mockCancelEnquiry(id),
  cancelStayVisit: (id: string) => mockCancelVisit(id),
}));

function enquiry(id: string, overrides: Partial<StayEnquiry> = {}): StayEnquiry {
  return {
    id,
    property: "prop-1",
    property_title: `Stay ${id}`,
    property_slug: "green-villa",
    unit_name: "Double sharing",
    status: "SUBMITTED",
    check_in: "2026-12-20",
    check_out: "2027-01-20",
    stay_length: 1,
    price_period: "MONTH",
    total_quote_paise: 900_000,
    guest_count: 1,
    created_at: "2026-12-10T08:00:00Z",
    host_name: "Ramesh Rao",
    host_phone: "",
    ...overrides,
  } as StayEnquiry;
}

function visit(id: string, overrides: Partial<StayVisit> = {}): StayVisit {
  return {
    id,
    property: "prop-1",
    property_title: `Visit ${id}`,
    property_slug: "green-villa",
    unit_name: "Double sharing",
    visit_date: "2026-12-14",
    start_time: "10:00:00",
    end_time: "12:00:00",
    status: "REQUESTED",
    reason_text: "",
    booked_at: null,
    host_name: "Ramesh Rao",
    host_phone: "",
    created_at: "2026-12-10T08:00:00Z",
    ...overrides,
  } as StayVisit;
}

const page = <T,>(results: T[], next: string | null = null) => ({ next, previous: null, results });

let client: QueryClient;

async function renderScreen() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <QueryClientProvider client={client}>
      <StayMineScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockPush.mockReset();
  mockParams = {tab:"enquiries"};
  mockStatus = "signedIn";
  mockEnquiryPage.mockReset().mockResolvedValue(page([enquiry("e1")]));
  mockVisitPage.mockReset().mockResolvedValue(page([visit("v1")]));
  mockCancelEnquiry.mockReset();
  mockCancelVisit.mockReset();
});
afterEach(() => client.clear());

describe("StayMineScreen", () => {
  it("opens Unlocked first and still offers Enquiries and Visits", async () => {
    mockParams={};
    await renderScreen();
    expect(screen.getByRole("tab",{name:"Unlocked",selected:true})).toBeTruthy();
    expect(await screen.findByText("No unlocked owners yet")).toBeTruthy();
    expect(screen.getByText("2 free contacts left")).toBeTruthy();
    const visibleText = screen.getAllByText(/Your contact packages|2 free contacts left/);
    expect(visibleText.map((node) => node.props.children)).toEqual(["Your contact packages", "2 free contacts left"]);
    expect(mockEnquiryPage).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("tab",{name:"Enquiries"}));
    expect(screen.getByText("My stays")).toBeTruthy();
    expect(screen.getByText("Browse stays")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Enquiries" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Visits" })).toBeTruthy();
    expect(screen.queryByText(/Reservations/)).toBeNull();
    await screen.findByText("Stay e1");
  });

  it("refreshes the packages, balance and unlocked owners together", async () => {
    mockParams = {};
    await renderScreen();
    await screen.findByText("No unlocked owners yet");
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const [control] = screen.container.queryAll((node) => node.type === "RCTRefreshControl");
    await fireEvent(control, "refresh");
    for (const queryKey of [CONTACT_PACKAGES_KEY, CONTACT_BALANCE_KEY, MY_UNLOCKS_KEY]) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey });
    }
  });

  it("Browse stays opens the stays list", async () => {
    await renderScreen();
    await fireEvent.press(screen.getByText("Browse stays"));
    expect(mockPush).toHaveBeenCalledWith("/stays");
  });

  it("starts on Enquiries and loads Visits only when that tab is opened", async () => {
    await renderScreen();
    await screen.findByText("Stay e1");
    expect(mockVisitPage).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("tab", { name: "Visits" }));
    await screen.findByText("Visit v1");
    expect(screen.queryByText("Stay e1")).toBeNull();
    await fireEvent.press(screen.getByRole("tab", { name: "Enquiries" }));
    await screen.findByText("Stay e1");
  });

  it("opens on Visits from a ?tab=visits link", async () => {
    mockParams = { tab: "visits" };
    await renderScreen();
    await screen.findByText("Visit v1");
    expect(mockEnquiryPage).not.toHaveBeenCalled();
  });

  it("signed out: asks the guest to sign in and loads nothing", async () => {
    mockStatus = "signedOut";
    await renderScreen();
    expect(screen.getByText("Sign in to see your stays")).toBeTruthy();
    expect(screen.getByText("Your unlocked owners, enquiries and visits appear here.")).toBeTruthy();
    expect(mockEnquiryPage).not.toHaveBeenCalled();
    expect(mockVisitPage).not.toHaveBeenCalled();
  });

  it("while the session is still being checked, shows no sign-in card", async () => {
    mockStatus = "loading";
    await renderScreen();
    expect(screen.queryByText("Sign in to see your stays")).toBeNull();
    expect(mockEnquiryPage).not.toHaveBeenCalled();
  });

  it("empty Enquiries and empty Visits have their own wording", async () => {
    mockEnquiryPage.mockResolvedValue(page([]));
    mockVisitPage.mockResolvedValue(page([]));
    await renderScreen();
    await screen.findByText("No enquiries yet");
    expect(screen.getByText("Find a room and contact its owner.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("tab", { name: "Visits" }));
    await screen.findByText("No visits yet");
  });

  it("shows an error with Retry, and Retry loads again", async () => {
    mockEnquiryPage.mockRejectedValueOnce(new Error("Boom")).mockResolvedValue(page([enquiry("e1")]));
    await renderScreen();
    await screen.findByText("Could not load your stays");
    await fireEvent.press(screen.getByText("Retry"));
    await screen.findByText("Stay e1");
  });

  it("Show more appears only when there is another page, and adds the next page", async () => {
    mockEnquiryPage
      .mockResolvedValueOnce(page([enquiry("e1")], "https://api.test/me/stay-enquiries?cursor=abc"))
      .mockResolvedValueOnce(page([enquiry("e2")]));
    await renderScreen();
    await screen.findByText("Stay e1");
    await fireEvent.press(screen.getByText("Show more"));
    await screen.findByText("Stay e2");
    expect(screen.getByText("Stay e1")).toBeTruthy();
    expect(mockEnquiryPage).toHaveBeenLastCalledWith("abc");
    expect(screen.queryByText("Show more")).toBeNull();
  });

  it("has no Show more on a single page", async () => {
    await renderScreen();
    await screen.findByText("Stay e1");
    expect(screen.queryByText("Show more")).toBeNull();
  });

  it("Visits paginate the same way", async () => {
    mockVisitPage
      .mockResolvedValueOnce(page([visit("v1")], "https://api.test/me/stay-visits?cursor=xyz"))
      .mockResolvedValueOnce(page([visit("v2")]));
    await renderScreen();
    await fireEvent.press(screen.getByRole("tab", { name: "Visits" }));
    await screen.findByText("Visit v1");
    await fireEvent.press(screen.getByText("Show more"));
    await screen.findByText("Visit v2");
    expect(mockVisitPage).toHaveBeenLastCalledWith("xyz");
  });

  it("withdrawing an enquiry refreshes the list", async () => {
    let status: StayEnquiry["status"] = "SUBMITTED";
    mockEnquiryPage.mockImplementation(async () => page([enquiry("e1", { status })]));
    mockCancelEnquiry.mockImplementation(async () => {
      status = "WITHDRAWN";
      return {};
    });
    await renderScreen();
    await screen.findByText("Sent · The host will call you");
    await fireEvent.press(screen.getByText("Withdraw"));
    await fireEvent.press(screen.getAllByText("Withdraw").at(-1)!);
    await screen.findByText("Withdrawn");
    expect(mockCancelEnquiry).toHaveBeenCalledWith("e1");
    expect(mockEnquiryPage).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Withdraw")).toBeNull();
  });

  it("cancelling a visit refreshes the list", async () => {
    let status: StayVisit["status"] = "REQUESTED";
    mockVisitPage.mockImplementation(async () => page([visit("v1", { status })]));
    mockCancelVisit.mockImplementation(async () => {
      status = "CANCELLED";
      return {};
    });
    await renderScreen();
    await fireEvent.press(screen.getByRole("tab", { name: "Visits" }));
    await screen.findByText("Waiting for the owner");
    await fireEvent.press(screen.getByText("Cancel visit"));
    await fireEvent.press(screen.getAllByText("Cancel visit").at(-1)!);
    await screen.findByText("Cancelled");
    expect(mockCancelVisit).toHaveBeenCalledWith("v1");
    await waitFor(() => expect(mockVisitPage).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Cancel visit")).toBeNull();
  });
});
