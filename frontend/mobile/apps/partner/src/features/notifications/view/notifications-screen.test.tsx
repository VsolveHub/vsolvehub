/* eslint-disable @typescript-eslint/no-require-imports */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@vsolve/mobile-ui";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { catalogs } from "@/i18n/catalogs";

import { NotificationsScreen } from "./notifications-screen";

jest.setTimeout(15000);

const mockClient = { GET: jest.fn(), POST: jest.fn(), PATCH: jest.fn(), PUT: jest.fn(), DELETE: jest.fn() };
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn(() => true);

jest.mock("@vsolve/mobile-core", () => ({ getApiClient: () => mockClient }));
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
jest.mock("@/features/workspace/queries", () => ({
  usePartnerWorkspaceGrants: () => ({ grants: [] }),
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
    purpose: "partner_application_update",
    title,
    body: `${title}: more detail`,
    target,
    created_at: "2026-11-21T08:00:00Z",
    read_at: null,
  };
}

const NOTICES = [
  notice("n1", "You are approved", { kind: "CREW_OFFER", id: "inv-42" }),
  notice("n2", "Your application is being reviewed"),
  notice("n3", "We have your application"),
];

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider locale="en-IN" catalog={catalogs["en-IN"]}>
        {children}
      </I18nProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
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
      return Promise.resolve(ok({ unread: 3 }));
    }
    return Promise.resolve(ok({}));
  });
});

afterEach(async () => {
  await cleanup();
  queryClient.clear();
});

async function renderNotifications() {
  return await render(<NotificationsScreen />, { wrapper });
}

describe("the notifications page", () => {
  it("renders a page header with a back button and hides row action buttons", async () => {
    const screen = await renderNotifications();

    expect(screen.getByText("Notifications")).toBeTruthy();
    expect(await screen.findByText("You are approved")).toBeTruthy();
    expect(screen.getByText("Your application is being reviewed")).toBeTruthy();
    expect(screen.getByText("We have your application")).toBeTruthy();
    expect(screen.queryByText("Open")).toBeNull();
    expect(screen.queryByText("Mark read")).toBeNull();
    expect(screen.queryByLabelText("Clear notification: You are approved")).toBeNull();
    expect(mockClient.GET).toHaveBeenCalledWith("/api/v1/notifications/", {
      params: { query: { audience: "partner" } },
    });

    await fireEvent.press(screen.getByLabelText("Back"));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("falls back to /home when back is pressed without navigation history", async () => {
    mockCanGoBack.mockReturnValue(false);
    const screen = await renderNotifications();

    await fireEvent.press(screen.getByLabelText("Back"));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/home");
  });

  it("marks an unlinked notification read when tapped directly", async () => {
    mockClient.POST.mockResolvedValue(ok({ unread: 2 }));
    const screen = await renderNotifications();
    await screen.findByText("Your application is being reviewed");

    await fireEvent.press(screen.getByLabelText("Your application is being reviewed"));
    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith("/api/v1/notifications/read/", {
        params: { query: { audience: "partner" } },
        body: { notification_id: "n2", all: false },
      }),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("opens linked notices and marks them read when the notification card is tapped", async () => {
    mockClient.POST.mockResolvedValue(ok({ unread: 2 }));
    const screen = await renderNotifications();
    await screen.findByText("You are approved");

    await fireEvent.press(screen.getByLabelText("You are approved"));
    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith("/api/v1/notifications/read/", {
        params: { query: { audience: "partner" } },
        body: { notification_id: "n1", all: false },
      }),
    );
    expect(mockPush).toHaveBeenCalledWith("/work/offers/inv-42");
  });

  it("marks all notifications read from the footer action", async () => {
    mockClient.POST.mockResolvedValue(ok({ unread: 0 }));
    const screen = await renderNotifications();
    await screen.findByText("You are approved");

    const markAll = await screen.findByText("Mark all read");
    await fireEvent.press(markAll);

    await waitFor(() =>
      expect(mockClient.POST).toHaveBeenCalledWith("/api/v1/notifications/read/", {
        params: { query: { audience: "partner" } },
        body: { all: true },
      }),
    );
    expect(screen.queryByText("Mark all read")).toBeNull();
  });

  it("keeps a new notification unread when it arrives after marking all read", async () => {
    mockClient.POST.mockResolvedValue(ok({ unread: 0 }));
    const view = await render(<NotificationsScreen />, { wrapper });
    await view.findByText("You are approved");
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
        params: { query: { audience: "partner" } },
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

    const screen = await renderNotifications();

    expect(await screen.findByText("Demo: New booking confirmed")).toBeTruthy();
    expect(screen.getByText("Demo: Weekly payout processed")).toBeTruthy();
    expect(screen.getByText("Demo: Account verified")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Demo: Weekly payout processed"));
    expect(mockClient.POST).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Mark all read"));
    expect(screen.queryByText("Mark all read")).toBeNull();
    expect(mockClient.POST).not.toHaveBeenCalled();
  });
});
