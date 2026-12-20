import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { ConfigurationEditor } from "./configuration-editor";
import { FloorManager, RoomEditor } from "./room-management-sheets";
import type { StayProperty } from "../room-management-queries";

const mockPush = jest.fn();
const mockCreate = jest.fn().mockResolvedValue({ id: "configuration" });
const mockSetFloors = jest.fn();
const mockAddRooms = jest.fn().mockResolvedValue([]);
const mockFetch = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, replace: mockPush }), useLocalSearchParams: () => mockParams }));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn() }));
jest.mock("../room-management-queries", () => ({ ...jest.requireActual("../room-management-queries"), createRoomConfiguration: (...args: unknown[]) => mockCreate(...args), setRoomFloors: (...args: unknown[]) => mockSetFloors(...args), addConfigurationRooms: (...args: unknown[]) => mockAddRooms(...args), fetchRoomProperties: () => mockFetch(), refreshRooms: jest.fn().mockResolvedValue(undefined) }));
jest.mock("./configuration-photos", () => ({ RoomPhotos: ({ onChange }: { onChange: (urls: string[]) => void }) => { const { Button } = jest.requireActual("@vsolve/mobile-ui"); return <Button onPress={() => onChange(["https://example.test/room.jpg"])}>Pick fixture photo</Button>; } }));
jest.mock("./rooms-workspace", () => ({ RoomPage: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => <>{children}{footer}</> }));

const property = { id: "property", title: "Lakeview", location_text: "Hyderabad", room_style: "PRIVATE", price_period: "MONTH", units: [], managed_floors: ["Ground"] } as unknown as StayProperty;
function mount(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}
beforeEach(() => {
  mockParams = {};
  jest.clearAllMocks();
});

