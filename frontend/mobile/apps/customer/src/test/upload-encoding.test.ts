import { uploadListingResume } from "@/features/listings/queries";
import { uploadProfileResume } from "@/features/listings/seeker-queries";
import { uploadStayReviewPhoto } from "@/features/stays/queries";

const mockPost = jest.fn();
let mockBytes = new Uint8Array();
jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("../../../../packages/core/src/upload/upload"),
  getApiClient: () => ({ POST: mockPost }),
}));
// The shared package loads its own copy of expo-file-system.
jest.mock("../../../../packages/core/node_modules/expo-file-system", () => ({
  File: function () {
    return { exists: true, bytes: async () => mockBytes };
  },
}));

// The encoder Expo's own fetch uses on the phone, so an unsupported part fails here too.
const { convertFormDataAsync } = jest.requireActual<{
  convertFormDataAsync: (form: FormData, boundary: string) => Promise<{ body: Uint8Array }>;
}>("expo/src/winter/fetch/convertFormData");

const originalForm = globalThis.FormData;
let sent = "";

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.FormData = jest.requireActual("react-native/Libraries/Network/FormData").default;
  jest.requireActual("expo/src/winter/FormData").installFormDataPatch(globalThis.FormData);
  mockPost.mockImplementation(async (_path: string, init: { bodySerializer: () => FormData }) => {
    const { body } = await convertFormDataAsync(init.bodySerializer(), "edge");
    sent = Array.from(body, (byte) => String.fromCharCode(byte)).join("");
    return { data: {}, response: new Response(null, { status: 200 }) };
  });
});
afterEach(() => {
  globalThis.FormData = originalForm;
});

const resume = { uri: "file:///cache/8f2c.pdf", name: "Resume.pdf", type: "application/pdf" };

it.each([
  ["job application", () => uploadListingResume("job-1", resume)],
  ["job profile", () => uploadProfileResume(resume)],
])("sends the %s resume under its own name", async (_label, upload) => {
  mockBytes = Uint8Array.from("%PDF-1.7", (letter) => letter.charCodeAt(0));
  await upload();
  expect(sent).toContain('name="file"; filename="Resume.pdf"\r\ncontent-type: application/pdf');
  expect(sent).toContain("%PDF-1.7");
});

it("sends a stay review photo", async () => {
  mockBytes = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0);
  await uploadStayReviewPhoto("file:///cache/photo.jpg");
  expect(mockPost.mock.calls[0][0]).toBe("/api/v1/stays/reviews/photos");
  expect(sent).toContain('name="file"; filename="photo.jpeg"\r\ncontent-type: image/jpeg');
  expect(sent).toContain("\xff\xd8\xff\xe0");
});
