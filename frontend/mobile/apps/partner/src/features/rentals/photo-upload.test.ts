import { Platform } from "react-native";

import { uploadPartnerDisputePhoto, uploadPartnerRentalPhoto } from "./queries";

const mockPost = jest.fn();
const mockFile = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => ({ POST: mockPost }) }));
jest.mock("@vsolve/api-client", () => ({
  request: async (run: () => Promise<{ data: unknown }>) => (await run()).data,
}));
jest.mock("expo-file-system", () => ({
  Paths: { cache: "cache" },
  File: function (...args: unknown[]) {
    return mockFile(...args);
  },
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => "test-photo" }));

// The encoder Expo's own fetch uses on the phone, so an unsupported part fails here too.
const { convertFormDataAsync } = jest.requireActual<{
  convertFormDataAsync: (form: FormData, boundary: string) => Promise<{ body: Uint8Array }>;
}>("expo/src/winter/fetch/convertFormData");

const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0);
const textOf = (bytes: Uint8Array) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
const originalForm = globalThis.FormData;
let sent = "";

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.FormData = jest.requireActual("react-native/Libraries/Network/FormData").default;
  jest
    .requireActual("expo/src/winter/FormData")
    .installFormDataPatch(globalThis.FormData);
  mockFile.mockReturnValue({
    exists: true,
    size: 2_000_000,
    name: "photo.jpg",
    type: "image/jpeg",
    open: () => ({ readBytes: async () => JPEG, close: jest.fn() }),
    bytes: async () => JPEG,
  });
  mockPost.mockImplementation(async (_path: string, init: { bodySerializer: () => FormData }) => {
    const { body } = await convertFormDataAsync(init.bodySerializer(), "edge");
    sent = textOf(body);
    return { data: { upload_id: "u-1", url: "https://photo.jpg" } };
  });
});
afterEach(() => {
  globalThis.FormData = originalForm;
});

it.each(["ios", "android"] as const)("sends the bytes of a vehicle photo on %s", async (platform) => {
  const os = jest.replaceProperty(Platform, "OS", platform);
  try {
    const saved = await uploadPartnerRentalPhoto("file:///cache/photo.jpg", "IMG_0001.HEIC");
    expect(saved.url).toBe("https://photo.jpg");
    expect(mockPost.mock.calls[0][0]).toBe("/api/v1/partner/rentals/photos");
    expect(sent).toContain('name="kind"\r\n\r\nad\r\n');
    expect(sent).toContain('name="file"; filename="photo.jpg"\r\ncontent-type: image/jpeg');
    expect(sent).toContain(textOf(JPEG));
  } finally {
    os.restore();
  }
});

it("sends a dispute photo the same way", async () => {
  await uploadPartnerDisputePhoto("file:///cache/photo.jpg");
  expect(sent).toContain('name="kind"\r\n\r\ndispute\r\n');
  expect(sent).toContain('filename="photo.jpg"');
});
