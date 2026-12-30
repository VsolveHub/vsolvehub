/* eslint-disable @typescript-eslint/no-require-imports */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { NotificationsScreen } from "./notifications-screen";

jest.setTimeout(15000);

const mockClient = { GET: jest.fn(), POST: jest.fn(), PATCH: jest.fn(), PUT: jest.fn(), DELETE: jest.fn() };
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn(() => true);
let mockStatus = "signedIn";

jest.mock("@vsolve/mobile-core", () => ({
  getApiClient: () => mockClient,
  useAuthStore: (selector: (s: { status: string }) => unknown) => selector({ status: mockStatus }),
}));
jest.mock("expo-blur", () => ({ BlurView: require("react-native").View }));
jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: mockPush,
    back: mockBack,
    replace: mockReplace,
    canGoBack: mockCanGoBack,
  }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

function ok<T>(data: T) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

function notice(
  id: string,
  title: string,
  target: { kind: string; id: string } | null = null,
) {
  return {
    id,
    purpose: "booking_update",
    title,
    body: `${title}: more detail`,
    target,
    created_at: "2026-11-21T08:00:00Z",
    read_at: null,
  };
}

const NOTICES = [
  notice("n1", "Booking confirmed", { kind: "BOOKING", id: "b-42" }),
  notice("n2", "Payment reminder"),
];

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  mockStatus = "signedIn";
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  mockPush.mockReset();
  mockBack.mockReset();
  mockReplace.mockReset();
  mockCanGoBack.mockReset();
  mockCanGoBack.mockReturnValue(true);
  mockClient.GET.mockReset();
  mockClient.POST.mockReset();
  mockClient.GET.mockImplementation((path: string) => {
    if (path === "/api/v1/notifications/") {
      return Promise.resolve(ok({ results: NOTICES, next: null, previous: null }));
    }
    if (path === "/api/v1/notifications/unread-count/") {
      return Promise.resolve(ok({ unread: 2 }));
    }
    return Promise.resolve(ok({}));
  });
});

afterEach(async () => {
  await cleanup();
  queryClient.clear();
});

describe("the customer notifications page", () => {
  it("renders full-screen header with a back button and no extra row buttons", async () => {
    const view = await render(<NotificationsScreen />, { wrapper });

    expect(view.getByText("Notifications")).toBeTruthy();
    expect(await view.findByText("Booking confirmed")).toBeTruthy();
    expect(view.getByText("Payment reminder")).toBeTruthy();
    expect(view.queryByText("Open")).toBeNull();
    expect(view.queryByText("Mark read")).toBeNull();
    expect(view.queryByLabelText("Dismiss notification: Booking confirmed")).toBeNull();
    expect(view.queryByLabelText("Close notifications")).toBeNull();
    expect(mockClient.GET).toHaveBeenCalledWith("/api/v1/notifications/", {
      params: { query: { audience: "customer" } },
    });

    await fireEvent.press(view.getByLabelText("Back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("falls back to / when back is pressed without navigation history", async () => {
    mockCanGoBack.mockReturnValue(false);
    const view = await render(<NotificationsScreen />, { wrapper });

    await fireEvent.press(view.getByLabelText("Back"));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/");
  });

  it("marks an unlinked notification read when tapped directly", async () => {
    mockClient.POST.mockResolvedValue(ok({ unread: 1 }));
    const view = await render(<NotificationsScreen />, { wrapper });
    await view.findByText("Payment reminder");

    await fireEvent.press(view.getByLabelText("Payment reminder"));
    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith("/api/v1/notifications/read/", {
        params: { query: { audience: "customer" } },
        body: { all: false, notification_id: "n2" },
      }),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("opens linked notices and marks them read when tapped directly", async () => {
    mockClient.POST.mockResolvedValue(ok({ unread: 1 }));
    const view = await render(<NotificationsScreen />, { wrapper });
    await view.findByText("Booking confirmed");

    await fireEvent.press(view.getByLabelText("Booking confirmed"));
    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith("/api/v1/notifications/read/", {
        params: { query: { audience: "customer" } },
        body: { all: false, notification_id: "n1" },
      }),
    );
    expect(mockPush).toHaveBeenCalledWith("/activity");
  });

  it("marks all notifications read from the footer action", async () => {
    mockClient.POST.mockResolvedValue(ok({ unread: 0 }));
    const view = await render(<NotificationsScreen />, { wrapper });
    await view.findByText("Booking confirmed");

    await fireEvent.press(await view.findByText("Mark all read"));
    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith("/api/v1/notifications/read/", {
        params: { query: { audience: "customer" } },
        body: { all: true },
      }),
    );
    expect(view.queryByText("Mark all read")).toBeNull();
  });

  it("keeps a new notification unread when it arrives after marking all read", async () => {
    mockClient.POST.mockResolvedValue(ok({ unread: 0 }));
    const view = await render(<NotificationsScreen />, { wrapper });
    await view.findByText("Booking confirmed");
    await fireEvent.press(await view.findByText("Mark all read"));
    await waitFor(() => expect(view.queryByText("Mark all read")).toBeNull());

    mockClient.GET.mockImplementation((path: string) =>
      Promise.resolve(
        ok(path === "/api/v1/notifications/"
          ? { results: [notice("fresh", "New alert")], next: null, previous: null }
          : { unread: 1 }),
      ),
    );
    await queryClient.invalidateQueries();
    await view.findByText("New alert");
    expect(view.getByText("Mark all read")).toBeTruthy();
    await fireEvent.press(view.getByLabelText("New alert"));
    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith("/api/v1/notifications/read/", {
        params: { query: { audience: "customer" } },
        body: { all: false, notification_id: "fresh" },
      }),
    );
  });

  it("shows dev-only demo notifications when the feed is empty and handles taps locally", async () => {
    mockClient.GET.mockImplementation((path: string) => {
      if (path === "/api/v1/notifications/") {
        return Promise.resolve(ok({ results: [], next: null, previous: null }));
      }
      if (path === "/api/v1/notifications/unread-count/") {
        return Promise.resolve(ok({ unread: 0 }));
      }
      return Promise.resolve(ok({}));
    });

    const view = await render(<NotificationsScreen />, { wrapper });

    expect(await view.findByText("Demo: Booking confirmed")).toBeTruthy();
    expect(view.getByText("Demo: Estimate ready for review")).toBeTruthy();
    expect(view.getByText("Demo: Payment received")).toBeTruthy();

    await fireEvent.press(view.getByLabelText("Demo: Estimate ready for review"));
    expect(mockClient.POST).not.toHaveBeenCalled();

    await fireEvent.press(view.getByText("Mark all read"));
    expect(view.queryByText("Mark all read")).toBeNull();
    expect(mockClient.POST).not.toHaveBeenCalled();
  });
});
