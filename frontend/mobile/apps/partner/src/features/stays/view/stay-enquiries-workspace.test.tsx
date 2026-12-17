import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking } from "react-native";
import { StayEnquiriesWorkspace } from "./stay-enquiries-workspace";

const mockReplace = jest.fn(); const mockPush = jest.fn(); const mockFetch = jest.fn(); const mockConfirm = jest.fn(); const mockRespond = jest.fn();
const clients: QueryClient[] = [];
let mockParams: { status?: string } = {};
jest.mock("expo-router", () => ({ useRouter: () => ({ replace: mockReplace, push: mockPush }), useLocalSearchParams: () => mockParams }));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn() }));
jest.mock("../stay-enquiries-queries", () => ({ ...jest.requireActual("../stay-enquiries-queries"), fetchEnquiriesPage: (status: string, cursor?: string) => mockFetch(status, cursor) }));
const mockBookings=jest.fn();
jest.mock("../queries", () => ({ fetchPartnerStayBookingsPage:(...args:unknown[])=>mockBookings(...args),fetchPartnerStayProperties:async()=>[], confirmPartnerStayEnquiry: (...args: unknown[]) => mockConfirm(...args), respondPartnerStayEnquiry: (...args: unknown[]) => mockRespond(...args), cancelPartnerStayEnquiry: jest.fn() }));
jest.mock("../room-management-queries", () => ({ roomsKey: ["partner-stays", "properties"], fetchRoomProperties: async () => [{ id: "property-1", units: [{ id: "unit-2", name: "Deluxe", rooms: [{ id: "room-2", number: "202", status: "AVAILABLE" }] }, { id: "unit-1", name: "Single Room", rooms: [{ id: "room-1", number: "101", status: "AVAILABLE" }, { id: "room-booked", number: "102", status: "BOOKED" }] }] }] }));
const row = { id: "enquiry-1", property: "property-1", unit: "unit-1", customer_name: "Rajesh", customer_phone: "+919900000001", property_title: "Lakeview", unit_name: "Single Room", check_in: "2026-12-08", created_at: "2026-12-07T12:00:00Z", status: "SUBMITTED", price_period: "MONTH", stay_length: 1, guest_count: 1 };
async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  await render(<QueryClientProvider client={client}><StayEnquiriesWorkspace /></QueryClientProvider>);
}
afterEach(async () => { await cleanup(); clients.splice(0).forEach(client => client.clear()); });
beforeEach(() => { jest.clearAllMocks(); mockParams = {}; mockFetch.mockResolvedValue({ results: [row], next: null }); mockConfirm.mockResolvedValue({}); mockRespond.mockResolvedValue({}); });
it("renders the website's loading and error states", async () => {
  mockFetch.mockRejectedValue(new Error("Connection unavailable")); await mount();
  expect(await screen.findByText("Connection unavailable")).toBeTruthy();
  expect(screen.queryByText("No enquiries to call.")).toBeNull();
});
it("shows loading without invented enquiries", async () => {
  mockFetch.mockReturnValue(new Promise(() => {})); await mount();
  expect(screen.getByText("Loading…")).toBeTruthy(); expect(screen.queryByText("Rajesh")).toBeNull();
});
it("matches the website list content, open count and direct call action", async () => {
  const call = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  try {
    await mount(); expect(await screen.findByText("Rajesh")).toBeTruthy();
    expect(screen.getByText("To call (1)")).toBeTruthy(); expect(screen.getByText("New")).toBeTruthy();
    expect(screen.getByText("From 08/12/2026 · 1 month · 1 guest")).toBeTruthy();
    await fireEvent.press(screen.getByText("Call")); expect(call).toHaveBeenCalledWith("tel:+919900000001");
    await fireEvent.press(screen.getByText("Visits")); expect(mockPush).toHaveBeenCalledWith("/stays/visits");
  } finally { call.mockRestore(); }
});
it("selects the preferred unit's available room and confirms only after consent", async () => {
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByRole("button", { name: "Booked" }));
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(await screen.findByText("101 · Single Room")).toBeTruthy();
  await fireEvent.press(screen.getByText(/Yes.*Mark Room Booked/));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledWith("enquiry-1",{room_id:"room-1",bed:null,check_in:"2026-12-08",check_out:null}));
});
it("requires confirmation before declining and trims the note", async () => {
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByText("Not available"));
  expect(mockRespond).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByPlaceholderText("e.g. Fully occupied till the 20th."), "  Already booked  ");
  await fireEvent.press(screen.getByText("Tell the guest"));
  await waitFor(() => expect(mockRespond).toHaveBeenCalledWith("enquiry-1", "Already booked", true));
});
it("reads the server status filter from the route and changes tabs", async () => {
  mockParams = { status: "CLOSED" }; await mount(); await screen.findByText("Rajesh");
  expect(mockFetch).toHaveBeenCalledWith("DECLINED,WITHDRAWN,EXPIRED,CANCELLED,COMPLETED,NO_SHOW", undefined);
  await fireEvent.press(screen.getByText("All")); expect(mockReplace).toHaveBeenCalledWith({ pathname: "/stays/enquiries", params: { status: "ALL" } });
});
it("loads the next cursor without losing the first enquiry", async () => {
  mockFetch.mockImplementation(async (_status: string, cursor?: string) => cursor ? { results: [{ ...row, id: "enquiry-2", customer_name: "Priya" }], next: null } : { results: [row], next: "http://localhost/api/v1/partner/stays/enquiries?cursor=page2" });
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByText("Load more"));
  expect(await screen.findByText("Priya")).toBeTruthy(); expect(screen.getByText("Rajesh")).toBeTruthy();
  expect(mockFetch).toHaveBeenCalledWith("SUBMITTED,RESPONDED", "page2");
});
it("opens the details panel from the card and books the actual preferred room", async () => {
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByText("Rajesh"));
  expect(screen.getByText("Wants to stay")).toBeTruthy(); expect(screen.getByText("Enquiry received")).toBeTruthy();
  await fireEvent.press(screen.getByText("Mark as Booked"));
  expect(await screen.findByText("101 · Single Room")).toBeTruthy();
  await fireEvent.press(screen.getByText(/Yes.*Mark Room Booked/));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledWith("enquiry-1",{room_id:"room-1",bed:null,check_in:"2026-12-08",check_out:null}));
});
it("keeps confirmation open and displays mutation failures", async () => {
  mockConfirm.mockRejectedValue(new Error("Room was booked by another partner"));
  await mount(); await screen.findByText("Rajesh"); await fireEvent.press(screen.getByRole("button", { name: "Booked" }));
  await screen.findByText("101 · Single Room"); await fireEvent.press(screen.getByText(/Yes.*Mark Room Booked/));
  expect(await screen.findByText("Room was booked by another partner")).toBeTruthy();
  expect(screen.getByText("Booking confirmed?")).toBeTruthy();
});


it.each([["CONFIRMED","current"],["PAST","past"]])("opens the dated booking list for %s",async(status,tab)=>{
  mockParams={status};
  mockBookings.mockResolvedValue({results:[],next:null});
  await mount();
  await waitFor(()=>expect(mockBookings).toHaveBeenCalledWith(undefined,tab));
  expect(screen.queryByText("Rajesh")).toBeNull();
});
