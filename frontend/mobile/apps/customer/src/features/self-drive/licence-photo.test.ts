import * as ImagePicker from "expo-image-picker";

import { photoProblem } from "@vsolve/query/driving-licence";

import { pickPhoto } from "./licence-photo";

const mockTypeOf = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({
  describeLocalFile: async () => ({ sizeBytes: 2_000_000, sha256: "a".repeat(64) }),
  photoTypeOf: (uri: string) => mockTypeOf(uri),
  uploadToSignedUrl: jest.fn(),
}));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: jest.fn(),
}));
const launch = ImagePicker.launchImageLibraryAsync as jest.Mock;
const picked = { uri: "file:///cache/licence.heic", mimeType: "image/heic", fileName: "IMG_1.HEIC" };

beforeEach(() => {
  jest.clearAllMocks();
  launch.mockResolvedValue({ canceled: false, assets: [picked] });
});

it("asks an iPhone for a JPEG instead of the original HEIC", async () => {
  mockTypeOf.mockResolvedValue("image/jpeg");
  await pickPhoto("library");
  expect(launch).toHaveBeenCalledWith(
    expect.objectContaining({
      preferredAssetRepresentationMode:
        jest.requireActual<typeof ImagePicker>("expo-image-picker")
          .UIImagePickerPreferredAssetRepresentationMode.Compatible,
    }),
  );
});

it("accepts a photo that is a JPEG although the phone still calls it HEIC", async () => {
  mockTypeOf.mockResolvedValue("image/jpeg");
  const photo = await pickPhoto("library");
  expect(photo?.type).toBe("image/jpeg");
  expect(photoProblem({ type: photo!.type, size: 2_000_000 })).toBeNull();
});

it("still refuses a photo that really is not a JPEG or PNG", async () => {
  mockTypeOf.mockResolvedValue(null);
  const photo = await pickPhoto("library");
  expect(photoProblem({ type: photo!.type, size: 2_000_000 })).toBe("Choose a JPEG or PNG photo.");
});