it("copies the selected sibling's terms and only replaces its photos in the new draft", async () => {
  mockParams = { roomType: "root", copyFrom: "garden" };
  const prices = [{ period: "MONTH", amount_paise: 850000 }, { period: "NIGHT", amount_paise: 55000 }];
  const garden = {
    id: "garden", room_type: "root", name: "Double Sharing", configuration_name: "AC Garden",
    prices, price_basis: "PER_BED", deposit_paise: 700000, custom_features: ["Reading light"],
    attributes: { ac: "AC", facilities: ["Geyser"], size_sqft: 220 },
    media: [{ url: "garden.jpg" }], rooms: [{ number: "201" }],
  };
  const listing = { ...property, room_style: "SHARED", units: [
    { id: "root", name: "Double Sharing", configuration_name: "Economy", max_guests: 2, sharing_count: 2 },
    garden,
  ] } as StayProperty;
  await mount(<ConfigurationEditor property={listing} />);
  expect(screen.getByDisplayValue("AC Garden 2")).toBeTruthy();
  await fireEvent.press(screen.getByText("Pick fixture photo"));
  await fireEvent.press(screen.getByText("Create configuration"));
  await waitFor(() => expect(mockCreate).toHaveBeenCalledWith("property", expect.objectContaining({
    room_type_id: "root", configuration_name: "AC Garden 2", quantity: 0, prices,
    // Geyser is no longer a room checkbox (hot water is a place amenity), so a copy keeps it
    // as one of the room's own features.
    deposit_paise: 700000, price_basis: "PER_BED", custom_features: ["Reading light", "Geyser"],
    attributes: expect.objectContaining({ ac: "AC", facilities: [], size_sqft: 220 }), image_urls: ["https://example.test/room.jpg"],
  })));
  expect(mockAddRooms).not.toHaveBeenCalled();
  expect(garden.media[0]?.url).toBe("garden.jpg");
});
it("creates a room type with selected facilities, explicit price, photos and physical inventory", async () => {
  await mount(<ConfigurationEditor property={property} />);
  await fireEvent.press(screen.getAllByText("Other")[0]!);
  await fireEvent.changeText(screen.getByLabelText(/^Custom room type/), "Garden suite");
  await fireEvent.changeText(screen.getByLabelText(/^Maximum guests per room/), "2");
  await fireEvent.press(screen.getByLabelText("Cooling: AC"));
  await fireEvent.press(screen.getByLabelText("Balcony: Private"));
  await fireEvent.changeText(screen.getByLabelText("Price in rupees"), "9500");
  await fireEvent.changeText(screen.getByLabelText(/^Room numbers/), "101, 102");
  await fireEvent.press(screen.getByText("Pick fixture photo"));
  await fireEvent.press(screen.getByText("Create room type"));
  // The type is created empty; the rooms follow in their own request (proposal 0032).
  await waitFor(() => expect(mockAddRooms).toHaveBeenCalledWith("configuration", { floor: "Ground", numbers: ["101", "102"] }));
  expect(mockCreate).toHaveBeenCalledWith("property", expect.objectContaining({ name: "Garden suite", configuration_name: "AC · private balcony", nightly_rate_paise: 950000, prices: [{ period: "MONTH", amount_paise: 950000 }], price_basis: "PER_ROOM", max_guests: 2, quantity: 0, attributes: expect.objectContaining({ ac: "AC", balcony: "Private" }), image_urls: ["https://example.test/room.jpg"] }));
  expect(mockPush).toHaveBeenCalledWith("/stays/properties/property/rooms");
});
it("adds only the missing rooms when a failed save is retried", async () => {
  mockAddRooms.mockRejectedValueOnce(new Error("Network lost"));
  // The server kept the first room although its reply never arrived.
  mockFetch.mockResolvedValue([{ ...property, units: [{ id: "configuration", rooms: [{ number: "101", floor: "Ground" }] }] }]);
  await mount(<ConfigurationEditor property={property} />);
  await fireEvent.press(screen.getAllByText("Other")[0]!);
  await fireEvent.changeText(screen.getByLabelText(/^Custom room type/), "Garden suite");
  await fireEvent.changeText(screen.getByLabelText("Price in rupees"), "9500");
  await fireEvent.changeText(screen.getByLabelText(/^Room numbers/), "101, 102");
  await fireEvent.press(screen.getByText("Pick fixture photo"));
  await fireEvent.press(screen.getByText("Create room type"));
  await waitFor(() => expect(mockAddRooms).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByText("Create room type"));
  await waitFor(() => expect(mockAddRooms).toHaveBeenLastCalledWith("configuration", { floor: "Ground", numbers: ["102"] }));
  expect(mockCreate).toHaveBeenCalledTimes(1);
});
it("does not submit a room without a selected type", async () => {
  await mount(<ConfigurationEditor property={property} />);
  await fireEvent.press(screen.getByText("Create room type"));
  expect(await screen.findByText("Select a room type, or choose Other and enter a name.")).toBeTruthy();
  expect(mockCreate).not.toHaveBeenCalled();
});
it("prevents removing a floor assigned to a physical room", async () => {
  const assigned = { ...property, units: [{ id: "single", name: "Single", rooms: [{ id: "101", number: "101", floor: "Ground" }] }] } as StayProperty;
  await mount(<FloorManager property={assigned} open onOpenChange={jest.fn()} />);
  await fireEvent.press(screen.getByRole("checkbox", { name: "Ground" }));
  expect(screen.getByText("Reassign rooms before removing their floor.")).toBeTruthy();
  expect(mockSetFloors).not.toHaveBeenCalled();
});
it("adds a range of rooms to an existing room type on its first floor", async () => {
  const existing = { ...property, units: [{ id: "single", name: "Single", nightly_rate_paise: 850000, max_guests: 1, rooms: [] }] } as unknown as StayProperty;
  await mount(<RoomEditor property={existing} rootId="single" onClose={jest.fn()} />);
  await fireEvent.changeText(screen.getByLabelText(/^Room numbers/), "101-103");
  await fireEvent.press(screen.getAllByText("Add rooms").at(-1)!);
  await waitFor(() => expect(mockAddRooms).toHaveBeenCalledWith("single", { floor: "Ground", numbers: ["101", "102", "103"], look_id: undefined }));
});
