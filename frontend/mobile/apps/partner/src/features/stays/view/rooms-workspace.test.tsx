import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { View } from "react-native";
import { RoomsWorkspace } from "./rooms-workspace";
import { roomsKey, type StayProperty } from "../room-management-queries";

const mockPush = jest.fn();
const mockFetch = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, replace: mockPush }), useLocalSearchParams: () => ({ propertyId: "property" }) }));
jest.mock("../room-management-queries", () => ({ ...jest.requireActual("../room-management-queries"), fetchRoomProperties: () => mockFetch() }));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn() }));
jest.mock("../queries", () => ({ fetchStayTaxonomy: async () => [] }));
jest.mock("./configuration-editor", () => ({ ConfigurationEditor: () => null }));
jest.mock("./room-management-sheets", () => ({ FloorManager: () => null, RoomEditor: () => null }));

function mount(property?: StayProperty) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  client.setQueryData(["partner-stays", "taxonomy"], []);
  if (property) client.setQueryData(roomsKey, [property]);
  return render(<QueryClientProvider client={client}><View style={{ flex: 1 }}><RoomsWorkspace /></View></QueryClientProvider>);
}
beforeEach(() => jest.clearAllMocks());
it("shows loading before properties arrive", async () => {
  mockFetch.mockReturnValue(new Promise(() => {}));
  await mount();
  expect(screen.queryByText("Rooms & availability")).toBeNull();
  expect(screen.queryByText("Property not found")).toBeNull();
});
it("shows an actionable error when the property request fails", async () => {
  mockFetch.mockRejectedValue(new Error("Connection unavailable"));
  await mount();
  expect(await screen.findByText("Connection unavailable")).toBeTruthy();
  expect(screen.getByText("Try again")).toBeTruthy();
});
it("opens the dedicated room editor from the empty rooms page", async () => {
  await mount({ id: "property", title: "Lakeview", location_text: "Hyderabad", units: [], managed_floors: [] } as unknown as StayProperty);
  expect(screen.getByRole("header", { name: "Rooms & availability" })).toBeTruthy();
  expect(screen.getByText("Add your first room type.")).toBeTruthy();
  expect(screen.getByText("Your property is ready")).toBeTruthy();
  const adders = screen.getAllByText("Add room type");
  await fireEvent.press(adders[adders.length - 1]!);
  expect(mockPush).toHaveBeenCalledWith("/stays/properties/property/rooms/new");
});
