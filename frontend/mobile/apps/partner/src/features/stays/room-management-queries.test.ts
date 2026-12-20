import { Platform } from "react-native";
import { addConfigurationRooms, createRoomConfiguration, editConfigurationRoom, refreshRooms, setRoomFloors, uploadConfigurationPhoto } from "./room-management-queries";

const mockPost = jest.fn();
const mockPatch = jest.fn();
const mockPut = jest.fn();
const mockFile = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({ POST: mockPost, PATCH: mockPatch, PUT: mockPut }) }));
jest.mock("@vsolve/api-client", () => ({ request: (run: () => unknown) => run() }));
jest.mock("expo-file-system", () => ({ Paths: { cache: "cache" }, File: function (...args: unknown[]) { return mockFile(...args); } }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "test-photo" }));

beforeEach(() => { jest.clearAllMocks(); });
it("sends configuration facilities and prices, with no rooms (the server refuses them here)", async () => {
  const input = { name: "Single Room", room_type_id: "root", configuration_name: "AC · private balcony", attributes: { ac: "AC", balcony: "Private" }, nightly_rate_paise: 950000, prices: [{ period: "MONTH" as const, amount_paise: 950000 }], price_basis: "PER_ROOM" as const, custom_features: [], sharing_count: 1, max_guests: 2, quantity: 0, is_active: true, image_urls: [] };
  await createRoomConfiguration("property", input);
  expect(mockPost).toHaveBeenCalledWith("/api/v1/partner/stays/properties/{property_id}/units", { params: { path: { property_id: "property" } }, body: input });
});
it("sends managed floors and each floor's rooms as a list of numbers", async () => {
  await setRoomFloors("property", ["Ground", "1st floor"]);
  expect(mockPut).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: { floors: ["Ground", "1st floor"] } }));
  await addConfigurationRooms("configuration", { floor: "Ground", numbers: ["101", "102"] });
  expect(mockPost).toHaveBeenCalledWith("/api/v1/partner/stays/units/{unit_id}/rooms/bulk", expect.objectContaining({ body: { floor: "Ground", numbers: ["101", "102"], available: true } }));
  await editConfigurationRoom("room", { number: "201", floor: "1st floor" });
  expect(mockPatch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: { number: "201", floor: "1st floor" } }));
});
it("refreshes room management and the original property list and summary", async () => {
  const invalidateQueries = jest.fn().mockResolvedValue(undefined);
  await refreshRooms({ invalidateQueries } as never);
  expect(invalidateQueries.mock.calls.map(([query]) => query.queryKey)).toEqual([["partner-stays"], ["partner-stay-properties"], ["partner-stay-summary"]]);
});
it("uploads a real browser file rather than a native URI object on Expo web", async () => {
  // Expo patches append to read React Native's _parts. Jest supplies Node's incompatible
  // constructor, so use the actual RN implementation and inspect the stored payload too.
  const originalForm = globalThis.FormData;
  globalThis.FormData = jest.requireActual("react-native/Libraries/Network/FormData").default;
  const previous = Platform.OS;
  Platform.OS = "web";
  const append = jest.spyOn(FormData.prototype, "append");
  const file = new Blob(["photo"], { type: "image/png" });
  try {
    await uploadConfigurationPhoto({ uri: "blob:photo", width: 200, height: 200, fileName: "room.png", file } as never);
    expect(append).toHaveBeenCalledWith("file", file, "room.png");
    expect(mockPost.mock.calls[0][1].body.getAll("file")).toEqual([file]);
    expect(mockPost).toHaveBeenCalledWith("/api/v1/partner/stays/photos", expect.objectContaining({ body: expect.any(FormData) }));
  } finally { Platform.OS = previous; append.mockRestore(); globalThis.FormData = originalForm; }
});

it.each(["ios", "android"] as const)("uploads a readable Expo File on %s even if the source was a large HEIC photo", async (platform) => {
  const originalForm = globalThis.FormData;
  globalThis.FormData = jest.requireActual("react-native/Libraries/Network/FormData").default;
  const os = jest.replaceProperty(Platform, "OS", platform);
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff);
  const fileHandle = { readBytes: jest.fn().mockResolvedValue(jpeg), close: jest.fn() };
  const file = { exists: true, size: 2_000_000, name: "photo.jpeg", type: "image/jpeg", open: () => fileHandle, bytes: async () => jpeg };
  mockFile.mockReturnValue(file);
  try {
    const uri = "file:///cache/ImagePicker/photo.jpeg";
    await uploadConfigurationPhoto({ uri, width: 200, height: 200, fileName: "photo.heic", mimeType: "image/heic", fileSize: 15_000_000 });
    const [part] = mockPost.mock.calls[0][1].body.getAll("file");
    expect(part).toBe(file);
    expect(await part.bytes()).toEqual(jpeg);
    expect(fileHandle.close).toHaveBeenCalledTimes(1);
  } finally {
    os.restore();
    globalThis.FormData = originalForm;
  }
});

it("uses a correctly named temporary copy when the exported bytes and the extension disagree", async () => {
  const originalForm = globalThis.FormData;
  globalThis.FormData = jest.requireActual("react-native/Libraries/Network/FormData").default;
  const os = jest.replaceProperty(Platform, "OS", "android");
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff);
  const temporary = { exists: true, name: "stay-photo-test-photo.jpeg", type: "image/jpeg", bytes: async () => jpeg, delete: jest.fn() };
  const copy = jest.fn().mockResolvedValue(undefined);
  const source = { exists: true, size: 100, type: "image/webp", copy, open: () => ({ readBytes: async () => jpeg, close: jest.fn() }) };
  mockFile.mockReturnValueOnce(source).mockReturnValueOnce(temporary);
  mockPost.mockImplementationOnce(async (_path, { body }) => {
    expect(body.getAll("file")).toEqual([temporary]);
    expect(temporary.delete).not.toHaveBeenCalled();
    throw new Error("Upload interrupted");
  });
  try {
    await expect(uploadConfigurationPhoto({ uri: "file:///cache/photo.webp", width: 200, height: 200 })).rejects.toThrow("Upload interrupted");
    expect(mockFile).toHaveBeenNthCalledWith(2, "cache", "stay-photo-test-photo.jpeg");
    expect(copy).toHaveBeenCalledWith(temporary);
    expect(temporary.delete).toHaveBeenCalledTimes(1);
  } finally {
    os.restore();
    globalThis.FormData = originalForm;
  }
});

it("rejects an Android photo whose exported file exceeds the upload limit", async () => {
  const os = jest.replaceProperty(Platform, "OS", "android");
  const open = jest.fn();
  mockFile.mockReturnValue({ exists: true, size: 11 * 1024 * 1024, open });
  try {
    await expect(uploadConfigurationPhoto({ uri: "file:///cache/big.png", width: 200, height: 200, fileSize: 5_000_000 }))
      .rejects.toThrow("Each photo must be 10 MB or smaller.");
    expect(open).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  } finally {
    os.restore();
  }
});
