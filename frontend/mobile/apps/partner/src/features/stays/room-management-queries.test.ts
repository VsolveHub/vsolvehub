import { Platform } from "react-native";
import { addConfigurationRoom, createRoomConfiguration, editConfigurationRoom, refreshRooms, setRoomFloors, uploadConfigurationPhoto } from "./room-management-queries";

const mockPost = jest.fn();
const mockPatch = jest.fn();
const mockPut = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({ POST: mockPost, PATCH: mockPatch, PUT: mockPut }) }));
jest.mock("@vsolve/api-client", () => ({ request: (run: () => unknown) => run() }));

beforeEach(() => { jest.clearAllMocks(); });
it("sends configuration facilities, price and floor inventory without dropping new fields", async () => {
  const input = { name: "Single Room", room_type_id: "root", configuration_name: "AC · private balcony", attributes: { ac: "AC", balcony: "Private" }, nightly_rate_paise: 950000, prices: [{ period: "NIGHT" as const, amount_paise: 950000 }], price_basis: "PER_ROOM" as const, sharing_count: 1, max_guests: 2, quantity: 0, is_active: true };
  await createRoomConfiguration("property", input);
  expect(mockPost).toHaveBeenCalledWith("/api/v1/partner/stays/properties/{property_id}/units", { params: { path: { property_id: "property" } }, body: input });
});
it("sends managed floors and each physical room's assigned floor", async () => {
  await setRoomFloors("property", ["Ground", "1st floor"]);
  expect(mockPut).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: { floors: ["Ground", "1st floor"] } }));
  await addConfigurationRoom("configuration", { numbers: ["101"], floor: "Ground", available: true });
  expect(mockPost).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: { numbers: ["101"], floor: "Ground", available: true } }));
  await editConfigurationRoom("room", { number: "201", floor: "1st floor" });
  expect(mockPatch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: { number: "201", floor: "1st floor" } }));
});
it("refreshes room management and the original property list and summary", async () => {
  const invalidateQueries = jest.fn().mockResolvedValue(undefined);
  await refreshRooms({ invalidateQueries } as never);
  expect(invalidateQueries.mock.calls.map(([query]) => query.queryKey)).toEqual([["partner-stays"], ["partner-stay-properties"], ["partner-stay-summary"]]);
});
it("uploads a real browser file rather than a native URI object on Expo web", async () => {
  const previous = Platform.OS;
  Platform.OS = "web";
  const append = jest.spyOn(FormData.prototype, "append");
  const file = new Blob(["photo"], { type: "image/png" });
  try {
    await uploadConfigurationPhoto({ uri: "blob:photo", width: 200, height: 200, fileName: "room.png", file } as never);
    expect(append).toHaveBeenCalledWith("file", file, "room.png");
    expect(mockPost).toHaveBeenCalledWith("/api/v1/partner/stays/photos", expect.objectContaining({ body: expect.any(FormData) }));
  } finally { Platform.OS = previous; append.mockRestore(); }
});
