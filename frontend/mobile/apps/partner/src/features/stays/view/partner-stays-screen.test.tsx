import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { fetchPartnerStayProperties, fetchPartnerStayReservations, approveStayReservation } from "../queries";
import { PartnerStaysScreen } from "./partner-stays-screen";

let mockParams: {tab?: string} = {};
const mockPush = jest.fn();
const mockReplace = jest.fn();
const clients: QueryClient[] = [];
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter, useLocalSearchParams:()=>mockParams,
  useFocusEffect: (effect: () => void) => jest.requireActual("react").useEffect(effect, [effect]),
}));
const mockRouter = { push: (...args: unknown[]) => mockPush(...args), replace: (...args: unknown[]) => mockReplace(...args) };
jest.mock("../queries", () => ({
  approveStayReservation: jest.fn().mockResolvedValue({}),
  fetchPartnerStayBookingsPage:jest.fn().mockResolvedValue({results:[],next:null}),
  fetchPartnerStayProperties: jest.fn().mockResolvedValue([
    { id: "p1", title: "Lakeview", listing_status: "LIVE", moderation_status: "APPROVED", units: [], media: [] },
  ]),
  fetchPartnerStaySummary: jest.fn().mockResolvedValue({
    total_properties: 1, total_rooms: 0, available_rooms: 0, review_count: 0,
    average_rating: null, new_enquiries: 2, pending_visits: 1,
  }),
  fetchPartnerStayReservations: jest.fn().mockResolvedValue({results: [], next: null}),
  fetchStayTaxonomy: jest.fn().mockResolvedValue([]),
}));
jest.mock("./visiting-hours-sheet", () => ({ VisitingHoursSheet: () => null }));
jest.mock("./stay-reservation-detail-sheet", () => ({ StayReservationDetailSheet: () => null }));

async function mount(initialTab?: "bookings") {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
  clients.push(client);
  await render(
    <QueryClientProvider client={client}>
      <PartnerStaysScreen initialTab={initialTab} />
    </QueryClientProvider>,
  );
}

afterEach(async () => {
  await cleanup();
  clients.splice(0).forEach((client) => client.clear());
});
beforeEach(() => { mockParams = {}; mockPush.mockClear(); mockReplace.mockClear(); });

it("sends the tabs and the pills to the enquiry and visit pages", async () => {
  await mount();
  await fireEvent.press(await screen.findByText("2 new enquiries to call"));
  expect(mockPush).toHaveBeenLastCalledWith("/stays/enquiries");
  await fireEvent.press(screen.getByText("1 visit request to answer"));
  expect(mockPush).toHaveBeenLastCalledWith("/stays/visits");
  await fireEvent.press(screen.getByText("Enquiries"));
  expect(mockPush).toHaveBeenLastCalledWith("/stays/enquiries");
});

it("gives bookings its own heading instead of the dashboard's", async () => {
  await mount("bookings");
  expect(await screen.findByText("Current and upcoming")).toBeTruthy();
  expect(screen.getByText("Past stays")).toBeTruthy();
  expect(screen.queryByText("Paid online reservations")).toBeNull();
  expect(screen.getByRole("header",{name:"Bookings"})).toBeTruthy();
  expect(screen.getByRole("tab",{name:"Bookings",selected:true})).toBeTruthy();
  expect(screen.queryByText("Your stays dashboard")).toBeNull();
  expect(screen.queryByText("Add a property")).toBeNull();
  await fireEvent.press(screen.getByText("Properties"));
  expect(mockPush).toHaveBeenLastCalledWith("/stays");
});

it("opens the add-property pages from the button", async () => {
  await mount();
  await fireEvent.press(await screen.findByText("Add a property"));
  expect(mockPush).toHaveBeenCalledWith("/stays/new");
});

it("sends a host with no properties straight to adding one", async () => {
  jest.mocked(fetchPartnerStayProperties).mockResolvedValueOnce([]);
  await mount();
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/stays/new"));
});

it("honours a dashboard tab for hosts who have no properties yet", async () => {
  mockParams = { tab: "properties" };
  jest.mocked(fetchPartnerStayProperties).mockResolvedValueOnce([]);
  await mount();
  expect(await screen.findByText("No stay properties listed yet")).toBeTruthy();
  expect(screen.getByRole("tab", { name: "Plan & featured" })).toBeTruthy();
  expect(screen.getByRole("tab", { name: "Payments" })).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
});

it("shows paid reservations from cursor pages and sends the selected approval decision", async () => {
  const row = {
    id: "online", property: "p1", property_title: "Lakeview", unit: "u1", unit_name: "Twin",
    guest_name: "Nina", customer_name: "Customer", customer_phone: "", customer: "c", status: "AWAITING_APPROVAL",
    check_in: "2027-02-10", check_out: "2027-02-12", created_at: "2027-02-01T00:00:00Z",
    space_label: "", room_number: "", floor: "",
  } as const;
  jest.mocked(fetchPartnerStayReservations)
    .mockResolvedValueOnce({results: [row], next: "https://example.test/?cursor=more", previous: null})
    .mockResolvedValueOnce({results: [{...row, id: "next", guest_name: "Sara", status: "CONFIRMED"}], next: null, previous: null});
  await mount("bookings");
  expect(await screen.findByText("Nina")).toBeTruthy();
  await fireEvent.press(screen.getByText("Load more"));
  expect(await screen.findByText("Sara")).toBeTruthy();
  expect(fetchPartnerStayReservations).toHaveBeenCalledWith("more");
  await fireEvent.press(screen.getByText("Accept"));
  await waitFor(() => expect(approveStayReservation).toHaveBeenCalledWith("online", "accept"));
});
