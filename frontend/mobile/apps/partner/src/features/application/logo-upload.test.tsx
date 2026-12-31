import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { useUploadEmployerLogo } from "./queries";

const mockPost = jest.fn();
jest.mock("@vsolve/mobile-core", () => ({
  ...jest.requireActual("../../../../../packages/core/src/upload/upload"),
  getApiClient: () => ({ POST: mockPost }),
}));
// The shared package loads its own copy of expo-file-system.
jest.mock("../../../../../packages/core/node_modules/expo-file-system", () => ({
  File: function () {
    return { exists: true, bytes: async () => Uint8Array.of(0xff, 0xd8, 0xff, 0xe0) };
  },
}));

// The encoder Expo's own fetch uses on the phone, so an unsupported part fails here too.
const { convertFormDataAsync } = jest.requireActual<{
  convertFormDataAsync: (form: FormData, boundary: string) => Promise<{ body: Uint8Array }>;
}>("expo/src/winter/fetch/convertFormData");

const originalForm = globalThis.FormData;
beforeEach(() => {
  globalThis.FormData = jest.requireActual("react-native/Libraries/Network/FormData").default;
  jest.requireActual("expo/src/winter/FormData").installFormDataPatch(globalThis.FormData);
});
afterEach(() => {
  globalThis.FormData = originalForm;
});

it("sends the logo's bytes with its real type", async () => {
  let sent = "";
  mockPost.mockImplementation(async (_path: string, init: { bodySerializer: () => FormData }) => {
    const { body } = await convertFormDataAsync(init.bodySerializer(), "edge");
    sent = Array.from(body, (byte) => String.fromCharCode(byte)).join("");
    return { data: { version: 1 }, response: new Response(null, { status: 200 }) };
  });
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = await renderHook(() => useUploadEmployerLogo(), { wrapper });
  await act(async () => {
    await result.current.mutateAsync({
      uri: "file:///cache/logo.jpg",
      name: "logo.jpg",
      type: "image/jpeg",
    });
  });
  expect(mockPost.mock.calls[0][0]).toBe("/api/v1/partner/application/employer/logo/");
  expect(sent).toContain('name="file"; filename="photo.jpeg"\r\ncontent-type: image/jpeg');
  expect(sent).toContain("\xff\xd8\xff\xe0");
});
