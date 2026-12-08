import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { ConfigurationEditor } from "./configuration-editor";
import { FloorManager } from "./room-management-sheets";
import type { StayProperty } from "../room-management-queries";

const mockPush = jest.fn();
const mockCreate = jest.fn().mockResolvedValue({ id: "configuration" });
const mockSetFloors = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, replace: mockPush }), useLocalSearchParams: () => ({}) }));
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: jest.fn() }));
jest.mock("../room-management-queries", () => ({ ...jest.requireActual("../room-management-queries"), createRoomConfiguration: (...args: unknown[]) => mockCreate(...args), setRoomFloors: (...args: unknown[]) => mockSetFloors(...args), refreshRooms: jest.fn().mockResolvedValue(undefined) }));
jest.mock("./configuration-photos", () => ({ RoomPhotos: ({ onChange }: { onChange: (urls: string[]) => void }) => { const { Button } = jest.requireActual("@vsolve/mobile-ui"); return <Button onPress={() => onChange(["https://example.test/room.jpg"])}>Pick fixture photo</Button>; } }));
jest.mock("./rooms-workspace", () => ({ RoomPage: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => <>{children}{footer}</> }));

const property = { id: "property", title: "Lakeview", location_text: "Hyderabad", room_style: "PRIVATE", price_period: "MONTH", units: [], managed_floors: ["Ground"] } as unknown as StayProperty;
function mount(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}
beforeEach(() => jest.clearAllMocks());
it("creates a room type with selected facilities, explicit price, photos and physical inventory", async () => {
  await mount(<ConfigurationEditor property={property} />);
  await fireEvent.press(screen.getByText("Select a room type"));
  await fireEvent.press(screen.getByText("Other — enter room type"));
  await fireEvent.changeText(screen.getByLabelText(/^Custom room type/), "Garden suite");
  await fireEvent.changeText(screen.getByLabelText(/^Maximum guests per room/), "2");
  await fireEvent.press(screen.getByLabelText("Cooling: AC"));
  await fireEvent.press(screen.getByLabelText("Balcony: Private"));
  await fireEvent.changeText(screen.getByLabelText(/Room price|Rent per month/), "9500");
  await fireEvent.changeText(screen.getByLabelText(/^Room numbers/), "101, 102");
  await fireEvent.press(screen.getByText("Pick fixture photo"));
  await fireEvent.press(screen.getByText("Create room type"));
  await waitFor(() => expect(mockCreate).toHaveBeenCalledWith("property", expect.objectContaining({ name: "Garden suite", configuration_name: "AC · private balcony", nightly_rate_paise: 950000, max_guests: 2, room_numbers: ["101", "102"], room_floors: ["", ""], quantity: 2, attributes: expect.objectContaining({ ac: "AC", balcony: "Private" }), image_urls: ["https://example.test/room.jpg"] })));
  expect(mockPush).toHaveBeenCalledWith("/stays/properties/property/rooms");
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
