import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { forgetAssistantChat, useMobileAssistantAlerts } from "./alerts";

/**
 * The tab bar's chat watcher. The chat is signed-in only, so signed out it reads nothing (a
 * refused read would sign the phone out and clear its cache), and signing out forgets the chat.
 */

const mockClient = { GET: jest.fn(), POST: jest.fn() };

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => mockClient,
  apiBaseUrl: () => "http://localhost:8000",
  useAuthStore: { getState: () => ({ token: "session-token" }) },
}));

const mockKvGet = jest.fn<Promise<string | null>, [string]>();
const mockKvSet = jest.fn<Promise<void>, [string, string]>(async () => undefined);
const mockKvRemove = jest.fn<Promise<void>, [string]>(async () => undefined);

jest.mock("@vsolve/mobile-core/storage", () => ({
  kvGet: (key: string) => mockKvGet(key),
  kvSet: (key: string, value: string) => mockKvSet(key, value),
  kvRemove: (key: string) => mockKvRemove(key),
}));

const conversation = {
  messages: [],
  is_answering: false,
  signed_in: true,
  has_open_booking: false,
  mode: "guided",
};

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe("useMobileAssistantAlerts", () => {
  beforeEach(() => {
    mockClient.GET.mockReset();
    mockKvGet.mockReset();
    mockKvRemove.mockClear();
    // A chat from an earlier sign-in is still stored on the phone.
    mockKvGet.mockImplementation(async (key: string) =>
      key === "assistant.conversation" ? "token-1" : null,
    );
    mockClient.GET.mockResolvedValue({
      data: conversation,
      error: undefined,
      response: new Response(null, { status: 200 }),
    });
  });

  it("reads no chat while signed out, even with one stored on the phone", async () => {
    const { result } = await renderHook(
      () => useMobileAssistantAlerts({ activeOnChat: false, signedIn: false }),
      { wrapper },
    );

    await waitFor(() => expect(mockKvGet).toHaveBeenCalledWith("assistant.conversation"));
    expect(mockClient.GET).not.toHaveBeenCalled();
    expect(result.current.mode).toBeNull();
  });

  it("reads the stored chat once signed in and reports who answers", async () => {
    const { result } = await renderHook(
      () => useMobileAssistantAlerts({ activeOnChat: false, signedIn: true }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.mode).toBe("guided"));
    expect(mockClient.GET).toHaveBeenCalledWith(
      "/api/v1/assistant/conversation/",
      expect.objectContaining({ params: { header: { "X-Assistant-Token": "token-1" } } }),
    );
  });
});

describe("forgetAssistantChat", () => {
  it("removes this phone's chat, its hidden messages and its read marker", async () => {
    await forgetAssistantChat();

    expect(mockKvRemove).toHaveBeenCalledWith("assistant.conversation");
    expect(mockKvRemove).toHaveBeenCalledWith("assistant.hidden");
    expect(mockKvRemove).toHaveBeenCalledWith("assistant.seen");
  });
});
