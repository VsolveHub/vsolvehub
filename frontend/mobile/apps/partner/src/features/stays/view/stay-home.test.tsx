import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { StayHome } from "./stay-home";

const mockPush = jest.fn();
const mockSummary = jest.fn();
const mockPerformance = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: jest.fn(),
  useAppStoreShop: () => ({ active: false, isLoading: false, isError: false, find: () => undefined }),
}));
jest.mock("../../earnings/queries", () => ({ usePartnerPerformance: () => ({ data: mockPerformance(), refetch: jest.fn(), isRefetching: false }) }));
jest.mock("../stay-home-queries", () => ({ fetchStayHomeSummary: () => mockSummary(), fetchStayHomeEnquiries: async () => [], fetchStayHomeVisits: async () => [], fetchStayHomeReservations: async () => [] }));

const summary = { total_properties: 5, live_properties: 4, total_rooms: 6, available_rooms: 6, booked_rooms: 0, review_count: 2, average_rating: 5 };
async function mount(options: { loaded?: boolean; enquiries?: unknown[]; reservations?: unknown[] } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } });
  if (options.loaded) client.setQueryData(["partner-stays", "summary"], summary);
  client.setQueryData(["partner-stays", "enquiries", "home"], options.enquiries ?? []);
  client.setQueryData(["partner-stays", "visits", "home"], []);
  client.setQueryData(["partner-stays", "reservations", "home"], options.reservations ?? []);
  await render(<QueryClientProvider client={client}><StayHome /></QueryClientProvider>);
}
beforeEach(() => {
  jest.clearAllMocks();
  mockPerformance.mockReturnValue({ today_net_paise: 0, today_jobs: 0, month_net_paise: 0, month_jobs: 0, average_monthly_net_paise: 0 });
});
it("shows the missing earnings state for an incomplete performance response", async () => {
  mockPerformance.mockReturnValue({});
  await mount({ loaded: true });
  expect(screen.getByText("—")).toBeTruthy();
  expect(screen.queryByText("This month")).toBeNull();
  expect(screen.queryByText(/NaN|undefined jobs/)).toBeNull();
});
it("shows the website's loading state instead of invented room counts", async () => {
  mockSummary.mockReturnValue(new Promise(() => {}));
  await mount();
  expect(screen.getByText("Loading your stays…")).toBeTruthy();
  expect(screen.queryByText("Rooms free")).toBeNull();
});
it("shows query failures instead of empty Home sections", async () => {
  mockSummary.mockRejectedValue(new Error("Connection unavailable"));
  await mount();
  expect(await screen.findByText("Connection unavailable")).toBeTruthy();
  expect(screen.queryByText("No visits today.")).toBeNull();
});
it("uses actual live-property counts and preserves Home navigation", async () => {
  await mount({ loaded: true });
  expect(screen.getByText("4 of 5 properties live")).toBeTruthy();
  expect(screen.getByText("★ 5 average")).toBeTruthy();
  expect(screen.getByText("No visits today.")).toBeTruthy();
  await fireEvent.press(screen.getByText("Manage rooms"));
  expect(mockPush).toHaveBeenCalledWith("/stays");
  await fireEvent.press(screen.getByText("Enquiries"));
  expect(mockPush).toHaveBeenCalledWith("/stays/enquiries");
  await fireEvent.press(screen.getByText("Visits"));
  expect(mockPush).toHaveBeenCalledWith("/stays/visits");
  expect(screen.queryByText("Bookings")).toBeNull();
});
it("shows five callback previews with an All link and functional calls", async () => {
  const call = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  try {
    await mount({ loaded: true, enquiries: Array.from({ length: 7 }, (_, index) => ({ id: `enquiry-${index}`, status: "SUBMITTED", customer_name: `Guest ${index}`, customer_phone: "+919900000001", property_title: "Lakeview", unit_name: "Single Room", check_in: "2026-12-08", guest_count: 1 })) });
    expect(screen.getByText("Guest 4")).toBeTruthy(); expect(screen.queryByText("Guest 5")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Call Guest 0"));
    expect(call).toHaveBeenCalledWith("tel:+919900000001");
    await fireEvent.press(screen.getByText("All enquiries →"));
    expect(mockPush).toHaveBeenCalledWith("/stays/enquiries");
  } finally { call.mockRestore(); }
});
