import { imageTypeOf } from "./image-type";
import { LocalFileUnreadableError, photoTypeOf, pickedFilePart, pickedImagePart } from "./upload";

const mockFiles = new Map<string, Uint8Array>();
const mockClose = jest.fn();
jest.mock("expo-file-system", () => ({
  File: class {
    private readonly uri: string;
    constructor(mockUri: string) {
      this.uri = mockUri;
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    async bytes() {
      return mockFiles.get(this.uri);
    }
    open() {
      const bytes = mockFiles.get(this.uri);
      return { readBytes: async (length: number) => bytes?.slice(0, length), close: () => mockClose() };
    }
  },
}));

const JPEG = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0);
const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const WEBP = Uint8Array.from("RIFF1234WEBP", (letter) => letter.charCodeAt(0));

beforeEach(() => mockFiles.clear());

it("keeps a document's own name and type, not the picker's cache name", async () => {
  mockFiles.set("file:///cache/8f2c.pdf", Uint8Array.of(1, 2, 3));
  const part = await pickedFilePart({
    uri: "file:///cache/8f2c.pdf",
    name: "My Resume.pdf",
    type: "application/pdf",
  });
  expect(part).toMatchObject({ name: "My Resume.pdf", type: "application/pdf", size: 3 });
});

it("takes a photo's type from its bytes, whatever its file name says", async () => {
  mockFiles.set("file:///cache/a.heic", JPEG);
  await expect(pickedImagePart("file:///cache/a.heic")).resolves.toMatchObject({
    name: "photo.jpeg",
    type: "image/jpeg",
  });
  expect([imageTypeOf(PNG), imageTypeOf(WEBP)]).toEqual(["png", "webp"]);
});

it("refuses a missing file and a file that is not a photo", async () => {
  await expect(pickedImagePart("file:///gone")).rejects.toBeInstanceOf(LocalFileUnreadableError);
  mockFiles.set("file:///cache/a.jpg", Uint8Array.of(1, 2, 3));
  await expect(pickedImagePart("file:///cache/a.jpg")).rejects.toThrow("JPEG, PNG, or WebP");
});

it("reads a photo's real type, and gives null for one it does not know", async () => {
  mockFiles.set("file:///cache/a.heic", JPEG);
  mockFiles.set("file:///cache/b.jpg", Uint8Array.from("....ftypheic", (l) => l.charCodeAt(0)));
  await expect(photoTypeOf("file:///cache/a.heic")).resolves.toBe("image/jpeg");
  await expect(photoTypeOf("file:///cache/b.jpg")).resolves.toBeNull();
  expect(mockClose).toHaveBeenCalledTimes(2);
});
