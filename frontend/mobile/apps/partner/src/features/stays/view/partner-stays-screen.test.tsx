import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { fetchPartnerStayProperties } from "../queries";
import { PartnerStaysScreen } from "./partner-stays-screen";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const clients: QueryClient[] = [];
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useFocusEffect: (effect: () => void) => jest.requireActual("react").useEffect(effect, [effect]),
}));
const mockRouter = { push: (...args: unknown[]) => mockPush(...args), replace: (...args: unknown[]) => mockReplace(...args) };
jest.mock("../queries", () => ({
  fetchPartnerStayProperties: jest.fn().mockResolvedValue([
    { id: "p1", title: "Lakeview", listing_status: "LIVE", moderation_status: "APPROVED", units: [], media: [] },
  ]),
  fetchPartnerStaySummary: jest.fn().mockResolvedValue({
    total_properties: 1, total_rooms: 0, available_rooms: 0, review_count: 0,
    average_rating: null, new_enquiries: 2, pending_visits: 1,
  }),
  fetchPartnerStayReservations: jest.fn().mockResolvedValue([]),
}));
jest.mock("./property-sheet", () => ({ PropertySheet: () => null }));
jest.mock("./visiting-hours-sheet", () => ({ VisitingHoursSheet: () => null }));
jest.mock("./stay-reservation-detail-sheet", () => ({ StayReservationDetailSheet: () => null }));

async function mount(initialTab?: "bookings") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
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
beforeEach(() => { mockPush.mockClear(); mockReplace.mockClear(); });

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
  expect(await screen.findByText("No paid reservations yet")).toBeTruthy();
  expect(screen.getByText("Bookings")).toBeTruthy();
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
