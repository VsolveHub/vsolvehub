import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import { StayVisitsWorkspace } from "./stay-visits-workspace";

const mockPush = jest.fn();
const mockFetch = jest.fn();
const mockUpdate = jest.fn();
const mockBook = jest.fn();
const mockProperties = jest.fn();
const clients: QueryClient[] = [];
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn() }));
jest.mock("../stay-visits-queries", () => ({ ...jest.requireActual("../stay-visits-queries"), fetchVisitsPage: (status: string, cursor?: string) => mockFetch(status, cursor), updateVisit: (...args: unknown[]) => mockUpdate(...args), bookVisitRoom: (...args: unknown[]) => mockBook(...args) }));
jest.mock("../room-management-queries", () => ({ roomsKey: ["partner-stays", "properties"], fetchRoomProperties: () => mockProperties() }));
const row = { id: "visit-1", property: "property-1", unit: "unit-1", customer_name: "Rajesh", customer_phone: "+919900000001", property_title: "Lakeview", unit_name: "Single Room", visit_date: "2026-12-08", start_time: "17:00:00", end_time: "18:00:00", status: "REQUESTED", message: "Please show the balcony", reason_text: "" };
async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  await render(<QueryClientProvider client={client}><StayVisitsWorkspace /></QueryClientProvider>);
}
afterEach(async () => { await cleanup(); clients.splice(0).forEach(client => client.clear()); });
beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockResolvedValue({ results: [row], next: null });
  mockUpdate.mockResolvedValue({}); mockBook.mockResolvedValue({});
  mockProperties.mockResolvedValue([{ id: "property-1", price_period:"MONTH", units: [{ id: "unit-2", name: "Deluxe", rooms: [{ id: "room-2", number: "202", status: "AVAILABLE" }] }, { id: "unit-1", name: "Single Room", rooms: [{ id: "room-1", number: "101", status: "AVAILABLE" }, { id: "booked-room", number: "102", status: "BOOKED" }] }] }]);
});
it("shows the website's compact empty state without dashboard controls", async () => {
  mockFetch.mockResolvedValue({ results: [], next: null }); await mount();
  expect(await screen.findByText("No visit requests to answer")).toBeTruthy();
  expect(screen.getByText("When a guest schedules a visit it appears here with their number.")).toBeTruthy();
  expect(screen.getByText("Visit requests")).toBeTruthy();
  expect(screen.queryByText("Add property")).toBeNull(); expect(screen.queryByText("Your stays dashboard")).toBeNull();
  await fireEvent.press(screen.getByText("Properties")); expect(mockPush).toHaveBeenCalledWith("/stays");
});
it("shows loading before enquiries arrive", async () => {
  mockFetch.mockReturnValue(new Promise(() => {})); await mount();
  expect(screen.getByText("Loading…")).toBeTruthy(); expect(screen.queryByText("No visit requests to answer")).toBeNull();
});
it("shows query failures instead of an empty state", async () => {
  mockFetch.mockRejectedValue(new Error("Visits unavailable")); await mount();
  expect(await screen.findByText("Visits unavailable")).toBeTruthy(); expect(screen.queryByText("No visit requests to answer")).toBeNull();
});
it("renders slot groups, real tab counts and functioning calls", async () => {
  const call = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  try {
    await mount(); expect(await screen.findByText("Rajesh")).toBeTruthy();
    expect(screen.getByText(/5 PM.*6 PM/)).toBeTruthy(); expect(screen.getByText("To answer (1)")).toBeTruthy();
    expect(screen.getByText(/Please show the balcony/)).toBeTruthy();
    await fireEvent.press(screen.getByText("Call")); expect(call).toHaveBeenCalledWith("tel:+919900000001");
    await fireEvent.press(screen.getByText("Accept")); await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith("visit-1", "accept"));
  } finally { call.mockRestore(); }
});
it("sends decline only after confirmation with optional reason and trimmed note", async () => {
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByText("Decline"));
  expect(mockUpdate).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Other"));
  await fireEvent.changeText(screen.getByLabelText(/Note for the guest/), "  Please choose another day  ");
  await fireEvent.press(screen.getByText("Decline visit"));
  await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith("visit-1", "decline", "OTHER", "Please choose another day"));
  await waitFor(() => expect(screen.queryByText("Decline this visit?")).toBeNull());
});
it("requests the correct closed statuses", async () => {
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByText("Closed"));
  await waitFor(() => expect(mockFetch).toHaveBeenCalledWith("DECLINED,CANCELLED,EXPIRED,COMPLETED,NO_SHOW", undefined));
});
it("books the requested type's room with its visit ID after confirmation", async () => {
  mockFetch.mockImplementation(async (status: string) => ({ results: status === "ACCEPTED" ? [{ ...row, status: "ACCEPTED" }] : [], next: null }));
  await mount(); await screen.findByText("Accepted (1)"); await fireEvent.press(screen.getByText("Accepted (1)"));
  await screen.findByText("Rajesh"); await fireEvent.press(screen.getByText("Mark as Booked"));
  expect(mockBook).not.toHaveBeenCalled(); expect(await screen.findByText("101 · Single Room")).toBeTruthy();
  await fireEvent.press(screen.getByText(/Yes.*Mark Room Booked/));
  await waitFor(() => expect(mockBook).toHaveBeenCalledWith("room-1", "visit-1",{room_id:"room-1",bed:null,check_in:expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),check_out:null}));
  await waitFor(() => expect(screen.queryByText("Booking confirmed?")).toBeNull());
});
it("opens Bookings instead of letting the host book a converted visit twice", async () => {
  mockFetch.mockResolvedValue({
    results: [{ ...row, status: "ACCEPTED", booked_at: "2026-12-08T10:30:00Z", message: "" }],
    next: null,
  });
  await mount();
  expect(await screen.findByText("Booked")).toBeTruthy();
  expect(screen.queryByText("Mark as Booked")).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Bookings" }));
  expect(mockPush).toHaveBeenCalledWith("/stays/bookings");
});
it("disables room confirmation when every room is booked", async () => {
  mockProperties.mockResolvedValue([{ id: "property-1", units: [] }]);
  mockFetch.mockResolvedValue({ results: [{ ...row, status: "ACCEPTED" }], next: null });
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByText("Mark as Booked"));
  await fireEvent.press(screen.getByText(/Yes.*Mark Room Booked/)); expect(mockBook).not.toHaveBeenCalled();
});
it("retains the confirmation and exposes server mutation failures", async () => {
  mockUpdate.mockRejectedValue(new Error("Visit no longer pending"));
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByText("Decline"));
  await fireEvent.press(screen.getByText("Decline visit"));
  expect((await screen.findAllByText("Visit no longer pending")).length).toBeGreaterThan(0);
  expect(screen.getByText("Decline this visit?")).toBeTruthy();
});
it("appends cursor pages without dropping existing slot groups", async () => {
  mockFetch.mockImplementation(async (_status: string, cursor?: string) => cursor ? { results: [{ ...row, id: "visit-2", customer_name: "Priya", start_time: "19:00:00" }], next: null } : { results: [row], next: "http://localhost/api/v1/partner/stays/visits?cursor=page2" });
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByText("Load more"));
  expect(await screen.findByText("Priya")).toBeTruthy(); expect(screen.getByText("Rajesh")).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledWith("REQUESTED", "page2");
});
